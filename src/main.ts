import './styles.css';
import type { StructureType, WeatherMode, WorldState } from './sim/types';
import {
  createInitialWorld,
  findNaNInWorld,
  mineCrystalOnIsland,
  placeStructureOnIsland,
  SimulationEvents,
  stepWorldSimulation
} from './sim/world';
import {
  clearIndexedDB,
  loadWorldFromIndexedDB,
  parseWorldJSON,
  saveWorldToIndexedDB,
  serializeWorldJSON
} from './storage/persistence';
import { SoundEngine } from './audio/SoundEngine';
import { SceneManager } from './render/SceneManager';
import { HudController } from './ui/Hud';

async function bootstrap(): Promise<void> {
  const canvasRoot = document.getElementById('canvas-root')!;
  const hudRoot = document.getElementById('hud-root')!;
  const fileInput = document.getElementById('import-file-input') as HTMLInputElement;

  const sound = new SoundEngine();
  const sceneMgr = new SceneManager(canvasRoot);
  await sceneMgr.initPhysics();

  // Load persisted world from IndexedDB or create fresh archipelago
  let world: WorldState = (await loadWorldFromIndexedDB()) ?? createInitialWorld();
  sceneMgr.syncFullWorld(world);

  let activeBuildTool: StructureType | null = null;
  let dirtySave = false;
  let lastHudRenderMs = 0;
  let lastCreakMs = 0;

  const persistNow = async (): Promise<void> => {
    try {
      await saveWorldToIndexedDB(world);
      dirtySave = false;
    } catch {
      // Ignore transient storage errors
    }
  };

  const simEvents: SimulationEvents = {
    onBuild: (island, structure) => {
      sceneMgr.addStructureVisual(island.id, structure);
      sound.playBuild(structure.mass);
      dirtySave = true;
      hud.render(world);
    },
    onMine: (island, _amount, goldGained) => {
      sound.playMine();
      dirtySave = true;
      hud.showToast(`Mined ${island.name} core (+${goldGained}g · Lift ${island.netLift.toFixed(0)}t)`);
      hud.render(world);
    },
    onChainSnap: (_chain, a, b) => {
      sound.playChainSnap();
      dirtySave = true;
      hud.showToast(`IRON CHAIN SNAPPED between ${a.name} & ${b.name}!`);
      hud.render(world);
    },
    onIslandCollapse: (island) => {
      sceneMgr.triggerVisualCollapse(island);
      sound.playIslandCollapse(island.name);
      dirtySave = true;
      hud.showToast(`${island.name.toUpperCase()} COLLAPSED INTO THE ABYSS!`);
      hud.render(world);
      void persistNow();
    },
    onAirshipArrive: () => {
      if (Math.random() < 0.25) sound.playAirshipHorn();
    },
    onMutate: () => {
      dirtySave = true;
    }
  };

  const hud = new HudController(hudRoot, {
    onSelectIsland: (id) => {
      sound.unlock();
      world.selectedIslandId = id;
      const isl = world.islands.find((i) => i.id === id);
      if (isl) sceneMgr.focusIsland(isl, Math.max(30, isl.radius * 2.6), 20, 0.72);
      hud.render(world);
    },
    onSelectBuildTool: (tool) => {
      sound.unlock();
      activeBuildTool = tool;
      sceneMgr.setActiveBuildTool(tool);
      hud.setBuildTool(tool);
      hud.render(world);
    },
    onMineCrystal: (islandId) => {
      sound.unlock();
      mineCrystalOnIsland(world, islandId, 10, { events: simEvents });
      void persistNow();
    },
    onToggleWeather: () => {
      sound.unlock();
      world.weather = world.weather === 'golden' ? 'storm' : 'golden';
      sceneMgr.setWeather(world.weather);
      sound.setWeather(world.weather);
      dirtySave = true;
      hud.render(world);
    },
    onToggleMute: () => {
      sound.unlock();
      const next = !sound.isMuted();
      sound.setMuted(next);
      hud.setMuted(next);
      hud.render(world);
    },
    onSaveNow: () => {
      void persistNow().then(() => hud.showToast('World saved offline to IndexedDB.'));
    },
    onExportJSON: () => {
      const json = serializeWorldJSON(world);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shattered-sky-isles-day-${Math.floor(world.day)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      hud.showToast('Exported world chronicle JSON.');
    },
    onImportJSON: () => {
      fileInput.value = '';
      fileInput.click();
    },
    onResetWorld: () => {
      void clearIndexedDB().then(() => {
        world = createInitialWorld();
        activeBuildTool = null;
        sceneMgr.setActiveBuildTool(null);
        sceneMgr.syncFullWorld(world);
        hud.setBuildTool(null);
        hud.render(world);
        void persistNow();
        hud.showToast('Fresh Sky-Archipelago forged.');
      });
    }
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      world = parseWorldJSON(text);
      sceneMgr.syncFullWorld(world);
      await persistNow();
      hud.render(world);
      hud.showToast('Imported saved world state.');
    } catch {
      hud.showToast('Invalid JSON save file.');
    }
  });

  sceneMgr.setCallbacks({
    onIslandClick: (islandId) => {
      sound.unlock();
      world.selectedIslandId = islandId;
      const isl = world.islands.find((i) => i.id === islandId);
      if (isl) sceneMgr.focusIsland(isl, Math.max(30, isl.radius * 2.6), 20, 0.72);
      hud.render(world);
    },
    onPlaceClick: (islandId, localX, localZ) => {
      sound.unlock();
      if (!activeBuildTool) return;
      const res = placeStructureOnIsland(world, islandId, activeBuildTool, localX, localZ, {
        events: simEvents
      });
      if (!res.ok && res.error) {
        hud.showToast(res.error);
      } else {
        void persistNow();
      }
    },
    onHoverPlacement: (info) => {
      hud.setHoverInfo(info);
      hud.render(world);
    },
    onThunder: () => {
      sound.playThunder();
    }
  });

  hud.render(world);

  // Save initial world if fresh
  await persistNow();

  // Periodic autosave
  window.setInterval(() => {
    if (dirtySave) void persistNow();
  }, 4000);

  // Main animation loop
  let prevMs = performance.now();
  const loop = (nowMs: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevMs) / 1000));
    prevMs = nowMs;

    stepWorldSimulation(world, dt, simEvents);
    sceneMgr.renderFrame(world, dt, nowMs / 1000);

    // Periodic creaking chains sound when any chain is strained (> 55% tension)
    if (nowMs - lastCreakMs > 2400) {
      let maxT = 0;
      for (const c of world.chains) {
        if (c.status === 'intact' && c.tension > maxT) maxT = c.tension;
      }
      if (maxT > 0.55) {
        sound.playChainCreak(maxT);
        lastCreakMs = nowMs;
      }
    }

    // Refresh HUD ~3 times per second so gauges & day clock stay live without DOM thrash
    if (nowMs - lastHudRenderMs > 340) {
      lastHudRenderMs = nowMs;
      hud.render(world);
    }

    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  // Debug & Verification API for headless Playwright tests and video cinematography
  (window as unknown as Record<string, unknown>).__skyIslesDebug = {
    getState: () => structuredClone(world),
    getIsland: (id: string) => {
      const i = world.islands.find((x) => x.id === id);
      return i ? structuredClone(i) : null;
    },
    selectIsland: (id: string) => {
      world.selectedIslandId = id;
      const isl = world.islands.find((i) => i.id === id);
      if (isl) sceneMgr.focusIsland(isl, Math.max(30, isl.radius * 2.5), 18, 0.72);
      hud.render(world);
    },
    setCameraPose: (pos: [number, number, number], look: [number, number, number]) => {
      sceneMgr.setCameraPose(pos, look);
    },
    setWeather: (mode: WeatherMode) => {
      world.weather = mode;
      sceneMgr.setWeather(mode);
      sound.setWeather(mode);
      hud.render(world);
    },
    setSimSpeed: (spd: number) => {
      world.simSpeed = spd;
    },
    placeStructure: (islandId: string, type: StructureType, x: number, z: number, free = true) => {
      return placeStructureOnIsland(world, islandId, type, x, z, { free, events: simEvents });
    },
    mineCrystal: (islandId: string, amount = 10) => {
      return mineCrystalOnIsland(world, islandId, amount, { events: simEvents });
    },
    saveNow: async () => {
      await persistNow();
      return true;
    },
    exportJSON: () => serializeWorldJSON(world),
    resetWorld: async () => {
      await clearIndexedDB();
      world = createInitialWorld();
      sceneMgr.syncFullWorld(world);
      await persistNow();
      hud.render(world);
      return true;
    },
    checkForNaN: () => findNaNInWorld(world),
    getDebrisCount: () => sceneMgr.debris.activeCount,
    getFps: () => Number(sceneMgr.avgFps.toFixed(1)),
    getAudioEvents: () => [...sound.eventLog],
    playHorn: () => sound.playAirshipHorn()
  };
}

void bootstrap();
