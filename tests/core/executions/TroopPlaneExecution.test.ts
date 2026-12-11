// openfront-light: troop plane (changelog entry 14).
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import { GameID } from "@openfront/engine-api/Schemas";
import { AttackExecution } from "@openfront/engine/execution/AttackExecution";
import { SAMLauncherExecution } from "@openfront/engine/execution/SAMLauncherExecution";
import { SpawnExecution } from "@openfront/engine/execution/SpawnExecution";
import { TroopPlaneExecution } from "@openfront/engine/execution/TroopPlaneExecution";
import { Game, Player } from "@openfront/engine/game/Game";
import { setup } from "../../util/Setup";
import { executeTicks } from "../../util/utils";

const gameID: GameID = "game_id";
let game: Game;
let attacker: Player;
let defender: Player;

function addHuman(id: string): PlayerInfo {
  const info = new PlayerInfo(id, PlayerType.Human, null, id);
  game.addPlayer(info);
  return info;
}

/** Ticks until the execution finishes (landed, shot down or aborted). */
function flyUntilDone(exec: TroopPlaneExecution, max = 500): void {
  for (let i = 0; i < max && exec.isActive(); i++) {
    game.executeNextTick();
  }
  expect(exec.isActive()).toBe(false);
}

describe("TroopPlaneExecution", () => {
  beforeEach(async () => {
    game = await setup("big_plains", { instantBuild: true });
    const attackerInfo = addHuman("attacker_id");
    const defenderInfo = addHuman("defender_id");
    game.addExecution(
      new SpawnExecution(gameID, attackerInfo, game.ref(10, 10)),
      new SpawnExecution(gameID, defenderInfo, game.ref(150, 150)),
    );
    game.executeNextTick();
    game.executeNextTick();
    while (game.inSpawnPhase()) {
      game.executeNextTick();
    }
    attacker = game.player("attacker_id");
    defender = game.player("defender_id");
    attacker.addGold(5_000_000n);
    // Give the defender more land than a drop zone covers.
    for (let x = 130; x < 170; x++) {
      for (let y = 130; y < 170; y++) defender.conquer(game.ref(x, y));
    }
  });

  test("costs 1M gold", () => {
    expect(game.unitInfo(UnitType.TroopPlane).cost(game, attacker)).toBe(
      1_000_000n,
    );
  });

  test("cannot target its own territory", () => {
    expect(attacker.canBuild(UnitType.TroopPlane, game.ref(10, 10))).toBe(
      false,
    );
    expect(attacker.canBuild(UnitType.TroopPlane, game.ref(150, 150))).not.toBe(
      false,
    );
  });

  test("flies to the target and drops its troops there", () => {
    const dst = game.ref(150, 150);
    const goldBefore = attacker.gold();
    const troopsBefore = attacker.troops();
    const sent = Math.floor(troopsBefore / 2);

    const exec = new TroopPlaneExecution(attacker, dst, sent);
    game.addExecution(exec);
    game.executeNextTick();

    const plane = exec.getPlane();
    expect(plane).not.toBeNull();
    expect(plane!.type()).toBe(UnitType.TroopPlane);
    expect(plane!.troops()).toBe(sent);
    // Gold keeps trickling in each tick.
    expect(attacker.gold()).toBeLessThan(goldBefore - 1_000_000n + 1_000n);
    expect(attacker.troops()).toBeLessThan(troopsBefore - sent + 1_000);

    flyUntilDone(exec);
    expect(attacker.units(UnitType.TroopPlane)).toHaveLength(0);
    // The drop tile is taken and an attack spreads out from it.
    expect(game.owner(dst)).toBe(attacker);
    executeTicks(game, 2);
    expect(attacker.outgoingAttacks().length).toBeGreaterThan(0);
    const tilesAtLanding = attacker.numTilesOwned();
    executeTicks(game, 20);
    // The airhead survives (it is not annexed as a surrounded enclave) and
    // grows around the drop tile.
    expect(game.ownerID(dst)).toBe(attacker.smallID());
    expect(attacker.numTilesOwned()).toBeGreaterThan(tilesAtLanding + 10);
  });

  test("a SAM shoots the plane down and its troops are lost", () => {
    const sam = defender.buildUnit(
      UnitType.SAMLauncher,
      game.ref(150, 150),
      {},
    );
    game.addExecution(new SAMLauncherExecution(defender, null, sam));
    const dst = game.ref(152, 152);

    const exec = new TroopPlaneExecution(attacker, dst, 1_000);
    game.addExecution(exec);
    flyUntilDone(exec);

    expect(attacker.units(UnitType.TroopPlane)).toHaveLength(0);
    expect(game.owner(dst)).toBe(defender);
    expect(attacker.outgoingAttacks()).toHaveLength(0);
  });

  test("troops come home when the target became the player's own", () => {
    const dst = game.ref(150, 150);
    const exec = new TroopPlaneExecution(attacker, dst, 1_000);
    game.addExecution(exec);
    game.executeNextTick();
    attacker.conquer(dst);
    const troopsMidFlight = attacker.troops();

    flyUntilDone(exec);
    expect(attacker.outgoingAttacks()).toHaveLength(0);
    // Troops grow every tick, so only check that the 1k came back.
    expect(attacker.troops()).toBeGreaterThanOrEqual(troopsMidFlight + 1_000);
  });

  test("the airhead outlives its attack and is only taken by fighting", () => {
    // Over 100 tiles, or any attack on the attacker would wipe it out at once
    // (AttackExecution.handleDeadDefender).
    for (let x = 0; x < 40; x++) {
      for (let y = 0; y < 40; y++) attacker.conquer(game.ref(x, y));
    }
    const dst = game.ref(150, 150);
    const airheadTiles = () => {
      let n = 0;
      for (let x = 130; x < 170; x++) {
        for (let y = 130; y < 170; y++) {
          if (game.ownerID(game.ref(x, y)) === attacker.smallID()) n++;
        }
      }
      return n;
    };

    const exec = new TroopPlaneExecution(attacker, dst, attacker.troops() / 2);
    game.addExecution(exec);
    flyUntilDone(exec);
    executeTicks(game, 15);
    expect(attacker.airheads()).toEqual([dst]);
    const landed = airheadTiles();
    expect(landed).toBeGreaterThan(10);

    // A stronger counter-attack cancels the paratroopers' attack. The
    // surrounded enclave used to be annexed on the next cluster pass; now
    // the defender has to conquer it tile by tile.
    game.addExecution(
      new AttackExecution(defender.troops() * 0.6, defender, attacker.id()),
    );
    executeTicks(game, 3);
    expect(attacker.outgoingAttacks()).toHaveLength(0);
    expect(airheadTiles()).toBeGreaterThan(landed - 5);

    // Once the drop tile falls, the airhead is forgotten.
    executeTicks(game, 60);
    expect(game.ownerID(dst)).toBe(defender.smallID());
    expect(attacker.airheads()).toEqual([]);
  });
});
