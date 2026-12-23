import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type {
  ChainBridge,
  Island,
  Structure,
  StructureType,
  WeatherMode,
  WorldState
} from '../sim/types';
import { STRUCTURE_SPECS } from '../sim/types';
import { CollapseDebrisEngine } from '../sim/debris';
import {
  IslandVisual,
  createAirshipMesh,
  createIslandVisual,
  createStructureMesh
} from './meshes';

interface ChainVisual {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  lastKey: string;
}

export interface HoverPlacementInfo {
  islandId: string;
  localX: number;
  localZ: number;
}

export class SceneManager {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly controls: OrbitControls;
  public readonly debris: CollapseDebrisEngine;

  private container: HTMLElement;
  private islandVisuals = new Map<string, IslandVisual>();
  private collapsedScars = new Map<string, THREE.Group>();
  private chainVisuals = new Map<string, ChainVisual>();
  private airshipMeshes = new Map<string, THREE.Group>();

  // Sky & atmosphere
  private skyUniforms: {
    topColor: { value: THREE.Color };
    midColor: { value: THREE.Color };
    bottomColor: { value: THREE.Color };
  };
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private lightningLight: THREE.PointLight;
  private cloudLayers: THREE.Group[] = [];
  private windMotes: THREE.Points;
  private weatherTarget: WeatherMode = 'golden';
  private stormBlend = 0;
  private lightningFlash = 0;

  // Camera smooth focus
  private camLerp: {
    active: boolean;
    targetPos: THREE.Vector3;
    targetLook: THREE.Vector3;
    t: number;
  } = {
    active: false,
    targetPos: new THREE.Vector3(),
    targetLook: new THREE.Vector3(),
    t: 0
  };

  // Interaction & placement preview
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private ghostGroup: THREE.Group;
  private ghostActive = false;
  private activeBuildTool: StructureType | null = null;
  private onIslandClickCb?: (islandId: string) => void;
  private onPlaceClickCb?: (islandId: string, localX: number, localZ: number) => void;
  private onHoverPlacementCb?: (info: HoverPlacementInfo | null) => void;
  private onThunderCb?: () => void;

  // Frame timing stats
  private frameTimes: number[] = [];
  public avgFps = 60;
  private pointerDownPos = { x: 0, y: 0 };

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xe8a87c, 0.0042);

    const w = Math.max(320, container.clientWidth);
    const h = Math.max(240, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.5, 650);
    this.camera.position.set(52, 46, 74);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.maxDistance = 210;
    this.controls.minDistance = 16;
    this.controls.maxPolarAngle = Math.PI * 0.62;
    this.controls.minPolarAngle = 0.18;
    this.controls.target.set(0, 4, 0);

    // Cancel camera auto-lerp if user manually drags
    this.controls.addEventListener('start', () => {
      this.camLerp.active = false;
    });

    // Sky Dome
    this.skyUniforms = {
      topColor: { value: new THREE.Color(0x1f2854) },
      midColor: { value: new THREE.Color(0xd97652) },
      bottomColor: { value: new THREE.Color(0xf6c28b) }
    };
    const skyGeo = new THREE.SphereGeometry(340, 28, 18);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = mix(bottomColor, midColor, smoothstep(-0.22, 0.16, h));
          col = mix(col, topColor, smoothstep(0.14, 0.78, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    // Lighting
    this.hemiLight = new THREE.HemisphereLight(0xffe0b5, 0x3b4d7a, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffcf87, 2.15);
    this.sunLight.position.set(85, 72, 48);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const sc = 95;
    this.sunLight.shadow.camera.left = -sc;
    this.sunLight.shadow.camera.right = sc;
    this.sunLight.shadow.camera.top = sc;
    this.sunLight.shadow.camera.bottom = -sc;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0x60a5fa, 0.65);
    this.rimLight.position.set(-70, -25, -60);
    this.scene.add(this.rimLight);

    this.lightningLight = new THREE.PointLight(0xdbeafe, 0, 320, 1.2);
    this.lightningLight.position.set(-30, 85, -40);
    this.scene.add(this.lightningLight);

    // Layered Cloud Abyss below islands
    this.buildCloudAbyss();

    // Subtle drifting high-altitude wind motes
    this.windMotes = this.buildWindMotes();
    this.scene.add(this.windMotes);

    // Placement ghost preview
    this.ghostGroup = new THREE.Group();
    const ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 2.1, 24),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85
      })
    );
    ghostRing.rotation.x = -Math.PI / 2;
    const ghostPillar = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.3, 2.8, 12),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.35,
        wireframe: true
      })
    );
    ghostPillar.position.y = 1.4;
    this.ghostGroup.add(ghostRing, ghostPillar);
    this.ghostGroup.visible = false;
    this.scene.add(this.ghostGroup);

    // Rapier WASM debris engine
    this.debris = new CollapseDebrisEngine(this.scene);

    // Event listeners
    window.addEventListener('resize', this.handleResize);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);
  }

  public async initPhysics(): Promise<void> {
    await this.debris.init();
  }

  public setCallbacks(cbs: {
    onIslandClick?: (islandId: string) => void;
    onPlaceClick?: (islandId: string, localX: number, localZ: number) => void;
    onHoverPlacement?: (info: HoverPlacementInfo | null) => void;
    onThunder?: () => void;
  }): void {
    this.onIslandClickCb = cbs.onIslandClick;
    this.onPlaceClickCb = cbs.onPlaceClick;
    this.onHoverPlacementCb = cbs.onHoverPlacement;
    this.onThunderCb = cbs.onThunder;
  }

  public setActiveBuildTool(tool: StructureType | null): void {
    this.activeBuildTool = tool;
    if (!tool) {
      this.ghostGroup.visible = false;
      this.ghostActive = false;
      this.onHoverPlacementCb?.(null);
    }
  }

  public setWeather(mode: WeatherMode): void {
    this.weatherTarget = mode;
  }

  private buildCloudAbyss(): void {
    // Soft glowing mist sea floor
    const seaGeo = new THREE.PlaneGeometry(540, 540);
    seaGeo.rotateX(-Math.PI / 2);
    const seaMat = new THREE.MeshBasicMaterial({
      color: 0xe6b595,
      transparent: true,
      opacity: 0.72
    });
    const sea = new THREE.Mesh(seaGeo, seaMat);
    sea.position.y = -58;
    sea.name = 'cloudSea';
    this.scene.add(sea);

    // Three drifting cloud bank layers using low-poly puffs
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);
    const layerSpecs = [
      { y: -32, count: 42, scaleMin: 9, scaleMax: 18, opacity: 0.42, spread: 145 },
      { y: -44, count: 56, scaleMin: 14, scaleMax: 26, opacity: 0.62, spread: 180 },
      { y: -54, count: 48, scaleMin: 18, scaleMax: 32, opacity: 0.78, spread: 210 }
    ];

    for (let li = 0; li < layerSpecs.length; li++) {
      const spec = layerSpecs[li];
      const group = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: 0xfff0df,
        roughness: 0.98,
        metalness: 0.0,
        transparent: true,
        opacity: spec.opacity,
        flatShading: true
      });
      for (let i = 0; i < spec.count; i++) {
        const mesh = new THREE.Mesh(puffGeo, mat);
        const sx = spec.scaleMin + Math.random() * (spec.scaleMax - spec.scaleMin);
        const sy = sx * (0.28 + Math.random() * 0.15);
        const sz = sx * (0.7 + Math.random() * 0.5);
        mesh.scale.set(sx, sy, sz);
        mesh.position.set(
          (Math.random() - 0.5) * spec.spread * 2,
          spec.y + (Math.random() - 0.5) * 4,
          (Math.random() - 0.5) * spec.spread * 2
        );
        mesh.rotation.y = Math.random() * Math.PI * 2;
        group.add(mesh);
      }
      group.userData = { speed: 1.4 + li * 0.65, mat };
      this.cloudLayers.push(group);
      this.scene.add(group);
    }
  }

  private buildWindMotes(): THREE.Points {
    const count = 240;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 200;
      arr[i * 3 + 1] = -20 + Math.random() * 65;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 200;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfff7ed,
      size: 0.55,
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    });
    return new THREE.Points(geo, mat);
  }

  /**
   * Rebuilds all island, scar, chain, and airship meshes from a fresh or loaded WorldState.
   */
  public syncFullWorld(world: WorldState): void {
    // Clear existing
    for (const v of this.islandVisuals.values()) this.scene.remove(v.root);
    this.islandVisuals.clear();

    for (const s of this.collapsedScars.values()) this.scene.remove(s);
    this.collapsedScars.clear();

    for (const c of this.chainVisuals.values()) this.scene.remove(c.mesh);
    this.chainVisuals.clear();

    for (const a of this.airshipMeshes.values()) this.scene.remove(a);
    this.airshipMeshes.clear();

    this.debris.clear();

    for (const isl of world.islands) {
      if (isl.status === 'floating') {
        const vis = createIslandVisual(isl);
        this.islandVisuals.set(isl.id, vis);
        this.scene.add(vis.root);
      } else {
        this.addCollapsedScar(isl);
      }
    }

    this.setWeather(world.weather);
  }

  private addCollapsedScar(isl: Island): void {
    if (this.collapsedScars.has(isl.id)) return;
    const g = new THREE.Group();
    g.position.set(isl.x, isl.y, isl.z);

    // Subtle ghostly broken ring where the island once floated
    const ringGeo = new THREE.RingGeometry(isl.radius * 0.72, isl.radius * 0.8, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf87171,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide
      })
    );
    g.add(ring);

    // Floating dust pebbles left in the wake
    const pebbleGeo = new THREE.DodecahedronGeometry(0.45, 0);
    const pebbleMat = new THREE.MeshStandardMaterial({
      color: 0x78716c,
      roughness: 0.9,
      flatShading: true
    });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + isl.seed;
      const p = new THREE.Mesh(pebbleGeo, pebbleMat);
      p.position.set(
        Math.cos(a) * isl.radius * 0.55,
        (Math.sin(i * 2.1) * 1.8),
        Math.sin(a) * isl.radius * 0.55
      );
      g.add(p);
    }

    this.collapsedScars.set(isl.id, g);
    this.scene.add(g);
  }

  /**
   * Called when an island collapses live: removes its intact mesh, spawns
   * Rapier WASM fractured debris + tumbling buildings, and adds its permanent sky scar.
   */
  public triggerVisualCollapse(island: Island): void {
    const vis = this.islandVisuals.get(island.id);
    if (!vis) {
      this.addCollapsedScar(island);
      return;
    }

    const worldPos = new THREE.Vector3();
    vis.root.getWorldPosition(worldPos);
    const euler = vis.tiltGroup.rotation.clone();

    this.scene.remove(vis.root);
    this.islandVisuals.delete(island.id);

    this.debris.spawnIslandFracture(island, worldPos, euler, createStructureMesh);
    this.addCollapsedScar(island);
  }

  public addStructureVisual(islandId: string, structure: Structure): void {
    const vis = this.islandVisuals.get(islandId);
    if (!vis || vis.structureMeshes.has(structure.id)) return;
    const mesh = createStructureMesh(structure);
    vis.structuresGroup.add(mesh);
    vis.structureMeshes.set(structure.id, mesh);
  }

  public focusIsland(island: Island, distance = 36, elevation = 22, azimuth = 0.72): void {
    const tx = island.x;
    const ty = island.y + island.altitudeOffset * 0.5;
    const tz = island.z;
    this.camLerp.targetLook.set(tx, ty, tz);
    this.camLerp.targetPos.set(
      tx + Math.cos(azimuth) * distance,
      ty + elevation,
      tz + Math.sin(azimuth) * distance
    );
    this.camLerp.t = 0;
    this.camLerp.active = true;
  }

  public setCameraPose(pos: [number, number, number], look: [number, number, number]): void {
    this.camLerp.active = false;
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.controls.target.set(look[0], look[1], look[2]);
    this.controls.update();
  }

  private getIslandAnchorWorldPos(island: Island, angle: number): THREE.Vector3 {
    const vis = this.islandVisuals.get(island.id);
    const local = new THREE.Vector3(
      Math.cos(angle) * (island.radius * 0.96),
      -0.65,
      Math.sin(angle) * (island.radius * 0.96)
    );
    if (vis) {
      vis.tiltGroup.updateMatrixWorld(true);
      return local.applyMatrix4(vis.tiltGroup.matrixWorld);
    }
    return new THREE.Vector3(island.x + local.x, island.y + local.y, island.z + local.z);
  }

  private updateChains(world: WorldState, timeSec: number): void {
    const islandMap = new Map(world.islands.map((i) => [i.id, i]));

    for (const ch of world.chains) {
      let cv = this.chainVisuals.get(ch.id);
      if (ch.status === 'severed') {
        if (cv) {
          this.scene.remove(cv.mesh);
          this.chainVisuals.delete(ch.id);
        }
        continue;
      }

      const islA = islandMap.get(ch.islandA);
      const islB = islandMap.get(ch.islandB);
      if (!islA || !islB) continue;

      let curve: THREE.QuadraticBezierCurve3;
      let colorHex = 0x475569;
      let emissiveHex = 0x000000;
      let emissiveInt = 0;

      if (ch.status === 'intact' && islA.status === 'floating' && islB.status === 'floating') {
        const pA = this.getIslandAnchorWorldPos(islA, ch.anchorAngleA);
        const pB = this.getIslandAnchorWorldPos(islB, ch.anchorAngleB);
        const dist = pA.distanceTo(pB);
        // Tighter catenary sag when under high tension
        const sag = Math.max(1.2, dist * 0.17 * (1.15 - Math.min(0.9, ch.tension * 0.85)));
        const mid = pA.clone().add(pB).multiplyScalar(0.5);
        mid.y -= sag;
        curve = new THREE.QuadraticBezierCurve3(pA, mid, pB);

        if (ch.tension > 0.78) {
          colorHex = 0xff4500;
          emissiveHex = 0xef4444;
          emissiveInt = 0.7 + 0.5 * Math.sin(timeSec * 14);
        } else if (ch.tension > 0.52) {
          colorHex = 0xd97706;
          emissiveHex = 0xf59e0b;
          emissiveInt = 0.35;
        } else {
          colorHex = 0x52525b;
          emissiveHex = 0x000000;
          emissiveInt = 0;
        }
      } else {
        // Permanent dangling chain scar hanging off the surviving neighbor island!
        const useA = ch.status === 'dangling_a' || (ch.status === 'dangling_both' && islA.status === 'floating');
        const anchorIsl = useA ? islA : islB;
        const anchorAngle = useA ? ch.anchorAngleA : ch.anchorAngleB;
        if (anchorIsl.status !== 'floating') {
          if (cv) {
            this.scene.remove(cv.mesh);
            this.chainVisuals.delete(ch.id);
          }
          continue;
        }
        const pStart = this.getIslandAnchorWorldPos(anchorIsl, anchorAngle);
        const swayX = Math.sin(timeSec * 1.4 + anchorAngle * 3) * (1.8 + this.stormBlend * 2.2);
        const swayZ = Math.cos(timeSec * 1.1 + anchorAngle * 2) * (1.5 + this.stormBlend * 1.8);
        const pMid = pStart.clone().add(new THREE.Vector3(swayX * 0.45, -7.5, swayZ * 0.45));
        const pEnd = pStart.clone().add(new THREE.Vector3(swayX, -15.5, swayZ));
        curve = new THREE.QuadraticBezierCurve3(pStart, pMid, pEnd);
        colorHex = 0x71717a;
        emissiveHex = 0x7c2d12;
        emissiveInt = 0.18;
      }

      const tubeGeo = new THREE.TubeGeometry(curve, 14, ch.status === 'intact' ? 0.34 : 0.28, 6, false);
      if (!cv) {
        const mat = new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: emissiveHex,
          emissiveIntensity: emissiveInt,
          metalness: 0.72,
          roughness: 0.38
        });
        const mesh = new THREE.Mesh(tubeGeo, mat);
        mesh.castShadow = false;
        this.scene.add(mesh);
        cv = { mesh, material: mat, lastKey: '' };
        this.chainVisuals.set(ch.id, cv);
      } else {
        cv.mesh.geometry.dispose();
        cv.mesh.geometry = tubeGeo;
        cv.material.color.setHex(colorHex);
        cv.material.emissive.setHex(emissiveHex);
        cv.material.emissiveIntensity = emissiveInt;
      }
    }
  }

  private updateAirships(world: WorldState, timeSec: number): void {
    const activeIds = new Set(world.airships.map((s) => s.id));
    for (const [id, mesh] of this.airshipMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(mesh);
        this.airshipMeshes.delete(id);
      }
    }

    for (const ship of world.airships) {
      let mesh = this.airshipMeshes.get(ship.id);
      if (!mesh) {
        mesh = createAirshipMesh(ship.isRefugeeSkiff);
        this.scene.add(mesh);
        this.airshipMeshes.set(ship.id, mesh);
      }
      mesh.position.set(
        ship.x,
        ship.y + Math.sin(timeSec * 2.2 + ship.progress * 10) * 0.45,
        ship.z
      );
      mesh.rotation.y = ship.heading;
    }
  }

  private updateAtmosphere(dt: number, timeSec: number): void {
    const target = this.weatherTarget === 'storm' ? 1 : 0;
    this.stormBlend += (target - this.stormBlend) * Math.min(1, dt * 1.4);

    // Sky colors lerp between Golden Hour and Aether Storm
    const gTop = new THREE.Color(0x1f2854);
    const gMid = new THREE.Color(0xd97652);
    const gBot = new THREE.Color(0xf6c28b);

    const sTop = new THREE.Color(0x0b1120);
    const sMid = new THREE.Color(0x1e293b);
    const sBot = new THREE.Color(0x334155);

    this.skyUniforms.topColor.value.copy(gTop).lerp(sTop, this.stormBlend);
    this.skyUniforms.midColor.value.copy(gMid).lerp(sMid, this.stormBlend);
    this.skyUniforms.bottomColor.value.copy(gBot).lerp(sBot, this.stormBlend);

    // Fog & Lights
    const fogCol = new THREE.Color(0xe8a87c).lerp(new THREE.Color(0x1e293b), this.stormBlend);
    (this.scene.fog as THREE.FogExp2).color.copy(fogCol);
    (this.scene.fog as THREE.FogExp2).density = 0.0042 + this.stormBlend * 0.0022;

    this.sunLight.intensity = 2.15 - this.stormBlend * 1.3;
    this.sunLight.color.set(0xffcf87).lerp(new THREE.Color(0x93c5fd), this.stormBlend);
    this.hemiLight.intensity = 0.85 - this.stormBlend * 0.32;

    // Occasional storm lightning
    if (this.stormBlend > 0.65 && Math.random() < dt * 0.16) {
      this.lightningFlash = 1.0;
      this.lightningLight.position.set(
        (Math.random() - 0.5) * 140,
        75 + Math.random() * 25,
        (Math.random() - 0.5) * 140
      );
      this.onThunderCb?.();
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);
    this.lightningLight.intensity = this.lightningFlash * 35;

    // Cloud drift & tint
    const cloudCol = new THREE.Color(0xfff0df).lerp(new THREE.Color(0x475569), this.stormBlend);
    for (const layer of this.cloudLayers) {
      const speed = (layer.userData.speed as number) * (1 + this.stormBlend * 1.5);
      (layer.userData.mat as THREE.MeshStandardMaterial).color.copy(cloudCol);
      for (const child of layer.children) {
        child.position.x += speed * dt;
        if (child.position.x > 220) child.position.x = -220;
      }
    }

    const sea = this.scene.getObjectByName('cloudSea') as THREE.Mesh | undefined;
    if (sea) {
      (sea.material as THREE.MeshBasicMaterial).color
        .set(0xe6b595)
        .lerp(new THREE.Color(0x1e293b), this.stormBlend);
    }

    // Wind motes
    const wPos = this.windMotes.geometry.attributes.position as THREE.BufferAttribute;
    const windSpd = 6 + this.stormBlend * 18;
    for (let i = 0; i < wPos.count; i++) {
      let x = wPos.getX(i) + windSpd * dt;
      if (x > 100) x = -100;
      wPos.setX(i, x);
      wPos.setY(i, wPos.getY(i) + Math.sin(timeSec + i) * 0.015);
    }
    wPos.needsUpdate = true;
  }

  public renderFrame(world: WorldState, dt: number, timeSec: number): void {
    // Track FPS
    if (dt > 0.0001) {
      this.frameTimes.push(1 / dt);
      if (this.frameTimes.length > 40) this.frameTimes.shift();
      this.avgFps = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    }

    // Smooth camera focus transition
    if (this.camLerp.active) {
      this.camLerp.t = Math.min(1, this.camLerp.t + dt * 1.85);
      const ease = 1 - Math.pow(1 - this.camLerp.t, 3);
      this.camera.position.lerp(this.camLerp.targetPos, ease * 0.14);
      this.controls.target.lerp(this.camLerp.targetLook, ease * 0.16);
      if (this.camLerp.t >= 0.99) {
        this.camLerp.active = false;
      }
    }
    this.controls.update();

    // Update islands (smooth tilt interpolation, bobbing, crystal glow, waterfalls, selection ring)
    for (const isl of world.islands) {
      if (isl.status !== 'floating') {
        if (this.islandVisuals.has(isl.id)) {
          this.triggerVisualCollapse(isl);
        }
        continue;
      }

      const vis = this.islandVisuals.get(isl.id);
      if (!vis) continue;

      // Sync any structures added by rival barons
      for (const s of isl.structures) {
        if (!vis.structureMeshes.has(s.id)) {
          this.addStructureVisual(isl.id, s);
        }
      }

      // Gentle buoyant bobbing + altitude sag
      const bob = Math.sin(timeSec * 0.85 + isl.bobPhase) * 0.42;
      const targetY = isl.y + isl.altitudeOffset + bob;
      vis.root.position.y += (targetY - vis.root.position.y) * Math.min(1, dt * 4.5);

      // Smoothly approach true physics tilt angles (radians)
      const targetRx = THREE.MathUtils.degToRad(isl.tiltXDeg);
      const targetRz = THREE.MathUtils.degToRad(isl.tiltZDeg);
      vis.tiltGroup.rotation.x += (targetRx - vis.tiltGroup.rotation.x) * Math.min(1, dt * 5.2);
      vis.tiltGroup.rotation.z += (targetRz - vis.tiltGroup.rotation.z) * Math.min(1, dt * 5.2);

      // Crystal visual scale & glow reflects crystalRemaining / crystalMax
      const cRatio = Math.max(0.08, isl.crystalRemaining / Math.max(1, isl.crystalMax));
      const pulse = 1 + 0.08 * Math.sin(timeSec * 3.1 + isl.seed);
      vis.crystalGroup.scale.setScalar(0.35 + cRatio * 0.72);
      vis.crystalMaterial.emissiveIntensity = (0.25 + cRatio * 1.75) * pulse;
      vis.crystalLight.intensity = (2 + cRatio * 20) * pulse;

      // Selection ring
      const ringMat = vis.selectionRing.material as THREE.MeshBasicMaterial;
      const isSelected = world.selectedIslandId === isl.id;
      const isDanger = isl.tiltMagDeg > 24 || isl.netLift < 30;
      ringMat.color.setHex(isDanger ? 0xef4444 : 0xfbbf24);
      ringMat.opacity = isSelected ? 0.82 : isDanger ? 0.42 + 0.28 * Math.sin(timeSec * 8) : 0.0;

      // Animate cascading waterfall particles
      if (vis.waterfallPoints && vis.waterfallMeta) {
        const posAttr = vis.waterfallPoints.geometry.attributes.position as THREE.BufferAttribute;
        const { origin, outward, velocities, phases } = vis.waterfallMeta;
        for (let i = 0; i < phases.length; i++) {
          phases[i] = (phases[i] + velocities[i] * dt) % 1.0;
          const p = phases[i];
          const spread = (Math.sin(i * 12.7) * 0.55) * (0.3 + p * 1.8);
          const x = origin.x + outward.x * (p * 4.5) + (-outward.z * spread);
          const y = origin.y - p * p * 34.0;
          const z = origin.z + outward.z * (p * 4.5) + (outward.x * spread);
          posAttr.setXYZ(i, x, y, z);
        }
        posAttr.needsUpdate = true;
      }
    }

    // Rotate collapsed memorial dust rings gently
    for (const scar of this.collapsedScars.values()) {
      scar.rotation.y += dt * 0.12;
    }

    this.updateChains(world, timeSec);
    this.updateAirships(world, timeSec);
    this.updateAtmosphere(dt, timeSec);
    this.debris.step(dt);

    this.renderer.render(this.scene, this.camera);
  }

  private getRaycastHit(clientX: number, clientY: number): {
    islandId: string;
    localPoint: THREE.Vector3;
    isPlateau: boolean;
  } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const targets: THREE.Object3D[] = [];
    for (const vis of this.islandVisuals.values()) {
      targets.push(vis.plateauMesh);
    }

    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;

    const hit = hits[0];
    const islandId = hit.object.userData.islandId as string | undefined;
    if (!islandId) return null;
    const vis = this.islandVisuals.get(islandId);
    if (!vis) return null;

    const localPoint = vis.tiltGroup.worldToLocal(hit.point.clone());
    return {
      islandId,
      localPoint,
      isPlateau: Boolean(hit.object.userData.isPlateau)
    };
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.activeBuildTool) return;
    const hit = this.getRaycastHit(e.clientX, e.clientY);
    if (hit && hit.isPlateau) {
      const vis = this.islandVisuals.get(hit.islandId)!;
      const worldPt = vis.tiltGroup.localToWorld(new THREE.Vector3(hit.localPoint.x, 0.35, hit.localPoint.z));
      this.ghostGroup.position.copy(worldPt);
      this.ghostGroup.quaternion.copy(vis.tiltGroup.quaternion);
      const spec = STRUCTURE_SPECS[this.activeBuildTool];
      const mat = (this.ghostGroup.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.color.set(spec.color);
      this.ghostGroup.visible = true;
      this.ghostActive = true;
      this.onHoverPlacementCb?.({
        islandId: hit.islandId,
        localX: hit.localPoint.x,
        localZ: hit.localPoint.z
      });
    } else if (this.ghostActive) {
      this.ghostGroup.visible = false;
      this.ghostActive = false;
      this.onHoverPlacementCb?.(null);
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (moved > 8) return; // Was an orbit drag, not a tap/click

    const hit = this.getRaycastHit(e.clientX, e.clientY);
    if (!hit) return;

    if (this.activeBuildTool && hit.isPlateau) {
      this.onPlaceClickCb?.(hit.islandId, hit.localPoint.x, hit.localPoint.z);
    } else {
      this.onIslandClickCb?.(hit.islandId);
    }
  };

  private handleResize = (): void => {
    const w = Math.max(320, this.container.clientWidth);
    const h = Math.max(240, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
