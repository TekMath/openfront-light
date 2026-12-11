// openfront-light: troop plane (changelog entry 14). Not in upstream.
import { TileRef } from "@openfront/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  UnitType,
} from "@openfront/engine-api/game/GameTypes";
import {
  zFinite,
  zInt,
  zNum,
  zPlayerRef,
  zRef,
  zTile,
} from "@openfront/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, isUnit, Player, Unit } from "../game/Game";
import { UniversalPathFinding } from "../pathfinding/PathFinder";
import { ParabolaUniversalPathFinder } from "../pathfinding/PathFinder.Parabola";
import { PathStatus } from "../pathfinding/types";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import {
  ParabolaSchema,
  parabolaState,
  restoreParabola,
} from "../snapshot/PathfinderSnapshots";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { AttackExecution } from "./AttackExecution";

/**
 * Flies a share of the player's troops from its closest border tile to a land
 * tile and drops them there.
 *
 * The plane is a nuke-like unit: it follows a precomputed straight trajectory
 * (a flat Bézier curve) and carries a nuke state, so SAM launchers target and
 * intercept it exactly as they do atom bombs. An intercepted plane loses every
 * troop it carries.
 *
 * On landing it takes the drop tile and starts an attack on its owner (or on
 * unclaimed land) from there with the carried troops, like a transport ship
 * landing. If the target tile became the player's own or a friend's
 * meanwhile, the troops just come home.
 */
export class TroopPlaneExecution implements Execution {
  private active = true;
  private mg: Game;
  private plane: Unit | null = null;
  private pathFinder: ParabolaUniversalPathFinder;
  private src: TileRef | null = null;
  private speed = 0;

  constructor(
    private player: Player,
    private dst: TileRef,
    private troops: number,
  ) {}

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    if (!mg.isValidRef(this.dst)) {
      console.warn(`TroopPlaneExecution: ref ${this.dst} not valid`);
      this.active = false;
      return;
    }
    if (mg.config().isUnitDisabled(UnitType.TroopPlane)) {
      this.active = false;
      return;
    }
    this.speed = mg.config().nukeSpeed(UnitType.TroopPlane);
    this.pathFinder = UniversalPathFinding.Parabola(mg, {
      increment: this.speed,
      // A plane flies straight, a missile arcs.
      distanceBasedHeight: false,
    });

    const src = this.player.canBuild(UnitType.TroopPlane, this.dst);
    if (src === false) {
      console.warn(`${this.player} cannot send a troop plane to ${this.dst}`);
      this.active = false;
      return;
    }
    this.troops = Math.min(this.troops, this.player.troops());
    if (!(this.troops >= 1)) {
      this.active = false;
      return;
    }
    this.src = src;

    const trajectory = this.pathFinder.findPath(src, this.dst) ?? [];
    this.plane = this.player.buildUnit(UnitType.TroopPlane, src, {
      targetTile: this.dst,
      trajectory,
      troops: this.troops,
    });
    this.mg.recordMotionPlan({
      kind: "grid",
      unitId: this.plane.id(),
      planId: 1,
      startTick: ticks + 1,
      ticksPerStep: 1,
      path: trajectory,
    });

    const target = mg.owner(this.dst);
    if (target.isPlayer()) {
      const targetPlayer = target;
      if (
        targetPlayer.type() !== PlayerType.Bot &&
        this.player.type() !== PlayerType.Bot
      ) {
        const request = this.player
          .incomingAllianceRequests()
          .find((ar) => ar.requestor() === targetPlayer);
        request?.reject();
      }
      mg.displayIncomingUnit(
        this.plane.id(),
        "events_display.troop_plane_inbound",
        MessageType.NAVAL_INVASION_INBOUND,
        targetPlayer.id(),
      );
    }
  }

  tick(ticks: number): void {
    if (!this.active || this.plane === null || this.src === null) {
      this.active = false;
      return;
    }
    // Shot down by a SAM (or removed otherwise): the troops are lost.
    if (!this.plane.isActive()) {
      this.active = false;
      return;
    }

    const result = this.pathFinder.next(this.src, this.dst, this.speed);
    if (result.status === PathStatus.COMPLETE) {
      this.plane.move(result.node);
      // Same rule as NukeExecution: a SAM missile about to hit the plane on
      // its last step wins, the SAM execution deletes it.
      const intercepted =
        this.mg.nearbyUnits(
          this.dst,
          this.mg.config().defaultSamMissileSpeed(),
          UnitType.SAMMissile,
          ({ unit }) =>
            isUnit(unit) &&
            unit.owner() !== this.plane?.owner() &&
            unit.targetUnit()?.id() === this.plane?.id(),
        ).length >= 1;
      if (!intercepted) this.land();
    } else if (result.status === PathStatus.NEXT) {
      this.updateTargetable();
      this.plane.move(result.node);
      // SAMs read the index to predict where the plane will be.
      this.plane.setTrajectoryIndex(this.pathFinder.currentIndex());
    }
  }

  private updateTargetable(): void {
    if (this.plane === null || this.src === null) return;
    const rangeSq = this.mg.config().defaultNukeTargetableRange() ** 2;
    const tile = this.plane.tile();
    this.plane.setTargetable(
      this.mg.euclideanDistSquared(tile, this.dst) < rangeSq ||
        this.mg.euclideanDistSquared(tile, this.src) < rangeSq,
    );
  }

  private land(): void {
    const plane = this.plane!;
    const troops = plane.troops();
    // The attacker may have changed if a teammate took over a disconnected
    // player's units.
    const attacker = plane.owner();
    plane.setReachedTarget();
    plane.delete(false);
    this.active = false;

    const owner = this.mg.owner(this.dst);
    const cannotLand =
      !this.mg.isLand(this.dst) ||
      owner === attacker ||
      (owner.isPlayer() && !attacker.canAttackPlayer(owner));
    if (cannotLand) {
      attacker.addTroops(troops);
      return;
    }

    // Like a transport ship landing: take the drop tile, then attack from it.
    // The attack wave spreads out from the point; the drop zone the client
    // previews is where the first tiles fall.
    attacker.conquer(this.dst);
    // Spared from encirclement annexation while held (PlayerExecution).
    attacker.addAirhead(this.dst);
    this.mg.addExecution(
      new AttackExecution(troops, attacker, owner.id(), this.dst, false),
    );
  }

  /** The plane in flight, or null before take-off and after an early abort. */
  getPlane(): Unit | null {
    return this.plane;
  }

  owner(): Player {
    return this.player;
  }

  isActive(): boolean {
    return this.active;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return TroopPlaneExecutionSnapshot.write({
      active: this.active,
      pathFinder:
        this.pathFinder === undefined ? null : parabolaState(this.pathFinder),
      plane: w.unitOrNull(this.plane),
      player: w.player(this.player),
      dst: this.dst,
      src: this.src,
      speed: this.speed,
      troops: this.troops,
    });
  }

  restoreSnapshot(s: TroopPlaneState, r: SnapshotReader): void {
    this.mg = r.game;
    this.active = s.active;
    if (s.pathFinder !== null) {
      this.pathFinder = restoreParabola(r.game, s.pathFinder);
    }
    this.plane = r.unitOrNull(s.plane);
    this.player = r.player(s.player);
    this.dst = s.dst;
    this.src = s.src;
    this.speed = s.speed;
    this.troops = s.troops;
  }
}

const TroopPlaneStateSchema = z.object({
  active: z.boolean(),
  pathFinder: ParabolaSchema.nullable(),
  plane: zRef().nullable(),
  player: zPlayerRef(),
  // Unvalidated until init() checks it.
  dst: zInt(),
  src: zTile().nullable(),
  speed: zNum(),
  troops: zFinite(),
});
type TroopPlaneState = z.infer<typeof TroopPlaneStateSchema>;

export const TroopPlaneExecutionSnapshot = execSnapshotType({
  name: "TroopPlane",
  version: 1,
  schema: TroopPlaneStateSchema,
  cls: () => TroopPlaneExecution,
});
