// openfront-light: nations send troop planes (changelog entry 14). Not in
// upstream.
import { TileRef } from "@openfront/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import { PseudoRandom } from "@openfront/engine-lib/PseudoRandom";
import { Game, Player } from "../../game/Game";
import { TroopPlaneExecution } from "../TroopPlaneExecution";

/** Odds, on each of the nation's attack ticks, that it considers a plane. */
const PLANE_ODDS: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0, // Never sends one
  [Difficulty.Medium]: 0.1,
  [Difficulty.Hard]: 0.2,
  [Difficulty.Impossible]: 0.3,
};

/** Share of the nation's troops a plane carries. */
const PLANE_TROOP_SHARE: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0,
  [Difficulty.Medium]: 0.15,
  [Difficulty.Hard]: 0.2,
  [Difficulty.Impossible]: 0.25,
};

/** Least share of the target's troops a plane must carry to be worth it. */
const MIN_TARGET_TROOP_SHARE = 0.2;

/** Fewest troops worth flying. */
const MIN_PLANE_TROOPS = 1_000;

/** Gold the nation keeps on top of the plane's price (structures first). */
const GOLD_RESERVE_FACTOR = 2;

/** Target tiles sampled per decision. */
const DROP_SAMPLES = 30;

/** Longest flight a nation considers, in tiles. */
const MAX_FLIGHT = 250;

/**
 * Sends a troop plane behind the lines of a player the nation is already at
 * war with (attacking it, or being attacked by it): a land drop zone out of
 * every hostile SAM's reach, as far from the take-off tile as allowed.
 *
 * Stateless on purpose: its randomness comes from its own seed (game tick and
 * nation), so it neither shifts the nation's shared PseudoRandom (the other
 * behaviours keep their upstream sequence) nor needs a snapshot. One plane
 * in flight at a time is the cooldown.
 */
export class NationTroopPlaneBehavior {
  constructor(
    private game: Game,
    private player: Player,
  ) {}

  maybeSendTroopPlane(): boolean {
    const game = this.game;
    const player = this.player;
    const config = game.config();
    const difficulty = config.gameConfig().difficulty;
    const odds = PLANE_ODDS[difficulty];
    if (odds === 0 || config.isUnitDisabled(UnitType.TroopPlane)) return false;
    if (game.isSpawnImmunityActive()) return false;
    if (player.unitCount(UnitType.TroopPlane) > 0) return false;

    const cost = config.unitInfo(UnitType.TroopPlane).cost(game, player);
    if (player.gold() < cost * BigInt(GOLD_RESERVE_FACTOR)) return false;

    const random = new PseudoRandom(
      game.ticks() * 4096 + player.smallID() * 7 + 1,
    );
    if (!random.chance(Math.round(1 / odds))) return false;

    const target = this.selectTarget();
    if (target === null) return false;

    const troops = Math.floor(player.troops() * PLANE_TROOP_SHARE[difficulty]);
    if (
      troops < MIN_PLANE_TROOPS ||
      troops < target.troops() * MIN_TARGET_TROOP_SHARE
    ) {
      return false;
    }

    const dst = this.selectDropTile(random, target);
    if (dst === null) return false;
    game.addExecution(new TroopPlaneExecution(player, dst, troops));
    return true;
  }

  /** The weakest player we are at war with that a plane may hit. */
  private selectTarget(): Player | null {
    const player = this.player;
    const enemies = new Set<Player>();
    for (const attack of player.outgoingAttacks()) {
      const target = attack.target();
      if (target.isPlayer()) enemies.add(target);
    }
    for (const attack of player.incomingAttacks()) {
      enemies.add(attack.attacker());
    }
    let best: Player | null = null;
    for (const enemy of enemies) {
      if (!enemy.isAlive() || enemy.type() === PlayerType.Bot) continue;
      if (!player.canAttackPlayer(enemy)) continue;
      if (best === null || enemy.troops() < best.troops()) best = enemy;
    }
    return best;
  }

  /**
   * Up to DROP_SAMPLES tiles of `target`, drawn inside the bounding box of
   * all its land. NationUtils' randTerritoryTileArray samples the border's
   * box instead, which for a landlocked player is only its front line: the
   * opposite of "behind the lines".
   */
  private sampleTerritory(random: PseudoRandom, target: Player): TileRef[] {
    const box = territoryBox(this.game, target);
    if (box === null) return [];
    const tiles: TileRef[] = [];
    for (let i = 0; i < DROP_SAMPLES * 4 && tiles.length < DROP_SAMPLES; i++) {
      const x = random.nextInt(box.minX, box.maxX + 1);
      const y = random.nextInt(box.minY, box.maxY + 1);
      const tile = this.game.ref(x, y);
      if (this.game.owner(tile) === target) tiles.push(tile);
    }
    return tiles;
  }

  /**
   * A tile of `target` the plane can reach, out of hostile SAM range, as far
   * from its take-off tile as MAX_FLIGHT allows: deep behind the lines.
   */
  private selectDropTile(random: PseudoRandom, target: Player): TileRef | null {
    const game = this.game;
    const player = this.player;
    const samRange = game.config().maxSamRange();
    let best: TileRef | null = null;
    let bestDist = -1;
    for (const tile of this.sampleTerritory(random, target)) {
      const src = player.canBuild(UnitType.TroopPlane, tile);
      if (src === false) continue;
      const dist = Math.sqrt(game.euclideanDistSquared(src, tile));
      if (dist > MAX_FLIGHT || dist <= bestDist) continue;
      const covered = game.anyUnitNearby(
        tile,
        samRange,
        [UnitType.SAMLauncher],
        (sam) => !player.isFriendly(sam.owner()),
      );
      if (covered) continue;
      best = tile;
      bestDist = dist;
    }
    return best;
  }
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** Bounding box of a player's land, memoised while its tiles are unchanged. */
const territoryBoxes = new WeakMap<
  Player,
  { tileVersion: number; box: Box | null }
>();

function territoryBox(game: Game, player: Player): Box | null {
  const tileVersion = player.tileChangeVersion();
  const cached = territoryBoxes.get(player);
  if (cached?.tileVersion === tileVersion) return cached.box;
  let box: Box | null = null;
  for (const tile of player.tiles()) {
    const x = game.x(tile);
    const y = game.y(tile);
    if (box === null) {
      box = { minX: x, minY: y, maxX: x, maxY: y };
      continue;
    }
    if (x < box.minX) box.minX = x;
    if (y < box.minY) box.minY = y;
    if (x > box.maxX) box.maxX = x;
    if (y > box.maxY) box.maxY = y;
  }
  territoryBoxes.set(player, { tileVersion, box });
  return box;
}
