import type { ChainBridge, CollapseReason, Island, WorldState } from './types';

export const TILT_COLLAPSE_THRESHOLD_DEG = 35.0;
export const CHAIN_SNAP_TENSION = 1.0;

export interface IslandEquilibrium {
  totalMass: number;
  liftCapacity: number;
  netLift: number;
  comX: number;
  comZ: number;
  tiltXDeg: number;
  tiltZDeg: number;
  tiltMagDeg: number;
  altitudeOffset: number;
  collapseReason: CollapseReason;
}

/**
 * Pure deterministic equilibrium calculation for a single island,
 * taking into account exact structure (x, z) placement, lift crystal reserve,
 * and stabilizing pull from intact connected iron chain-bridges.
 */
export function computeIslandEquilibrium(
  island: Island,
  intactChains: ChainBridge[]
): IslandEquilibrium {
  let structMass = 0;
  let momentX = 0;
  let momentZ = 0;

  for (const s of island.structures) {
    const m = Number.isFinite(s.mass) ? Math.max(0, s.mass) : 0;
    const sx = Number.isFinite(s.x) ? s.x : 0;
    const sz = Number.isFinite(s.z) ? s.z : 0;
    structMass += m;
    momentX += m * sx;
    momentZ += m * sz;
  }

  const totalMass = Math.max(1, island.baseMass + structMass);
  const liftCapacity = Math.max(0, island.crystalRemaining * island.liftPerCrystal);
  const netLift = liftCapacity - totalMass;

  const comX = momentX / totalMass;
  const comZ = momentZ / totalMass;

  // Chain stabilization: each intact chain adds rotational damping/stiffness
  // up to a moderate cap so overloaded islands still tilt and snap their chains.
  let chainRestoringFactor = 1.0;
  for (const c of intactChains) {
    if (c.status === 'intact' && (c.islandA === island.id || c.islandB === island.id)) {
      chainRestoringFactor += 0.08;
    }
  }

  // Rotational stiffness scales with island radius and buoyancy reserve.
  // As crystal reserve drops toward exhaustion, restoring torque weakens noticeably.
  const reserveRatio = Math.max(0.18, Math.min(1.4, liftCapacity / Math.max(1, island.baseMass * 1.45)));
  const effectiveRadius = Math.max(4, island.radius);
  const stiffness = effectiveRadius * 13.5 * reserveRatio * chainRestoringFactor;

  // Overturning torque is proportional to total asymmetric moment (sum m_i * r_i).
  // Pitch around X axis is driven by Z offset; roll around Z axis is driven by -X offset.
  const rawTiltX = (momentZ / stiffness) * 1.65;
  const rawTiltZ = (-momentX / stiffness) * 1.65;

  const tiltXDeg = Number.isFinite(rawTiltX) ? Math.max(-75, Math.min(75, rawTiltX)) : 0;
  const tiltZDeg = Number.isFinite(rawTiltZ) ? Math.max(-75, Math.min(75, rawTiltZ)) : 0;
  const tiltMagDeg = Math.hypot(tiltXDeg, tiltZDeg);

  // Altitude sags visibly as net lift approaches zero
  const maxLift = Math.max(1, island.crystalMax * island.liftPerCrystal);
  const liftMargin = netLift / maxLift;
  const altitudeOffset = Math.max(-9, Math.min(3.5, (liftMargin - 0.35) * 12.0));

  let collapseReason: CollapseReason = null;
  if (netLift < 0) {
    collapseReason = 'buoyancy_loss';
  } else if (tiltMagDeg > TILT_COLLAPSE_THRESHOLD_DEG) {
    collapseReason = 'tilt_overturn';
  }

  return {
    totalMass,
    liftCapacity,
    netLift,
    comX,
    comZ,
    tiltXDeg,
    tiltZDeg,
    tiltMagDeg,
    altitudeOffset,
    collapseReason
  };
}

/**
 * Computes chain tension [0..1.5+] from endpoint tilts, altitude sag, and load imbalance.
 */
export function computeChainTension(
  chain: ChainBridge,
  islandA: Island | undefined,
  islandB: Island | undefined
): number {
  if (chain.status !== 'intact') return 0;
  if (!islandA || !islandB) return 1.5;
  if (islandA.status !== 'floating' || islandB.status !== 'floating') return 1.5;

  // Baseline tautness
  const baseTension = 0.14;

  // Tilt strain from both endpoints
  const tiltStrain = (islandA.tiltMagDeg + islandB.tiltMagDeg) / 48.0;

  // Vertical sag difference strain
  const sagDiff = Math.abs(islandA.altitudeOffset - islandB.altitudeOffset);
  const sagStrain = sagDiff / 10.5;

  // Low buoyancy emergency load sharing
  const lowLiftA = islandA.netLift < 35 ? (35 - islandA.netLift) / 65 : 0;
  const lowLiftB = islandB.netLift < 35 ? (35 - islandB.netLift) / 65 : 0;

  const raw = (baseTension + tiltStrain + sagStrain + lowLiftA + lowLiftB) / Math.max(0.5, chain.maxTension);
  return Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

/**
 * Recalculates equilibrium for all floating islands and tensions for all chains.
 * Returns lists of chains that crossed snap threshold and islands that crossed collapse threshold.
 */
export function evaluateWorldEquilibrium(world: WorldState): {
  chainsToSnap: ChainBridge[];
  islandsToCollapse: { island: Island; reason: CollapseReason }[];
} {
  const islandMap = new Map<string, Island>();
  for (const isl of world.islands) {
    islandMap.set(isl.id, isl);
  }

  const islandsToCollapse: { island: Island; reason: CollapseReason }[] = [];

  for (const isl of world.islands) {
    if (isl.status !== 'floating') continue;
    const eq = computeIslandEquilibrium(isl, world.chains);
    isl.totalMass = eq.totalMass;
    isl.liftCapacity = eq.liftCapacity;
    isl.netLift = eq.netLift;
    isl.comX = eq.comX;
    isl.comZ = eq.comZ;
    isl.tiltXDeg = eq.tiltXDeg;
    isl.tiltZDeg = eq.tiltZDeg;
    isl.tiltMagDeg = eq.tiltMagDeg;
    isl.altitudeOffset = eq.altitudeOffset;

    if (eq.collapseReason) {
      islandsToCollapse.push({ island: isl, reason: eq.collapseReason });
    }
  }

  const chainsToSnap: ChainBridge[] = [];
  for (const ch of world.chains) {
    if (ch.status !== 'intact') {
      ch.tension = 0;
      continue;
    }
    const a = islandMap.get(ch.islandA);
    const b = islandMap.get(ch.islandB);
    ch.tension = computeChainTension(ch, a, b);
    if (ch.tension >= CHAIN_SNAP_TENSION) {
      chainsToSnap.push(ch);
    }
  }

  return { chainsToSnap, islandsToCollapse };
}

/**
 * Preview tilt & net lift if a structure of given mass is placed at (x, z) on an island.
 */
export function previewPlacement(
  island: Island,
  chains: ChainBridge[],
  mass: number,
  x: number,
  z: number
): IslandEquilibrium {
  const ghostIsland: Island = {
    ...island,
    structures: [
      ...island.structures,
      {
        id: '__preview__',
        type: 'citadel',
        x,
        z,
        mass,
        builtDay: 0,
        rotation: 0
      }
    ]
  };
  return computeIslandEquilibrium(ghostIsland, chains);
}
