import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Island, Structure } from './types';

interface DebrisPiece {
  body: RAPIER.RigidBody;
  mesh: THREE.Object3D;
  age: number;
  maxAge: number;
}

export class CollapseDebrisEngine {
  private rapierWorld: RAPIER.World | null = null;
  private initialized = false;
  private pieces: DebrisPiece[] = [];
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await RAPIER.init();
    this.rapierWorld = new RAPIER.World({ x: 0, y: -14.5, z: 0 });
    this.initialized = true;
  }

  get activeCount(): number {
    return this.pieces.length;
  }

  /**
   * Fractures a collapsing island into jagged rock slabs, crystal shards,
   * and tumbling building meshes simulated by Rapier WASM rigid bodies.
   */
  spawnIslandFracture(
    island: Island,
    worldPos: THREE.Vector3,
    islandEuler: THREE.Euler,
    buildStructureMesh: (s: Structure) => THREE.Group
  ): void {
    if (!this.rapierWorld) return;

    const quat = new THREE.Quaternion().setFromEuler(islandEuler);

    // 1. Procedural rock fault-line chunks (14 jagged slabs)
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x5d5751,
      roughness: 0.9,
      metalness: 0.08,
      flatShading: true
    });
    const grassCapMat = new THREE.MeshStandardMaterial({
      color: 0x4c7c44,
      roughness: 0.85,
      flatShading: true
    });
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x38e8ff,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.25,
      flatShading: true
    });

    const chunkCount = 14;
    for (let i = 0; i < chunkCount; i++) {
      const angle = (i / chunkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const radial = island.radius * (0.2 + Math.random() * 0.55);
      const localOffset = new THREE.Vector3(
        Math.cos(angle) * radial,
        -Math.random() * island.thickness * 0.35,
        Math.sin(angle) * radial
      ).applyQuaternion(quat);

      const px = worldPos.x + localOffset.x;
      const py = worldPos.y + localOffset.y;
      const pz = worldPos.z + localOffset.z;

      const size = Math.max(1.4, island.radius * (0.16 + Math.random() * 0.14));
      const geo = new THREE.DodecahedronGeometry(size, 0);
      // Stretch slightly along vertical cliff axis
      geo.scale(1.1 + Math.random() * 0.35, 0.75 + Math.random() * 0.6, 1.0 + Math.random() * 0.35);

      const chunkMesh = new THREE.Mesh(geo, i % 3 === 0 ? grassCapMat : rockMat);
      chunkMesh.castShadow = true;
      chunkMesh.receiveShadow = true;
      chunkMesh.position.set(px, py, pz);
      this.scene.add(chunkMesh);

      const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(px, py, pz)
        .setLinvel(
          Math.cos(angle) * (3.5 + Math.random() * 4.5),
          -1.5 - Math.random() * 4.0,
          Math.sin(angle) * (3.5 + Math.random() * 4.5)
        )
        .setAngvel({
          x: (Math.random() - 0.5) * 2.8,
          y: (Math.random() - 0.5) * 2.0,
          z: (Math.random() - 0.5) * 2.8
        });

      const body = this.rapierWorld.createRigidBody(bodyDesc);
      const colDesc = RAPIER.ColliderDesc.ball(size * 0.75)
        .setRestitution(0.25)
        .setFriction(0.7);
      this.rapierWorld.createCollider(colDesc, body);

      this.pieces.push({ body, mesh: chunkMesh, age: 0, maxAge: 14 });
    }

    // 2. Shattered glowing lift-crystal shards
    const shardCount = 6;
    for (let i = 0; i < shardCount; i++) {
      const angle = (i / shardCount) * Math.PI * 2;
      const localOffset = new THREE.Vector3(
        Math.cos(angle) * (island.radius * 0.25),
        -island.thickness * 0.55,
        Math.sin(angle) * (island.radius * 0.25)
      ).applyQuaternion(quat);

      const px = worldPos.x + localOffset.x;
      const py = worldPos.y + localOffset.y;
      const pz = worldPos.z + localOffset.z;

      const geo = new THREE.OctahedronGeometry(1.35 + Math.random() * 0.8, 0);
      geo.scale(0.6, 1.7, 0.6);
      const shardMesh = new THREE.Mesh(geo, crystalMat);
      shardMesh.position.set(px, py, pz);
      this.scene.add(shardMesh);

      const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(px, py, pz)
        .setLinvel(
          Math.cos(angle) * 6.5,
          -3.5 - Math.random() * 3.0,
          Math.sin(angle) * 6.5
        )
        .setAngvel({
          x: (Math.random() - 0.5) * 5.0,
          y: (Math.random() - 0.5) * 5.0,
          z: (Math.random() - 0.5) * 5.0
        });
      const body = this.rapierWorld.createRigidBody(bodyDesc);
      this.rapierWorld.createCollider(RAPIER.ColliderDesc.ball(0.9), body);
      this.pieces.push({ body, mesh: shardMesh, age: 0, maxAge: 13 });
    }

    // 3. Tumbling buildings sliding off the fractured plateau
    for (const s of island.structures) {
      const localOffset = new THREE.Vector3(s.x, 1.2, s.z).applyQuaternion(quat);
      const px = worldPos.x + localOffset.x;
      const py = worldPos.y + localOffset.y;
      const pz = worldPos.z + localOffset.z;

      const bMesh = buildStructureMesh(s);
      bMesh.position.set(px, py, pz);
      bMesh.quaternion.copy(quat);
      this.scene.add(bMesh);

      const outAngle = Math.atan2(s.z, s.x);
      const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(px, py, pz)
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
        .setLinvel(
          Math.cos(outAngle) * 4.2 + (Math.random() - 0.5) * 2.5,
          1.2,
          Math.sin(outAngle) * 4.2 + (Math.random() - 0.5) * 2.5
        )
        .setAngvel({
          x: (Math.random() - 0.5) * 3.2,
          y: (Math.random() - 0.5) * 2.5,
          z: (Math.random() - 0.5) * 3.2
        });
      const body = this.rapierWorld.createRigidBody(bodyDesc);
      this.rapierWorld.createCollider(
        RAPIER.ColliderDesc.cuboid(1.2, 1.2, 1.2).setRestitution(0.2),
        body
      );
      this.pieces.push({ body, mesh: bMesh, age: 0, maxAge: 14 });
    }
  }

  step(dt: number): void {
    if (!this.rapierWorld || this.pieces.length === 0) return;

    this.rapierWorld.timestep = Math.min(1 / 30, Math.max(1 / 120, dt));
    this.rapierWorld.step();

    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      p.age += dt;
      const t = p.body.translation();
      const r = p.body.rotation();

      if (
        Number.isFinite(t.x) &&
        Number.isFinite(t.y) &&
        Number.isFinite(t.z)
      ) {
        p.mesh.position.set(t.x, t.y, t.z);
        p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      }

      if (p.age > p.maxAge || t.y < -120) {
        this.scene.remove(p.mesh);
        this.rapierWorld.removeRigidBody(p.body);
        this.pieces.splice(i, 1);
      }
    }
  }

  clear(): void {
    if (!this.rapierWorld) return;
    for (const p of this.pieces) {
      this.scene.remove(p.mesh);
      this.rapierWorld.removeRigidBody(p.body);
    }
    this.pieces = [];
  }
}
