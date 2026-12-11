// openfront-light: nations send troop planes (changelog entry 14).
import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import { AttackExecution } from "@openfront/engine/execution/AttackExecution";
import { NationTroopPlaneBehavior } from "@openfront/engine/execution/nation/NationTroopPlaneBehavior";
import { Game, Player } from "@openfront/engine/game/Game";
import { setup } from "../../util/Setup";

let game: Game;
let nation: Player;
let human: Player;

async function makeGame(difficulty: Difficulty): Promise<void> {
  game = await setup("big_plains", { instantBuild: true, difficulty });
  game.addPlayer(new PlayerInfo("nation", PlayerType.Nation, null, "nation"));
  game.addPlayer(new PlayerInfo("human", PlayerType.Human, null, "human"));
  nation = game.player("nation");
  human = game.player("human");
  // Bordering blocks, both well over 100 tiles.
  for (let x = 0; x < 60; x++) {
    for (let y = 0; y < 200; y++) nation.conquer(game.ref(x, y));
  }
  for (let x = 60; x < 200; x++) {
    for (let y = 0; y < 200; y++) human.conquer(game.ref(x, y));
  }
  while (game.inSpawnPhase()) game.executeNextTick();
  for (let i = 0; i < 60; i++) game.executeNextTick();
  nation.addGold(10_000_000n);
  // Twice the human's army, so a fifth of it is worth a plane.
  nation.addTroops(human.troops() * 2 - nation.troops());
  // At war: the nation is attacking the human.
  game.addExecution(new AttackExecution(1_000, nation, human.id()));
  game.executeNextTick();
}

/** Asks the behaviour once per tick until it sends a plane. */
function tryFor(behavior: NationTroopPlaneBehavior, ticks: number): boolean {
  for (let i = 0; i < ticks; i++) {
    if (behavior.maybeSendTroopPlane()) return true;
    game.executeNextTick();
  }
  return false;
}

describe("NationTroopPlaneBehavior", () => {
  test("a rich nation at war sends a plane deep into enemy land", async () => {
    await makeGame(Difficulty.Hard);
    const behavior = new NationTroopPlaneBehavior(game, nation);
    expect(tryFor(behavior, 200)).toBe(true);
    game.executeNextTick();
    const planes = nation.units(UnitType.TroopPlane);
    expect(planes).toHaveLength(1);
    const dst = planes[0].targetTile()!;
    expect(game.ownerID(dst)).toBe(human.smallID());
    // Behind the lines, not next to the shared border at x = 60.
    expect(game.x(dst)).toBeGreaterThan(70);

    // One plane in flight at a time.
    expect(behavior.maybeSendTroopPlane()).toBe(false);
  });

  test("it avoids drop zones under a hostile SAM", async () => {
    await makeGame(Difficulty.Impossible);
    // SAMs covering the human's whole land: no safe drop zone left.
    for (let x = 80; x < 200; x += 40) {
      for (let y = 20; y < 200; y += 40) {
        human.buildUnit(UnitType.SAMLauncher, game.ref(x, y), {});
      }
    }
    const behavior = new NationTroopPlaneBehavior(game, nation);
    expect(tryFor(behavior, 200)).toBe(false);
  });

  test("an Easy nation never sends one", async () => {
    await makeGame(Difficulty.Easy);
    const behavior = new NationTroopPlaneBehavior(game, nation);
    expect(tryFor(behavior, 200)).toBe(false);
  });

  test("a nation at peace does not send one", async () => {
    await makeGame(Difficulty.Impossible);
    for (const attack of nation.outgoingAttacks()) attack.delete();
    const behavior = new NationTroopPlaneBehavior(game, nation);
    expect(tryFor(behavior, 200)).toBe(false);
  });
});
