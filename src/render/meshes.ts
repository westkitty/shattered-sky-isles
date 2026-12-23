import * as THREE from 'three';
import type { FactionId, Island, Structure } from '../sim/types';

export function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export const FACTION_COLORS: Record<FactionId, number> = {
  player: 0xf5b942,
  vaelen: 0xef4444,
  corvus: 0xa855f7,
  mirella: 0x14b8a6,
  neutral: 0x94a3b8
};

export interface IslandVisual {
  root: THREE.Group;
  tiltGroup: THREE.Group;
  plateauMesh: THREE.Mesh;
  crystalGroup: THREE.Group;
  crystalMaterial: THREE.MeshStandardMaterial;
  crystalLight: THREE.PointLight;
  structuresGroup: THREE.Group;
  structureMeshes: Map<string, THREE.Group>;
  selectionRing: THREE.Mesh;
  waterfallPoints?: THREE.Points;
  waterfallMeta?: {
    origin: THREE.Vector3;
    outward: THREE.Vector3;
    velocities: Float32Array;
    phases: Float32Array;
  };
}

export function createIslandVisual(island: Island): IslandVisual {
  const rand = seededRand(island.seed * 31 + 7);
  const root = new THREE.Group();
  root.position.set(island.x, island.y, island.z);

  const tiltGroup = new THREE.Group();
  root.add(tiltGroup);

  // 1. Top lush grassy plateau (raycast target for building placement)
  const topGeo = new THREE.CylinderGeometry(
    island.radius * 0.96,
    island.radius * 1.03,
    1.8,
    24,
    2
  );
  // Subtle organic rim undulation
  const topPos = topGeo.attributes.position;
  for (let i = 0; i < topPos.count; i++) {
    const vx = topPos.getX(i);
    const vy = topPos.getY(i);
    const vz = topPos.getZ(i);
    const r = Math.hypot(vx, vz);
    if (r > 0.5) {
      const ang = Math.atan2(vz, vx);
      const wobble = 1 + 0.055 * Math.sin(ang * 5 + island.seed) + 0.035 * Math.cos(ang * 3 - island.seed);
      topPos.setX(i, vx * wobble);
      topPos.setZ(i, vz * wobble);
    }
    if (vy > 0.5) {
      topPos.setY(i, vy + (rand() - 0.5) * 0.14);
    }
  }
  topGeo.computeVertexNormals();

  const grassColor =
    island.faction === 'vaelen'
      ? 0x5c6848
      : island.faction === 'corvus'
        ? 0x3e6659
        : island.faction === 'mirella'
          ? 0x5a7f45
          : 0x4c8242;

  const topMat = new THREE.MeshStandardMaterial({
    color: grassColor,
    roughness: 0.88,
    metalness: 0.04,
    flatShading: true
  });
  const plateauMesh = new THREE.Mesh(topGeo, topMat);
  plateauMesh.position.y = -0.7;
  plateauMesh.receiveShadow = true;
  plateauMesh.castShadow = true;
  plateauMesh.userData = { islandId: island.id, isPlateau: true };
  tiltGroup.add(plateauMesh);

  // 2. Stratified rocky inverted crag underside
  const rockGeo = new THREE.ConeGeometry(island.radius * 1.02, island.thickness, 18, 5);
  rockGeo.rotateX(Math.PI); // tip pointing down
  const rPos = rockGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    const ang = Math.atan2(vz, vx);
    const radial = Math.hypot(vx, vz);
    if (radial > 0.2) {
      const crag =
        1 +
        0.12 * Math.sin(ang * 4 + vy * 0.35 + island.seed) +
        0.08 * Math.cos(ang * 7 - vy * 0.25);
      rPos.setX(i, vx * crag);
      rPos.setZ(i, vz * crag);
    }
  }
  rockGeo.computeVertexNormals();

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x625a54,
    roughness: 0.92,
    metalness: 0.06,
    flatShading: true
  });
  const rockMesh = new THREE.Mesh(rockGeo, rockMat);
  rockMesh.position.y = -1.55 - island.thickness * 0.5;
  rockMesh.castShadow = true;
  rockMesh.receiveShadow = true;
  rockMesh.userData = { islandId: island.id };
  tiltGroup.add(rockMesh);

  // 3. Embedded glowing Lift-Crystal Core beneath the rocky underside
  const crystalGroup = new THREE.Group();
  crystalGroup.position.y = -island.thickness * 0.85;

  const crystalMaterial = new THREE.MeshStandardMaterial({
    color: 0x4df3ff,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.65,
    roughness: 0.18,
    metalness: 0.22,
    flatShading: true
  });

  const mainShardGeo = new THREE.OctahedronGeometry(island.radius * 0.25, 0);
  mainShardGeo.scale(0.85, 2.2, 0.85);
  const mainShard = new THREE.Mesh(mainShardGeo, crystalMaterial);
  mainShard.position.y = -island.radius * 0.18;
  crystalGroup.add(mainShard);

  // Surrounding smaller crystal spikes
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + island.seed;
    const sGeo = new THREE.OctahedronGeometry(island.radius * 0.12, 0);
    sGeo.scale(0.65, 1.85, 0.65);
    const spike = new THREE.Mesh(sGeo, crystalMaterial);
    spike.position.set(Math.cos(a) * island.radius * 0.22, 0.5, Math.sin(a) * island.radius * 0.22);
    spike.rotation.set((rand() - 0.5) * 0.7, a, (rand() - 0.5) * 0.7);
    crystalGroup.add(spike);
  }

  const crystalLight = new THREE.PointLight(0x38e8ff, 18, island.radius * 3.4, 1.8);
  crystalLight.position.y = -2.2;
  crystalGroup.add(crystalLight);
  tiltGroup.add(crystalGroup);

  // 4. Decorative pine/cypress trees & boulders around the rim
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f6338, roughness: 0.85, flatShading: true });
  const treeCount = Math.floor(island.radius * 0.9);
  for (let i = 0; i < treeCount; i++) {
    const a = rand() * Math.PI * 2;
    const dist = island.radius * (0.64 + rand() * 0.24);
    const tx = Math.cos(a) * dist;
    const tz = Math.sin(a) * dist;
    const scale = 0.65 + rand() * 0.6;
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * scale, 0.18 * scale, 0.9 * scale, 5), trunkMat);
    trunk.position.y = 0.45 * scale;
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.65 * scale, 1.8 * scale, 6), leafMat);
    crown.position.y = 1.45 * scale;
    tree.add(trunk, crown);
    tree.position.set(tx, 0.15, tz);
    tiltGroup.add(tree);
  }

  // 5. Faction Banner Standard
  const bannerGroup = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.1, 4.2, 6),
    new THREE.MeshStandardMaterial({ color: 0xd4d4d8, metalness: 0.6, roughness: 0.3 })
  );
  pole.position.y = 2.1;
  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(1.7, 0.85, 0.08),
    new THREE.MeshStandardMaterial({
      color: FACTION_COLORS[island.faction],
      emissive: FACTION_COLORS[island.faction],
      emissiveIntensity: 0.25,
      roughness: 0.6
    })
  );
  flag.position.set(0.85, 3.6, 0);
  bannerGroup.add(pole, flag);
  bannerGroup.position.set(island.radius * 0.52, 0.2, -island.radius * 0.42);
  tiltGroup.add(bannerGroup);

  // 6. Selection halo ring around plateau rim
  const ringGeo = new THREE.RingGeometry(island.radius * 1.08, island.radius * 1.18, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide
  });
  const selectionRing = new THREE.Mesh(ringGeo, ringMat);
  selectionRing.position.y = 0.35;
  tiltGroup.add(selectionRing);

  // 7. Cascading Waterfall pouring off rim into cloud abyss
  let waterfallPoints: THREE.Points | undefined;
  let waterfallMeta: IslandVisual['waterfallMeta'];
  if (island.hasWaterfall) {
    const wa = island.waterfallAngle;
    const ox = Math.cos(wa) * (island.radius * 0.93);
    const oz = Math.sin(wa) * (island.radius * 0.93);

    // Small turquoise spring pool at cliff rim
    const pool = new THREE.Mesh(
      new THREE.CylinderGeometry(1.8, 1.8, 0.22, 12),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.4,
        roughness: 0.15
      })
    );
    pool.position.set(ox * 0.85, 0.18, oz * 0.85);
    tiltGroup.add(pool);

    const pCount = 95;
    const positions = new Float32Array(pCount * 3);
    const velocities = new Float32Array(pCount);
    const phases = new Float32Array(pCount);
    for (let i = 0; i < pCount; i++) {
      phases[i] = Math.random();
      velocities[i] = 0.38 + Math.random() * 0.26;
      positions[i * 3] = ox;
      positions[i * 3 + 1] = 0;
      positions[i * 3 + 2] = oz;
    }

    const wfGeo = new THREE.BufferGeometry();
    wfGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const wfMat = new THREE.PointsMaterial({
      color: 0xa5f3fc,
      size: 1.05,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    });
    waterfallPoints = new THREE.Points(wfGeo, wfMat);
    tiltGroup.add(waterfallPoints);

    waterfallMeta = {
      origin: new THREE.Vector3(ox, 0.1, oz),
      outward: new THREE.Vector3(Math.cos(wa), 0, Math.sin(wa)),
      velocities,
      phases
    };
  }

  // 8. Structures container
  const structuresGroup = new THREE.Group();
  tiltGroup.add(structuresGroup);

  const structureMeshes = new Map<string, THREE.Group>();
  for (const s of island.structures) {
    const sm = createStructureMesh(s);
    structuresGroup.add(sm);
    structureMeshes.set(s.id, sm);
  }

  return {
    root,
    tiltGroup,
    plateauMesh,
    crystalGroup,
    crystalMaterial,
    crystalLight,
    structuresGroup,
    structureMeshes,
    selectionRing,
    waterfallPoints,
    waterfallMeta
  };
}

export function createStructureMesh(s: Structure): THREE.Group {
  const g = new THREE.Group();
  g.position.set(s.x, 0.2, s.z);
  g.rotation.y = s.rotation;

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xd6cfc2, roughness: 0.85, flatShading: true });
  const darkStone = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.9, flatShading: true });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    metalness: 0.55,
    roughness: 0.35
  });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.85 });
  const warmGlow = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.4
  });

  if (s.type === 'citadel') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 3.2), stoneMat);
    base.position.y = 1.1;
    base.castShadow = true;
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.3, 3.8, 8), stoneMat);
    tower.position.y = 3.5;
    tower.castShadow = true;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.35, 2.4, 8), goldMat);
    spire.position.y = 6.5;
    spire.castShadow = true;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), warmGlow);
    beacon.position.y = 7.75;
    // Corner turrets
    for (const [cx, cz] of [
      [-1.4, -1.4],
      [1.4, -1.4],
      [-1.4, 1.4],
      [1.4, 1.4]
    ]) {
      const tur = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 2.8, 6), stoneMat);
      tur.position.set(cx, 1.4, cz);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.9, 6), goldMat);
      cap.position.set(cx, 3.2, cz);
      g.add(tur, cap);
    }
    g.add(base, tower, spire, beacon);
  } else if (s.type === 'mine') {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.85, 0.5, 8), darkStone);
    pad.position.y = 0.25;
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.75, 0.65, 8),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.8
      })
    );
    shaft.position.y = 0.35;
    const derrick = new THREE.Mesh(new THREE.ConeGeometry(1.3, 3.8, 4), woodMat);
    derrick.position.y = 2.2;
    derrick.castShadow = true;
    const crystalTop = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.48, 0),
      new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x06b6d4,
        emissiveIntensity: 1.6
      })
    );
    crystalTop.position.y = 4.35;
    g.add(pad, shaft, derrick, crystalTop);
  } else if (s.type === 'skydock') {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.45, 4.2), woodMat);
    pier.position.set(0, 0.45, 0.7);
    pier.castShadow = true;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 4.6, 8), goldMat);
    mast.position.set(0, 2.3, -0.6);
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.38, 8, 8), warmGlow);
    lantern.position.set(0, 4.75, -0.6);
    const shed = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 1.6), stoneMat);
    shed.position.set(0, 0.85, -0.9);
    g.add(pier, mast, lantern, shed);
  } else if (s.type === 'granary') {
    const silo = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.45, 2.3, 10), stoneMat);
    silo.position.y = 1.15;
    silo.castShadow = true;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1.32, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x65a30d, roughness: 0.65 })
    );
    dome.position.y = 2.3;
    const field = new THREE.Mesh(
      new THREE.CylinderGeometry(2.1, 2.1, 0.16, 12),
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.9 })
    );
    field.position.y = 0.08;
    g.add(field, silo, dome);
  } else if (s.type === 'forge') {
    const hall = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.9, 2.4), darkStone);
    hall.position.y = 0.95;
    hall.castShadow = true;
    const chimney1 = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 3.6, 8), darkStone);
    chimney1.position.set(-0.85, 2.4, -0.6);
    const chimney2 = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 2.9, 8), darkStone);
    chimney2.position.set(0.8, 2.0, -0.6);
    const furnace = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.9, 0.35),
      new THREE.MeshStandardMaterial({
        color: 0xff7b00,
        emissive: 0xf97316,
        emissiveIntensity: 2.0
      })
    );
    furnace.position.set(0, 0.65, 1.15);
    g.add(hall, chimney1, chimney2, furnace);
  }

  return g;
}

export function createAirshipMesh(isRefugeeSkiff: boolean): THREE.Group {
  const g = new THREE.Group();
  const hullColor = isRefugeeSkiff ? 0x38bdf8 : 0xf5ecd8;
  const trimColor = isRefugeeSkiff ? 0xe0f2fe : 0xd97706;

  // Dirigible balloon envelope
  const envGeo = new THREE.SphereGeometry(isRefugeeSkiff ? 0.95 : 1.35, 14, 10);
  envGeo.scale(0.82, 0.78, 2.1);
  const env = new THREE.Mesh(
    envGeo,
    new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.55, metalness: 0.1 })
  );
  env.position.y = 1.15;
  g.add(env);

  // Brass gondola underneath
  const gondola = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 0.55, 1.75),
    new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.5, metalness: 0.45 })
  );
  gondola.position.y = -0.1;
  g.add(gondola);

  // Bow beacon light
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 6, 6),
    new THREE.MeshBasicMaterial({ color: isRefugeeSkiff ? 0x7dd3fc : 0xfde047 })
  );
  lamp.position.set(0, 0.05, 1.1);
  g.add(lamp);

  return g;
}
