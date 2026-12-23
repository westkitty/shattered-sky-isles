import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function findChromiumExecutable() {
  const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cacheDir)) {
    const entries = fs.readdirSync(cacheDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const dir of entries) {
      for (const rel of ['chrome-linux/chrome', 'chrome-linux64/chrome']) {
        const full = path.join(cacheDir, dir, rel);
        if (fs.existsSync(full)) return full;
      }
    }
  }
  return undefined;
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Preview server did not start in time');
}

async function smoothOrbit(page, fromPos, toPos, fromLook, toLook, durationMs, steps = 40) {
  const dt = durationMs / steps;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const pos = [
      fromPos[0] + (toPos[0] - fromPos[0]) * ease,
      fromPos[1] + (toPos[1] - fromPos[1]) * ease,
      fromPos[2] + (toPos[2] - fromPos[2]) * ease
    ];
    const look = [
      fromLook[0] + (toLook[0] - fromLook[0]) * ease,
      fromLook[1] + (toLook[1] - fromLook[1]) * ease,
      fromLook[2] + (toLook[2] - fromLook[2]) * ease
    ];
    await page.evaluate(({ p, l }) => window.__skyIslesDebug.setCameraPose(p, l), { p: pos, l: look });
    await page.waitForTimeout(dt);
  }
}

async function run() {
  const artifactsDir = path.join(process.cwd(), 'artifacts');
  fs.mkdirSync(artifactsDir, { recursive: true });
  const rawVideoDir = path.join(artifactsDir, 'raw-video');
  fs.rmSync(rawVideoDir, { recursive: true, force: true });
  fs.mkdirSync(rawVideoDir, { recursive: true });

  const port = 4392;
  const url = `http://127.0.0.1:${port}/shattered-sky-isles/`;
  const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--host', '127.0.0.1', '--strictPort'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe']
  });

  try {
    await waitForServer(url);
    const executablePath = findChromiumExecutable();
    const browser = await chromium.launch({
      headless: true,
      executablePath,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--no-sandbox'
      ]
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: {
        dir: rawVideoDir,
        size: { width: 1280, height: 720 }
      }
    });

    const page = await context.newPage();
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__skyIslesDebug), undefined, { polling: 200, timeout: 20000 });
    await page.evaluate(() => {
      window.__skyIslesDebug.resetWorld();
      window.__skyIslesDebug.setWeather('golden');
      window.__skyIslesDebug.setSimSpeed(1.8);
      window.__skyIslesDebug.setCameraPose([66, 48, 86], [0, 4, 0]);
    });

    const recordStartOffsetSec = (Date.now() - t0) / 1000;

    // 0-10s: Sweeping Golden-Hour Archipelago establishing shot
    await page.evaluate(() => window.__skyIslesDebug.playHorn());
    await smoothOrbit(page, [66, 48, 86], [38, 30, 52], [0, 4, 0], [0, 4, 0], 6500, 45);
    await page.screenshot({ path: path.join(artifactsDir, '01-golden-hour-archipelago.png') });
    await smoothOrbit(page, [38, 30, 52], [28, 22, 34], [0, 4, 0], [0, 3, 0], 3500, 25);

    // 10-21s: Build heavy asymmetric structures on Highspire's eastern rim so it tilts dramatically
    await page.evaluate(() => {
      window.__skyIslesDebug.selectIsland('highspire');
      window.__skyIslesDebug.placeStructure('highspire', 'citadel', 10.2, 2.0, true);
    });
    await page.waitForTimeout(2200);
    await page.evaluate(() => {
      window.__skyIslesDebug.placeStructure('highspire', 'forge', 10.8, -2.5, true);
    });
    await page.waitForTimeout(2200);
    await page.evaluate(() => {
      window.__skyIslesDebug.placeStructure('highspire', 'citadel', 11.0, 0.5, true);
    });
    await smoothOrbit(page, [28, 22, 34], [34, 18, 24], [0, 3, 0], [2, 1, 0], 3500, 25);

    // Switch to dramatic Aether Storm lighting as tension climbs!
    await page.evaluate(() => window.__skyIslesDebug.setWeather('storm'));
    await page.waitForTimeout(2200);

    // 21-30s: Over-mine Highspire's lift-crystal core -> chains snap & island fractures into Rapier debris!
    await page.evaluate(() => window.__skyIslesDebug.mineCrystal('highspire', 12));
    await page.waitForTimeout(1600);
    await page.evaluate(() => window.__skyIslesDebug.mineCrystal('highspire', 12));
    await page.waitForTimeout(1600);
    await page.evaluate(() => window.__skyIslesDebug.mineCrystal('highspire', 15));
    await page.waitForTimeout(1400);

    // Trigger final over-mining step to guarantee full collapse & chain snaps
    await page.evaluate(() => {
      for (let i = 0; i < 6; i++) {
        const hs = window.__skyIslesDebug.getIsland('highspire');
        if (hs && hs.status === 'collapsed') break;
        window.__skyIslesDebug.mineCrystal('highspire', 12);
      }
    });

    // Capture the dramatic fracture & plunging Rapier debris mid-fall!
    await page.waitForTimeout(850);
    await page.screenshot({ path: path.join(artifactsDir, '02-island-fracture-collapse.png') });

    // Follow the plunging debris & snapping chains downward slightly, then pull back
    await smoothOrbit(page, [34, 18, 24], [40, 8, 36], [2, 1, 0], [0, -10, 0], 3500, 28);

    // 30-45s: Switch back to moody Golden Hour breaking through, orbit the scarred sky showing permanent dangling chains & Era Chronicle
    await page.evaluate(() => window.__skyIslesDebug.setWeather('golden'));
    await smoothOrbit(page, [40, 8, 36], [56, 30, 58], [0, -10, 0], [4, 2, 0], 7000, 48);
    await page.screenshot({ path: path.join(artifactsDir, '03-dangling-chain-scars-chronicle.png') });
    await smoothOrbit(page, [56, 30, 58], [44, 34, 68], [4, 2, 0], [0, 3, 0], 5500, 38);

    const audioEvents = await page.evaluate(() => window.__skyIslesDebug.getAudioEvents());
    const videoPath = await page.video().path();
    await context.close();
    await browser.close();

    // Save audio events and raw video path metadata
    fs.writeFileSync(
      path.join(artifactsDir, 'audio-events.json'),
      JSON.stringify({ recordStartOffsetSec, audioEvents, rawVideoPath: videoPath }, null, 2),
      'utf8'
    );
    console.log('RECORDING CAPTURED:', videoPath, 'audio events:', audioEvents.length);
  } finally {
    server.kill('SIGTERM');
  }
}

run().catch((err) => {
  console.error('RECORDING FAILED:', err);
  process.exit(1);
});
