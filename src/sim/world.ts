import {
  Airship,
  BaronState,
  ChainBridge,
  ChronicleEntry,
  ChronicleKind,
  CollapseReason,
  FactionId,
  Island,
  STRUCTURE_SPECS,
  Structure,
  StructureType,
  WorldState
} from './types';
import { computeIslandEquilibrium, evaluateWorldEquilibrium } from './physics';

let idCounter = 100;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${idCounter}_${Math.floor(Math.random() * 1000)}`;
}

export function getEraName(day: number, collapsedCount: number): string {
  if (collapsedCount === 0 && day < 25) return 'First Drift — Age of Chains';
  if (collapsedCount === 0) return 'High Buoyancy — Gilded Skies';
  if (collapsedCount <= 2) return 'The Cracked Horizon';
  if (collapsedCount <= 5) return 'Age of Dangling Iron';
  return 'The Shattered Firmament';
}

export function addChronicle(
  world: WorldState,
  kind: ChronicleKind,
  headline: string,
  detail: string,
  islandId?: string
): ChronicleEntry {
  world.era = getEraName(world.day, world.totalCollapsed);
  const entry: ChronicleEntry = {
    id: nextId('chr'),
    day: Math.floor(world.day),
    era: world.era,
    kind,
    headline,
    detail,
    islandId
  };
  world.chronicle.unshift(entry);
  if (world.chronicle.length > 120) {
    world.chronicle.length = 120;
  }
  return entry;
}

function makeIsland(cfg: {
  id: string;
  name: string;
  title: string;
  faction: FactionId;
  x: number;
  y: number;
  z: number;
  radius: number;
  thickness: number;
  crystalMax: number;
  liftPerCrystal: number;
  hasWaterfall: boolean;
  waterfallAngle: number;
  seed: number;
  structures: { type: StructureType; x: number; z: number; rotation?: number }[];
}): Island {
  const baseMass = Math.round(cfg.radius * cfg.radius * 0.95);
  const structures: Structure[] = cfg.structures.map((s, idx) => ({
    id: `${cfg.id}_s${idx}`,
    type: s.type,
    x: s.x,
    z: s.z,
    mass: STRUCTURE_SPECS[s.type].mass,
    builtDay: 1,
    rotation: s.rotation ?? idx * 1.1
  }));
  const pop = structures.reduce((sum, s) => sum + STRUCTURE_SPECS[s.type].population, 25);

  const island: Island = {
    id: cfg.id,
    name: cfg.name,
    title: cfg.title,
    faction: cfg.faction,
    x: cfg.x,
    y: cfg.y,
    z: cfg.z,
    radius: cfg.radius,
    thickness: cfg.thickness,
    baseMass,
    crystalMax: cfg.crystalMax,
    crystalRemaining: cfg.crystalMax,
    liftPerCrystal: cfg.liftPerCrystal,
    hasWaterfall: cfg.hasWaterfall,
    waterfallAngle: cfg.waterfallAngle,
    seed: cfg.seed,
    structures,
    population: pop,
    refugeesHosted: 0,
    status: 'floating',
    collapseReason: null,
    collapsedDay: null,
    totalMass: baseMass,
    liftCapacity: cfg.crystalMax * cfg.liftPerCrystal,
    netLift: 0,
    comX: 0,
    comZ: 0,
    tiltXDeg: 0,
    tiltZDeg: 0,
    tiltMagDeg: 0,
    altitudeOffset: 0,
    bobPhase: cfg.seed * 0.73
  };
  return island;
}

export function createInitialWorld(): WorldState {
  const islands: Island[] = [
    makeIsland({
      id: 'highspire',
      name: 'Highspire',
      title: 'Crown Capital of the Aureate Spire',
      faction: 'player',
      x: 0,
      y: 4,
      z: 0,
      radius: 14.5,
      thickness: 15,
      crystalMax: 100,
      liftPerCrystal: 4.3,
      hasWaterfall: true,
      waterfallAngle: 0.9,
      seed: 11,
      structures: [
        { type: 'citadel', x: 0.4, z: -0.6, rotation: 0.2 },
        { type: 'skydock', x: 7.2, z: 2.2, rotation: 0.4 },
        { type: 'granary', x: -5.8, z: -2.0, rotation: 1.5 },
        { type: 'forge', x: -2.5, z: 4.5, rotation: 2.1 }
      ]
    }),
    makeIsland({
      id: 'copperwind',
      name: 'Copperwind',
      title: 'Foundry Isle of Brass Chains',
      faction: 'player',
      x: 34,
      y: 7,
      z: -8,
      radius: 11.5,
      thickness: 12,
      crystalMax: 85,
      liftPerCrystal: 3.4,
      hasWaterfall: true,
      waterfallAngle: 2.4,
      seed: 23,
      structures: [
        { type: 'forge', x: -1.5, z: -1.2, rotation: 0.5 },
        { type: 'skydock', x: -5.5, z: 2.5, rotation: 3.1 },
        { type: 'mine', x: 3.5, z: -0.5, rotation: 1.2 }
      ]
    }),
    makeIsland({
      id: 'galewatch',
      name: 'Galewatch',
      title: 'Windward Bastion',
      faction: 'player',
      x: -31,
      y: 2,
      z: 14,
      radius: 11.0,
      thickness: 11.5,
      crystalMax: 82,
      liftPerCrystal: 3.25,
      hasWaterfall: true,
      waterfallAngle: 4.2,
      seed: 37,
      structures: [
        { type: 'skydock', x: 4.8, z: -2.2, rotation: 0.8 },
        { type: 'granary', x: -3.2, z: 1.5, rotation: 2.0 }
      ]
    }),
    makeIsland({
      id: 'sunreach',
      name: 'Sunreach',
      title: 'Terraced Sky-Orchard',
      faction: 'player',
      x: -10,
      y: 9,
      z: -34,
      radius: 10.2,
      thickness: 10,
      crystalMax: 78,
      liftPerCrystal: 3.1,
      hasWaterfall: false,
      waterfallAngle: 0,
      seed: 41,
      structures: [
        { type: 'granary', x: 0.5, z: 1.2, rotation: 0.3 },
        { type: 'skydock', x: -3.8, z: 4.2, rotation: 1.7 }
      ]
    }),
    makeIsland({
      id: 'windhollow',
      name: 'Windhollow',
      title: 'Unclaimed Aether Shelf',
      faction: 'player',
      x: 16,
      y: -1,
      z: 32,
      radius: 10.8,
      thickness: 11,
      crystalMax: 90,
      liftPerCrystal: 3.3,
      hasWaterfall: true,
      waterfallAngle: 5.5,
      seed: 53,
      structures: [{ type: 'granary', x: 0, z: 0, rotation: 0.9 }]
    }),
    // Rival Baron 1: Baroness Vaelen
    makeIsland({
      id: 'ashveil',
      name: 'Ashveil',
      title: "Baroness Vaelen's Iron Seat",
      faction: 'vaelen',
      x: 52,
      y: 11,
      z: 24,
      radius: 12.2,
      thickness: 13.5,
      crystalMax: 84,
      liftPerCrystal: 3.5,
      hasWaterfall: false,
      waterfallAngle: 0,
      seed: 67,
      structures: [
        { type: 'citadel', x: 0.2, z: 0.2, rotation: 0.6 },
        { type: 'forge', x: 4.2, z: -2.0, rotation: 1.1 },
        { type: 'skydock', x: -5.4, z: -1.8, rotation: 2.9 }
      ]
    }),
    makeIsland({
      id: 'cinderholm',
      name: 'Cinderholm',
      title: "Vaelen's Deep Quarry",
      faction: 'vaelen',
      x: 68,
      y: 4,
      z: -16,
      radius: 9.8,
      thickness: 10.5,
      crystalMax: 70,
      liftPerCrystal: 3.0,
      hasWaterfall: false,
      waterfallAngle: 0,
      seed: 71,
      structures: [
        { type: 'mine', x: 1.8, z: 0.5, rotation: 0.4 },
        { type: 'forge', x: -2.8, z: -1.4, rotation: 2.3 }
      ]
    }),
    // Rival Baron 2: Lord Corvus
    makeIsland({
      id: 'stormcrown',
      name: 'Stormcrown',
      title: "Lord Corvus's High Aerie",
      faction: 'corvus',
      x: -54,
      y: 12,
      z: -18,
      radius: 13.0,
      thickness: 14,
      crystalMax: 92,
      liftPerCrystal: 3.7,
      hasWaterfall: true,
      waterfallAngle: 1.8,
      seed: 83,
      structures: [
        { type: 'citadel', x: -0.5, z: 0.5, rotation: 1.2 },
        { type: 'skydock', x: 5.5, z: 2.8, rotation: 0.2 },
        { type: 'granary', x: -4.6, z: -2.5, rotation: 2.6 }
      ]
    }),
    makeIsland({
      id: 'frostwake',
      name: 'Frostwake',
      title: "Corvus's Spire Outpost",
      faction: 'corvus',
      x: -48,
      y: 0,
      z: 44,
      radius: 9.6,
      thickness: 9.5,
      crystalMax: 72,
      liftPerCrystal: 3.05,
      hasWaterfall: false,
      waterfallAngle: 0,
      seed: 97,
      structures: [
        { type: 'mine', x: -1.2, z: 1.6, rotation: 0.7 },
        { type: 'skydock', x: 3.2, z: -2.0, rotation: 1.9 }
      ]
    }),
    // Rival Baron 3: Archon Mirella
    makeIsland({
      id: 'ambercrest',
      name: 'Ambercrest',
      title: "Archon Mirella's Gilded Keep",
      faction: 'mirella',
      x: 24,
      y: 14,
      z: -48,
      radius: 12.0,
      thickness: 12.5,
      crystalMax: 88,
      liftPerCrystal: 3.55,
      hasWaterfall: true,
      waterfallAngle: 3.4,
      seed: 109,
      structures: [
        { type: 'citadel', x: 0.0, z: -0.3, rotation: 2.1 },
        { type: 'skydock', x: -4.5, z: 4.0, rotation: 0.9 },
        { type: 'granary', x: 4.0, z: -2.5, rotation: 1.4 }
      ]
    }),
    makeIsland({
      id: 'duskreach',
      name: 'Duskreach',
      title: "Mirella's Lantern Terrace",
      faction: 'mirella',
      x: -14,
      y: 3,
      z: 56,
      radius: 9.8,
      thickness: 10,
      crystalMax: 74,
      liftPerCrystal: 3.1,
      hasWaterfall: false,
      waterfallAngle: 0,
      seed: 127,
      structures: [
        { type: 'granary', x: 1.0, z: -1.0, rotation: 0.5 },
        { type: 'skydock', x: -3.0, z: -3.5, rotation: 2.5 }
      ]
    }),
    makeIsland({
      id: 'driftstone',
      name: 'Driftstone',
      title: 'Ancient Crystal Monolith',
      faction: 'neutral',
      x: -36,
      y: 16,
      z: -52,
      radius: 8.8,
      thickness: 11,
      crystalMax: 95,
      liftPerCrystal: 3.3,
      hasWaterfall: true,
      waterfallAngle: 0.4,
      seed: 139,
      structures: []
    })
  ];

  const islandById = new Map(islands.map((i) => [i.id, i]));
  const chainPairs: [string, string, number][] = [
    ['highspire', 'copperwind', 1.0],
    ['highspire', 'galewatch', 1.0],
    ['highspire', 'sunreach', 1.05],
    ['highspire', 'windhollow', 1.0],
    ['copperwind', 'ashveil', 1.0],
    ['copperwind', 'cinderholm', 0.95],
    ['copperwind', 'ambercrest', 1.0],
    ['galewatch', 'stormcrown', 1.05],
    ['galewatch', 'frostwake', 0.95],
    ['sunreach', 'ambercrest', 1.0],
    ['sunreach', 'stormcrown', 1.0],
    ['sunreach', 'driftstone', 1.05],
    ['windhollow', 'ashveil', 1.0],
    ['windhollow', 'duskreach', 1.0],
    ['duskreach', 'frostwake', 0.95]
  ];

  const chains: ChainBridge[] = chainPairs.map(([aId, bId, maxTension], idx) => {
    const a = islandById.get(aId)!;
    const b = islandById.get(bId)!;
    const angleA = Math.atan2(b.z - a.z, b.x - a.x);
    const angleB = Math.atan2(a.z - b.z, a.x - b.x);
    return {
      id: `chain_${idx + 1}`,
      islandA: aId,
      islandB: bId,
      anchorAngleA: angleA,
      anchorAngleB: angleB,
      maxTension,
      tension: 0.15,
      status: 'intact',
      snappedDay: null
    };
  });

  const barons: BaronState[] = [
    {
      faction: 'vaelen',
      name: 'Baroness Vaelen',
      epithet: 'Iron-Smelter of Ashveil',
      color: '#ef4444',
      gold: 180,
      greed: 0.72,
      actionTimer: 18
    },
    {
      faction: 'corvus',
      name: 'Lord Corvus',
      epithet: 'Storm-Warden of the West',
      color: '#a855f7',
      gold: 210,
      greed: 0.55,
      actionTimer: 26
    },
    {
      faction: 'mirella',
      name: 'Archon Mirella',
      epithet: 'Gilded Ledger of Ambercrest',
      color: '#14b8a6',
      gold: 240,
      greed: 0.42,
      actionTimer: 34
    }
  ];

  const world: WorldState = {
    version: 1,
    worldName: 'The Aetherium Drift',
    day: 1,
    era: 'First Drift — Age of Chains',
    gold: 420,
    aether: 65,
    totalCollapsed: 0,
    totalSnappedChains: 0,
    totalRefugeesDisplaced: 0,
    weather: 'golden',
    autoWeather: false,
    simSpeed: 1,
    selectedIslandId: 'highspire',
    islands,
    chains,
    airships: [],
    barons,
    chronicle: []
  };

  // Evaluate initial equilibrium
  for (const isl of world.islands) {
    const eq = computeIslandEquilibrium(isl, world.chains);
    Object.assign(isl, {
      totalMass: eq.totalMass,
      liftCapacity: eq.liftCapacity,
      netLift: eq.netLift,
      comX: eq.comX,
      comZ: eq.comZ,
      tiltXDeg: eq.tiltXDeg,
      tiltZDeg: eq.tiltZDeg,
      tiltMagDeg: eq.tiltMagDeg,
      altitudeOffset: eq.altitudeOffset
    });
  }
  evaluateWorldEquilibrium(world);

  // Spawn initial trade airships between surviving Sky-Docks
  const dockRoutes: [string, string, string][] = [
    ['highspire', 'copperwind', 'S.S. Aureate Lark'],
    ['copperwind', 'ashveil', 'S.S. Brass Horizon'],
    ['highspire', 'galewatch', 'S.S. Cloudrunner'],
    ['galewatch', 'stormcrown', 'S.S. Gale Sovereign'],
    ['sunreach', 'ambercrest', 'S.S. Sunward Wing'],
    ['highspire', 'sunreach', 'S.S. Aether Shuttle'],
    ['duskreach', 'frostwake', 'S.S. Lantern Drift']
  ];

  world.airships = dockRoutes.map(([fromId, toId, name], idx) => {
    const from = islandById.get(fromId)!;
    return {
      id: `ship_${idx + 1}`,
      name,
      fromIslandId: fromId,
      toIslandId: toId,
      progress: (idx * 0.17) % 0.9,
      speed: 0.045 + (idx % 3) * 0.008,
      cargoGold: 18 + (idx % 4) * 6,
      isRefugeeSkiff: false,
      refugeeCount: 0,
      x: from.x,
      y: from.y + 8,
      z: from.z,
      heading: 0
    };
  });

  addChronicle(
    world,
    'founding',
    'Highspire Crowned Over the Abyss',
    'Twelve floating isles linked by fifteen iron chain-bridges hold steady above the cloud-sea.'
  );

  return world;
}

export interface SimulationEvents {
  onBuild?: (island: Island, structure: Structure) => void;
  onMine?: (island: Island, amount: number, goldGained: number) => void;
  onChainSnap?: (chain: ChainBridge, islandA: Island, islandB: Island) => void;
  onIslandCollapse?: (island: Island, reason: CollapseReason) => void;
  onAirshipArrive?: (ship: Airship, destination: Island) => void;
  onMutate?: () => void;
}

export function getDockedIslands(world: WorldState): Island[] {
  return world.islands.filter(
    (isl) => isl.status === 'floating' && isl.structures.some((s) => s.type === 'skydock')
  );
}

export function placeStructureOnIsland(
  world: WorldState,
  islandId: string,
  type: StructureType,
  localX: number,
  localZ: number,
  opts: { free?: boolean; events?: SimulationEvents } = {}
): { ok: boolean; error?: string; structure?: Structure } {
  const island = world.islands.find((i) => i.id === islandId);
  if (!island || island.status !== 'floating') {
    return { ok: false, error: 'Island is not available.' };
  }

  const spec = STRUCTURE_SPECS[type];
  if (!opts.free && world.gold < spec.cost) {
    return { ok: false, error: `Need ${spec.cost} gold (have ${Math.floor(world.gold)}).` };
  }

  // Clamp placement inside usable plateau radius (88% of radius so edge weights have dramatic torque)
  const maxR = island.radius * 0.86;
  const dist = Math.hypot(localX, localZ);
  let px = localX;
  let pz = localZ;
  if (dist > maxR && dist > 0.001) {
    px = (localX / dist) * maxR;
    pz = (localZ / dist) * maxR;
  }

  if (!opts.free) {
    world.gold -= spec.cost;
  }

  const structure: Structure = {
    id: nextId('st'),
    type,
    x: Number(px.toFixed(3)),
    z: Number(pz.toFixed(3)),
    mass: spec.mass,
    builtDay: Math.floor(world.day),
    rotation: Math.atan2(pz, px)
  };

  island.structures.push(structure);
  island.population += spec.population;

  if (type === 'citadel' && island.faction === 'player') {
    addChronicle(
      world,
      'build',
      `Citadel Raised on ${island.name}`,
      `A new royal keep (+42t) shifts ${island.name}'s center of mass.`,
      island.id
    );
  }

  // If this is a new Sky-Dock and we have fewer than 9 trade ships, spawn a new airship
  if (type === 'skydock') {
    const docks = getDockedIslands(world);
    if (docks.length >= 2 && world.airships.filter((s) => !s.isRefugeeSkiff).length < 9) {
      const other = docks.find((d) => d.id !== island.id)!;
      world.airships.push({
        id: nextId('ship'),
        name: `S.S. ${island.name} Runner`,
        fromIslandId: island.id,
        toIslandId: other.id,
        progress: 0.05,
        speed: 0.052,
        cargoGold: 22,
        isRefugeeSkiff: false,
        refugeeCount: 0,
        x: island.x,
        y: island.y + 8,
        z: island.z,
        heading: 0
      });
    }
  }

  opts.events?.onBuild?.(island, structure);
  resolveWorldStability(world, opts.events);
  opts.events?.onMutate?.();

  return { ok: true, structure };
}

export function mineCrystalOnIsland(
  world: WorldState,
  islandId: string,
  amount = 10,
  opts: { events?: SimulationEvents; silentChronicle?: boolean } = {}
): { ok: boolean; mined: number; goldGained: number } {
  const island = world.islands.find((i) => i.id === islandId);
  if (!island || island.status !== 'floating') {
    return { ok: false, mined: 0, goldGained: 0 };
  }

  const mined = Math.min(island.crystalRemaining, Math.max(1, amount));
  island.crystalRemaining = Math.max(0, Number((island.crystalRemaining - mined).toFixed(3)));
  const goldGained = Math.round(mined * 11);
  const aetherGained = Math.round(mined * 2.5);

  if (island.faction === 'player' || island.faction === 'neutral') {
    world.gold += goldGained;
    world.aether += aetherGained;
  }

  if (!opts.silentChronicle && island.crystalRemaining / island.crystalMax < 0.45) {
    addChronicle(
      world,
      'mine',
      `Core Exhaustion Warning at ${island.name}`,
      `Lift-crystal reserve stripped to ${Math.round(island.crystalRemaining)}/${island.crystalMax}. Buoyancy margin failing.`,
      island.id
    );
  }

  opts.events?.onMine?.(island, mined, goldGained);
  resolveWorldStability(world, opts.events);
  opts.events?.onMutate?.();

  return { ok: true, mined, goldGained };
}

export function snapChain(
  world: WorldState,
  chain: ChainBridge,
  events?: SimulationEvents
): void {
  if (chain.status !== 'intact') return;
  const islA = world.islands.find((i) => i.id === chain.islandA);
  const islB = world.islands.find((i) => i.id === chain.islandB);

  const aAlive = islA && islA.status === 'floating';
  const bAlive = islB && islB.status === 'floating';

  if (aAlive && bAlive) {
    chain.status = 'dangling_both';
  } else if (aAlive) {
    chain.status = 'dangling_a';
  } else if (bAlive) {
    chain.status = 'dangling_b';
  } else {
    chain.status = 'severed';
  }

  chain.tension = 0;
  chain.snappedDay = Math.floor(world.day);
  world.totalSnappedChains += 1;

  if (islA && islB) {
    addChronicle(
      world,
      'chain_snap',
      `Iron Chain Snapped: ${islA.name} — ${islB.name}`,
      `Load tension exceeded breaking point. Broken iron links now dangle over the abyss.`,
      islA.id
    );
    events?.onChainSnap?.(chain, islA, islB);
  }
}

export function triggerIslandCollapse(
  world: WorldState,
  island: Island,
  reason: CollapseReason,
  events?: SimulationEvents
): void {
  if (island.status !== 'floating') return;

  island.status = 'collapsed';
  island.collapseReason = reason;
  island.collapsedDay = Math.floor(world.day);
  world.totalCollapsed += 1;

  const reasonText =
    reason === 'buoyancy_loss'
      ? `crystal-core exhaustion (net lift ${island.netLift.toFixed(1)}t)`
      : `catastrophic tilt (${island.tiltMagDeg.toFixed(1)}° > 35°)`;

  // 1. Snap all connected chains -> permanent dangling scars on surviving neighbors
  for (const ch of world.chains) {
    if (ch.status === 'intact' && (ch.islandA === island.id || ch.islandB === island.id)) {
      snapChain(world, ch, events);
    } else if (ch.status === 'dangling_both') {
      ch.status = ch.islandA === island.id ? 'dangling_b' : 'dangling_a';
    } else if (
      (ch.status === 'dangling_a' && ch.islandA === island.id) ||
      (ch.status === 'dangling_b' && ch.islandB === island.id)
    ) {
      ch.status = 'severed';
    }
  }

  // 2. Evacuate refugees to nearest surviving floating island
  const survivors = world.islands
    .filter((i) => i.status === 'floating' && i.id !== island.id)
    .sort((a, b) => Math.hypot(a.x - island.x, a.z - island.z) - Math.hypot(b.x - island.x, b.z - island.z));

  const refugeeCount = Math.max(12, Math.round(island.population * 0.72));
  world.totalRefugeesDisplaced += refugeeCount;

  if (survivors.length > 0) {
    const sanctuary = survivors[0];
    sanctuary.population += refugeeCount;
    sanctuary.refugeesHosted += refugeeCount;
    world.airships.push({
      id: nextId('skiff'),
      name: `${island.name} Refugee Skiff`,
      fromIslandId: island.id,
      toIslandId: sanctuary.id,
      progress: 0.02,
      speed: 0.095,
      cargoGold: 0,
      isRefugeeSkiff: true,
      refugeeCount,
      x: island.x,
      y: island.y + 4,
      z: island.z,
      heading: 0
    });

    addChronicle(
      world,
      'refugees',
      `${refugeeCount} Refugees Flee ${island.name}`,
      `Emergency skiffs carried survivors to ${sanctuary.name} as the skyline fractured.`,
      sanctuary.id
    );
  }

  // 3. Reroute or sever airship trade routes involving this island
  const dockedSurvivors = getDockedIslands(world);
  let severedRoutes = 0;
  for (const ship of world.airships) {
    if (ship.isRefugeeSkiff) continue;
    if (ship.fromIslandId === island.id || ship.toIslandId === island.id) {
      severedRoutes += 1;
      if (dockedSurvivors.length >= 2) {
        const idx = Math.floor(Math.random() * dockedSurvivors.length);
        const from = dockedSurvivors[idx];
        const to = dockedSurvivors[(idx + 1) % dockedSurvivors.length];
        ship.fromIslandId = from.id;
        ship.toIslandId = to.id;
        ship.progress = 0.05;
      } else {
        ship.speed = 0;
      }
    }
  }

  if (severedRoutes > 0) {
    addChronicle(
      world,
      'trade_severed',
      `Trade Routes Severed at ${island.name}`,
      `${severedRoutes} sky-lane${severedRoutes > 1 ? 's' : ''} collapsed into the cloud abyss; surviving airships rerouted.`,
      island.id
    );
  }

  // 4. Chronicle the permanent fall
  addChronicle(
    world,
    'collapse',
    `${island.name} Plunged Into the Abyss!`,
    `Fell on Day ${Math.floor(world.day)} due to ${reasonText}. Permanent chain scars mark its empty sky.`,
    island.id
  );

  // If the collapsed island was selected, keep it inspectable or let UI show fallen memorial
  events?.onIslandCollapse?.(island, reason);
}

/**
 * Evaluates equilibrium, snaps over-tensioned chains, and triggers collapses
 * iteratively so cascading chain-snaps & tilt collapses resolve cleanly.
 */
export function resolveWorldStability(world: WorldState, events?: SimulationEvents): void {
  for (let pass = 0; pass < 4; pass++) {
    const { chainsToSnap, islandsToCollapse } = evaluateWorldEquilibrium(world);
    let changed = false;

    for (const ch of chainsToSnap) {
      if (ch.status === 'intact') {
        snapChain(world, ch, events);
        changed = true;
      }
    }

    for (const item of islandsToCollapse) {
      if (item.island.status === 'floating') {
        triggerIslandCollapse(world, item.island, item.reason, events);
        changed = true;
      }
    }

    if (!changed) break;
  }
  // Final pass to refresh numbers after any snaps/collapses
  evaluateWorldEquilibrium(world);
}

/**
 * Advances continuous simulation: day clock, income, airships, rival sky-barons.
 */
export function stepWorldSimulation(
  world: WorldState,
  dtSec: number,
  events?: SimulationEvents
): void {
  const dt = Math.min(0.1, Math.max(0, dtSec)) * world.simSpeed;
  if (dt <= 0) return;

  const prevDay = Math.floor(world.day);
  world.day += dt * 0.28; // ~3.5 sec per in-game day at 1x
  const currDay = Math.floor(world.day);

  // Daily passive income from player structures
  if (currDay > prevDay) {
    let dailyGold = 0;
    for (const isl of world.islands) {
      if (isl.status !== 'floating' || isl.faction !== 'player') continue;
      for (const s of isl.structures) {
        dailyGold += STRUCTURE_SPECS[s.type].goldPerDay;
      }
    }
    world.gold += dailyGold;
    world.era = getEraName(world.day, world.totalCollapsed);
  }

  // Update airships
  const islandMap = new Map(world.islands.map((i) => [i.id, i]));
  const docked = getDockedIslands(world);

  for (let i = world.airships.length - 1; i >= 0; i--) {
    const ship = world.airships[i];
    const from = islandMap.get(ship.fromIslandId);
    const to = islandMap.get(ship.toIslandId);
    if (!from || !to) {
      world.airships.splice(i, 1);
      continue;
    }

    ship.progress += ship.speed * dt;
    if (ship.progress >= 1.0) {
      if (ship.isRefugeeSkiff) {
        world.airships.splice(i, 1);
        continue;
      }
      // Trade cargo delivered!
      if (to.faction === 'player' || from.faction === 'player') {
        world.gold += ship.cargoGold;
      }
      events?.onAirshipArrive?.(ship, to);

      // Pick next route from current destination
      if (docked.length >= 2) {
        const candidates = docked.filter((d) => d.id !== to.id);
        const nextDest = candidates[Math.floor(Math.random() * candidates.length)];
        ship.fromIslandId = to.id;
        ship.toIslandId = nextDest.id;
        ship.progress = 0;
      } else {
        ship.progress = 0;
      }
    }

    // Smooth curved flight path with altitude arc
    const t = Math.max(0, Math.min(1, ship.progress));
    const midX = (from.x + to.x) * 0.5 + (to.z - from.z) * 0.14;
    const midZ = (from.z + to.z) * 0.5 - (to.x - from.x) * 0.14;
    const midY = Math.max(from.y, to.y) + 12.5;

    const u = 1 - t;
    const nx = u * u * from.x + 2 * u * t * midX + t * t * to.x;
    const ny = u * u * (from.y + 5) + 2 * u * t * midY + t * t * (to.y + 5);
    const nz = u * u * from.z + 2 * u * t * midZ + t * t * to.z;

    const dx = nx - ship.x;
    const dz = nz - ship.z;
    if (Math.hypot(dx, dz) > 0.001) {
      ship.heading = Math.atan2(dx, dz);
    }
    ship.x = nx;
    ship.y = ny;
    ship.z = nz;
  }

  // Update Rival Sky-Barons
  for (const baron of world.barons) {
    baron.actionTimer -= dt;
    if (baron.actionTimer > 0) continue;
    baron.actionTimer = 14 + Math.random() * 14;

    const owned = world.islands.filter((i) => i.status === 'floating' && i.faction === baron.faction);
    if (owned.length === 0) continue;

    const target = owned[Math.floor(Math.random() * owned.length)];
    // Greedy barons sometimes over-mine their lift crystal!
    if (Math.random() < baron.greed && target.crystalRemaining > 18) {
      const amount = 5 + Math.floor(Math.random() * 6);
      mineCrystalOnIsland(world, target.id, amount, { events, silentChronicle: true });
      baron.gold += amount * 9;
      if (target.status === 'floating' && target.netLift < 45) {
        addChronicle(
          world,
          'baron',
          `${baron.name} Over-Mines ${target.name}`,
          `Reckless crystal extraction leaves ${target.name} sagging with only ${target.netLift.toFixed(0)}t lift margin.`,
          target.id
        );
      }
    } else if (target.structures.length < 7) {
      const pool: StructureType[] = ['forge', 'mine', 'granary', 'skydock'];
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      const angle = Math.random() * Math.PI * 2;
      const r = target.radius * (0.25 + Math.random() * 0.45);
      placeStructureOnIsland(world, target.id, chosen, Math.cos(angle) * r, Math.sin(angle) * r, {
        free: true,
        events
      });
    }
  }
}

/**
 * Checks the entire WorldState for any NaN or Infinity values.
 */
export function findNaNInWorld(world: WorldState): string[] {
  const issues: string[] = [];
  const checkNum = (path: string, val: unknown) => {
    if (typeof val === 'number' && !Number.isFinite(val)) {
      issues.push(`${path} = ${val}`);
    }
  };
  checkNum('world.day', world.day);
  checkNum('world.gold', world.gold);
  checkNum('world.aether', world.aether);
  for (const isl of world.islands) {
    checkNum(`island[${isl.id}].x`, isl.x);
    checkNum(`island[${isl.id}].y`, isl.y);
    checkNum(`island[${isl.id}].z`, isl.z);
    checkNum(`island[${isl.id}].totalMass`, isl.totalMass);
    checkNum(`island[${isl.id}].liftCapacity`, isl.liftCapacity);
    checkNum(`island[${isl.id}].netLift`, isl.netLift);
    checkNum(`island[${isl.id}].comX`, isl.comX);
    checkNum(`island[${isl.id}].comZ`, isl.comZ);
    checkNum(`island[${isl.id}].tiltXDeg`, isl.tiltXDeg);
    checkNum(`island[${isl.id}].tiltZDeg`, isl.tiltZDeg);
    checkNum(`island[${isl.id}].tiltMagDeg`, isl.tiltMagDeg);
    checkNum(`island[${isl.id}].altitudeOffset`, isl.altitudeOffset);
  }
  for (const ch of world.chains) {
    checkNum(`chain[${ch.id}].tension`, ch.tension);
  }
  for (const sh of world.airships) {
    checkNum(`airship[${sh.id}].x`, sh.x);
    checkNum(`airship[${sh.id}].y`, sh.y);
    checkNum(`airship[${sh.id}].z`, sh.z);
  }
  return issues;
}
