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

async function run() {
  const port = 4391;
  const url = `http://127.0.0.1:${port}/shattered-sky-isles/`;
  const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--host', '127.0.0.1', '--strictPort'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const consoleErrors = [];
  const pageErrors = [];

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

    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      console.log('PAGE CONSOLE:', msg.type(), msg.text());
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      console.log('PAGE ERR:', err);
      pageErrors.push(String(err));
    });

    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__skyIslesDebug), undefined, { polling: 200, timeout: 20000 });
    await page.evaluate(() => window.__skyIslesDebug.resetWorld());
    await page.waitForTimeout(500);

    // Pause rival barons/clock drift during deterministic physics assertions
    await page.evaluate(() => window.__skyIslesDebug.setSimSpeed(0));

    // === TEST 1: Tilt Sensitivity ===
    const tiltSteps = [];
    const baseGale = await page.evaluate(() => window.__skyIslesDebug.getIsland('galewatch'));
    tiltSteps.push({
      step: 'Baseline (Galewatch)',
      totalMass: baseGale.totalMass,
      comX: Number(baseGale.comX.toFixed(3)),
      tiltZDeg: Number(baseGale.tiltZDeg.toFixed(3)),
      tiltMagDeg: Number(baseGale.tiltMagDeg.toFixed(3))
    });

    const placements = [
      { label: '+Granary (18t) at x=+8.2', type: 'granary', x: 8.2, z: 0 },
      { label: '+Forge (34t) at x=+8.5', type: 'forge', x: 8.5, z: 0.5 },
      { label: '+Citadel (42t) at x=+8.8', type: 'citadel', x: 8.8, z: -0.5 }
    ];

    for (const p of placements) {
      await page.evaluate(({ type, x, z }) => {
        window.__skyIslesDebug.placeStructure('galewatch', type, x, z, true);
      }, p);
      await page.waitForTimeout(150);
      const isl = await page.evaluate(() => window.__skyIslesDebug.getIsland('galewatch'));
      tiltSteps.push({
        step: p.label,
        totalMass: isl.totalMass,
        comX: Number(isl.comX.toFixed(3)),
        tiltZDeg: Number(isl.tiltZDeg.toFixed(3)),
        tiltMagDeg: Number(isl.tiltMagDeg.toFixed(3))
      });
    }

    const tiltMonotonic =
      tiltSteps[1].tiltMagDeg > tiltSteps[0].tiltMagDeg &&
      tiltSteps[2].tiltMagDeg > tiltSteps[1].tiltMagDeg &&
      tiltSteps[3].tiltMagDeg > tiltSteps[2].tiltMagDeg;

    if (!tiltMonotonic) {
      throw new Error('Tilt sensitivity test failed monotonic increase: ' + JSON.stringify(tiltSteps));
    }

    // === TEST 2: Collapse Trigger & Chain Snaps (Over-mining Highspire) ===
    const beforeCollapse = await page.evaluate(() => {
      const s = window.__skyIslesDebug.getState();
      const hs = s.islands.find((i) => i.id === 'highspire');
      const hsChains = s.chains.filter((c) => c.islandA === 'highspire' || c.islandB === 'highspire');
      return {
        netLift: hs.netLift,
        crystal: hs.crystalRemaining,
        intactChains: hsChains.filter((c) => c.status === 'intact').length
      };
    });

    // Mine Highspire's lift crystal core until collapse triggers
    let mineCalls = 0;
    let hsAfter = null;
    while (mineCalls < 12) {
      mineCalls += 1;
      await page.evaluate(() => window.__skyIslesDebug.mineCrystal('highspire', 10));
      hsAfter = await page.evaluate(() => window.__skyIslesDebug.getIsland('highspire'));
      if (hsAfter.status === 'collapsed') break;
    }

    await page.waitForTimeout(600);
    const collapseStats = await page.evaluate(() => {
      const s = window.__skyIslesDebug.getState();
      const hs = s.islands.find((i) => i.id === 'highspire');
      const hsChains = s.chains.filter((c) => c.islandA === 'highspire' || c.islandB === 'highspire');
      return {
        status: hs.status,
        reason: hs.collapseReason,
        netLift: Number(hs.netLift.toFixed(2)),
        crystalRemaining: hs.crystalRemaining,
        snappedDangling: hsChains.filter((c) => c.status === 'dangling_a' || c.status === 'dangling_b').length,
        totalSnappedChains: s.totalSnappedChains,
        totalCollapsed: s.totalCollapsed,
        totalRefugeesDisplaced: s.totalRefugeesDisplaced,
        debrisCount: window.__skyIslesDebug.getDebrisCount(),
        nanIssues: window.__skyIslesDebug.checkForNaN(),
        collapseChronicleEntry: s.chronicle.find((c) => c.kind === 'collapse')?.headline ?? null
      };
    });

    if (collapseStats.status !== 'collapsed') {
      throw new Error('Highspire did not collapse after over-mining!');
    }
    if (collapseStats.snappedDangling < 4) {
      throw new Error('Expected 4 dangling chain scars from Highspire collapse, got ' + collapseStats.snappedDangling);
    }
    if (collapseStats.debrisCount <= 0) {
      throw new Error('Expected Rapier WASM debris pieces > 0 after collapse');
    }
    if (collapseStats.nanIssues.length > 0) {
      throw new Error('NaN issues detected: ' + JSON.stringify(collapseStats.nanIssues));
    }

    // === TEST 3: IndexedDB Save / Reload Round-Trip + JSON Export ===
    await page.evaluate(() => window.__skyIslesDebug.saveNow());
    const preReload = await page.evaluate(() => {
      const s = window.__skyIslesDebug.getState();
      const exported = window.__skyIslesDebug.exportJSON();
      const parsed = JSON.parse(exported);
      return {
        floatingCount: s.islands.filter((i) => i.status === 'floating').length,
        collapsedIds: s.islands.filter((i) => i.status === 'collapsed').map((i) => i.id),
        danglingChains: s.chains.filter((c) => c.status.startsWith('dangling')).map((c) => `${c.id}:${c.status}`),
        galewatchTilt: Number(s.islands.find((i) => i.id === 'galewatch').tiltMagDeg.toFixed(3)),
        chronicleCount: s.chronicle.length,
        topHeadline: s.chronicle[0]?.headline ?? '',
        jsonValid: parsed.islands.length === s.islands.length && parsed.totalCollapsed === s.totalCollapsed
      };
    });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__skyIslesDebug), undefined, { polling: 200, timeout: 20000 });
    await page.waitForTimeout(500);

    const postReload = await page.evaluate(() => {
      const s = window.__skyIslesDebug.getState();
      return {
        floatingCount: s.islands.filter((i) => i.status === 'floating').length,
        collapsedIds: s.islands.filter((i) => i.status === 'collapsed').map((i) => i.id),
        danglingChains: s.chains.filter((c) => c.status.startsWith('dangling')).map((c) => `${c.id}:${c.status}`),
        galewatchTilt: Number(s.islands.find((i) => i.id === 'galewatch').tiltMagDeg.toFixed(3)),
        chronicleCount: s.chronicle.length,
        topHeadline: s.chronicle[0]?.headline ?? '',
        nanIssues: window.__skyIslesDebug.checkForNaN(),
        fps: window.__skyIslesDebug.getFps()
      };
    });

    const roundTripExact =
      preReload.floatingCount === postReload.floatingCount &&
      JSON.stringify(preReload.collapsedIds) === JSON.stringify(postReload.collapsedIds) &&
      JSON.stringify(preReload.danglingChains) === JSON.stringify(postReload.danglingChains) &&
      preReload.galewatchTilt === postReload.galewatchTilt &&
      preReload.chronicleCount === postReload.chronicleCount &&
      preReload.topHeadline === postReload.topHeadline &&
      preReload.jsonValid &&
      postReload.nanIssues.length === 0;

    if (!roundTripExact) {
      throw new Error('IndexedDB round-trip mismatch: ' + JSON.stringify({ preReload, postReload }));
    }

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error('Console/Page errors detected: ' + JSON.stringify({ consoleErrors, pageErrors }));
    }

    await browser.close();

    // Write VERIFICATION_REPORT.md
    const bt = '`';
    const reportLines = [
      '# The Shattered Sky-Isles — Physics & Persistence Verification Report',
      '',
      '**Date:** ' + new Date().toISOString() + '  ',
      '**Status:** PASS (All 4 verification suites passed with 0 NaN errors and 0 console errors)',
      '',
      '---',
      '',
      '## 1. Tilt Sensitivity Test (Asymmetric Weight on Galewatch)',
      '',
      'Placed progressively heavier structures on the positive-X rim of **Galewatch** and measured exact Center-of-Mass shift (' + bt + 'comX' + bt + ') and tilt angle (' + bt + 'tiltMagDeg' + bt + '):',
      '',
      '| Step | Total Mass (t) | CoM X | Roll Z (°) | Tilt Magnitude (°) |',
      '| --- | ---: | ---: | ---: | ---: |',
      ...tiltSteps.map((r) => '| ' + r.step + ' | ' + r.totalMass + ' | ' + r.comX + ' | ' + r.tiltZDeg + '° | **' + r.tiltMagDeg + '°** |'),
      '',
      '- **Result:** PASS — Asymmetric weight shifts center of mass and tilts the island strictly monotonically (' + tiltSteps.map((r) => r.tiltMagDeg + '°').join(' → ') + ').',
      '',
      '---',
      '',
      '## 2. Irreversible Collapse & Chain-Snap Test (Over-Mining Highspire)',
      '',
      'Over-mined **Highspire** lift-crystal core in 10-unit increments (' + mineCalls + ' mining operations):',
      '',
      '- **Pre-collapse state:** Net Lift = ' + bt + beforeCollapse.netLift.toFixed(1) + 't' + bt + ', Crystal Reserve = ' + bt + beforeCollapse.crystal + bt + ', Intact Connected Chains = ' + bt + beforeCollapse.intactChains + bt,
      '- **Collapse triggered:** ' + bt + 'status = ' + collapseStats.status + bt + ', ' + bt + 'reason = ' + collapseStats.reason + bt + ', final Net Lift = ' + bt + collapseStats.netLift + 't' + bt + ', remaining crystal = ' + bt + collapseStats.crystalRemaining + bt,
      '- **Permanent chain scars:** ' + bt + collapseStats.snappedDangling + bt + ' connected iron chains snapped into permanent dangling scars (' + bt + 'dangling_a' + bt + ' / ' + bt + 'dangling_b' + bt + ')',
      '- **Rapier WASM fracture debris:** ' + bt + collapseStats.debrisCount + bt + ' active rigid-body rock slabs, crystal shards, and tumbling buildings spawned',
      '- **Displaced refugees:** ' + bt + collapseStats.totalRefugeesDisplaced + bt + ' refugees evacuated to nearest surviving island',
      '- **Era Chronicle logged:** ' + bt + '"' + collapseStats.collapseChronicleEntry + '"' + bt,
      '- **NaN / Infinity check:** ' + bt + collapseStats.nanIssues.length + bt + ' issues (PASS)',
      '',
      '---',
      '',
      '## 3. Offline-First IndexedDB Save / Reload Round-Trip & JSON Export',
      '',
      'Saved collapsed world state to ' + bt + 'ShatteredSkyIslesDB' + bt + ', performed a full browser page reload (' + bt + 'page.reload()' + bt + '), and compared restored state:',
      '',
      '| Metric | Before Reload | After Reload | Match |',
      '| --- | --- | --- | --- |',
      '| Surviving Floating Isles | ' + preReload.floatingCount + ' | ' + postReload.floatingCount + ' | PASS |',
      '| Collapsed Island IDs | ' + bt + preReload.collapsedIds.join(', ') + bt + ' | ' + bt + postReload.collapsedIds.join(', ') + bt + ' | PASS |',
      '| Permanent Dangling Chains | ' + bt + preReload.danglingChains.join(', ') + bt + ' | ' + bt + postReload.danglingChains.join(', ') + bt + ' | PASS |',
      '| Galewatch Tilt Angle | ' + bt + preReload.galewatchTilt + '°' + bt + ' | ' + bt + postReload.galewatchTilt + '°' + bt + ' | PASS |',
      '| Era Chronicle Entries | ' + preReload.chronicleCount + ' | ' + postReload.chronicleCount + ' | PASS |',
      '| Top Chronicle Headline | ' + preReload.topHeadline + ' | ' + postReload.topHeadline + ' | PASS |',
      '| JSON Export Valid | ' + (preReload.jsonValid ? 'Yes' : 'No') + ' | — | PASS |',
      '',
      '---',
      '',
      '## 4. Runtime Health',
      '',
      '- **Console errors:** ' + bt + consoleErrors.length + bt,
      '- **Uncaught page errors:** ' + bt + pageErrors.length + bt,
      '- **NaN state anomalies post-reload:** ' + bt + postReload.nanIssues.length + bt,
      '- **Measured headless SwiftShader FPS:** ' + bt + postReload.fps + ' fps' + bt,
      ''
    ];

    fs.writeFileSync(path.join(process.cwd(), 'VERIFICATION_REPORT.md'), reportLines.join('\n'), 'utf8');
    console.log('VERIFICATION PASSED');
    console.log(JSON.stringify({ tiltSteps, collapseStats, preReload, postReload, consoleErrors: 0, pageErrors: 0 }, null, 2));
  } finally {
    server.kill('SIGTERM');
  }
}

run().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
