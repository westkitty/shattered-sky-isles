export type StructureType = 'citadel' | 'mine' | 'skydock' | 'granary' | 'forge';

export type FactionId = 'player' | 'vaelen' | 'corvus' | 'mirella' | 'neutral';

export type WeatherMode = 'golden' | 'storm';

export interface StructureSpec {
  type: StructureType;
  label: string;
  mass: number;
  cost: number;
  goldPerDay: number;
  population: number;
  radius: number;
  color: string;
  description: string;
}

export const STRUCTURE_SPECS: Record<StructureType, StructureSpec> = {
  citadel: {
    type: 'citadel',
    label: 'Citadel',
    mass: 42,
    cost: 120,
    goldPerDay: 8,
    population: 40,
    radius: 2.2,
    color: '#d9a441',
    description: 'Grand royal keep. Heavy mass, high prestige & tribute.'
  },
  mine: {
    type: 'mine',
    label: 'Crystal Mine',
    mass: 28,
    cost: 60,
    goldPerDay: 10,
    population: 18,
    radius: 1.7,
    color: '#38bdf8',
    description: 'Deep core derrick. Extracts aether gold at the cost of lift.'
  },
  skydock: {
    type: 'skydock',
    label: 'Sky-Dock',
    mass: 24,
    cost: 80,
    goldPerDay: 6,
    population: 22,
    radius: 1.9,
    color: '#c08457',
    description: 'Mooring pier for autonomous cargo airships.'
  },
  granary: {
    type: 'granary',
    label: 'Granary',
    mass: 18,
    cost: 45,
    goldPerDay: 4,
    population: 28,
    radius: 1.6,
    color: '#84cc16',
    description: 'Terraced silo & sky-wheat stores. Light and stabilizing.'
  },
  forge: {
    type: 'forge',
    label: 'Sky-Forge',
    mass: 34,
    cost: 90,
    goldPerDay: 11,
    population: 20,
    radius: 1.85,
    color: '#f97316',
    description: 'Heavy iron foundry. High output, significant edge torque.'
  }
};

export interface Structure {
  id: string;
  type: StructureType;
  x: number; // local island X
  z: number; // local island Z
  mass: number;
  builtDay: number;
  rotation: number;
}

export type IslandStatus = 'floating' | 'collapsing' | 'collapsed';

export type CollapseReason = 'buoyancy_loss' | 'tilt_overturn' | null;

export interface Island {
  id: string;
  name: string;
  title: string;
  faction: FactionId;
  x: number;
  y: number;
  z: number;
  radius: number;
  thickness: number;
  baseMass: number;
  crystalMax: number;
  crystalRemaining: number;
  liftPerCrystal: number;
  hasWaterfall: boolean;
  waterfallAngle: number;
  seed: number;
  structures: Structure[];
  population: number;
  refugeesHosted: number;
  status: IslandStatus;
  collapseReason: CollapseReason;
  collapsedDay: number | null;
  // Computed equilibrium state
  totalMass: number;
  liftCapacity: number;
  netLift: number;
  comX: number;
  comZ: number;
  tiltXDeg: number; // pitch around X axis (caused by Z CoM)
  tiltZDeg: number; // roll around Z axis (caused by -X CoM)
  tiltMagDeg: number;
  altitudeOffset: number;
  bobPhase: number;
}

export type ChainStatus = 'intact' | 'dangling_a' | 'dangling_b' | 'dangling_both' | 'severed';

export interface ChainBridge {
  id: string;
  islandA: string;
  islandB: string;
  anchorAngleA: number;
  anchorAngleB: number;
  maxTension: number;
  tension: number; // 0..1+ (snaps >= 1.0)
  status: ChainStatus;
  snappedDay: number | null;
}

export interface Airship {
  id: string;
  name: string;
  fromIslandId: string;
  toIslandId: string;
  progress: number; // 0..1
  speed: number;
  cargoGold: number;
  isRefugeeSkiff: boolean;
  refugeeCount: number;
  x: number;
  y: number;
  z: number;
  heading: number;
}

export interface BaronState {
  faction: FactionId;
  name: string;
  epithet: string;
  color: string;
  gold: number;
  greed: number; // likelihood to over-mine
  actionTimer: number;
}

export type ChronicleKind =
  | 'founding'
  | 'build'
  | 'mine'
  | 'chain_snap'
  | 'collapse'
  | 'refugees'
  | 'trade_severed'
  | 'baron';

export interface ChronicleEntry {
  id: string;
  day: number;
  era: string;
  kind: ChronicleKind;
  headline: string;
  detail: string;
  islandId?: string;
}

export interface WorldState {
  version: number;
  worldName: string;
  day: number;
  era: string;
  gold: number;
  aether: number;
  totalCollapsed: number;
  totalSnappedChains: number;
  totalRefugeesDisplaced: number;
  weather: WeatherMode;
  autoWeather: boolean;
  simSpeed: number;
  selectedIslandId: string | null;
  islands: Island[];
  chains: ChainBridge[];
  airships: Airship[];
  barons: BaronState[];
  chronicle: ChronicleEntry[];
}

export interface AudioEventLog {
  t: number; // seconds since app start
  type:
    | 'build'
    | 'mine'
    | 'creak'
    | 'chain_snap'
    | 'collapse_shear'
    | 'collapse_rumble'
    | 'airship_horn'
    | 'thunder'
    | 'ui_click';
  intensity: number;
  detail?: string;
}
