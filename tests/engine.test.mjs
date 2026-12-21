import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  EQ_BANDS, LISTENING_PROFILES, listeningScore, formatTextSummary,
  RULE_VERSION,
  classifyFault,
  diagnoseSession,
  diffDiagnosticReports,
  matchDeviceProfile,
  parseAutoEqTxt,
  validatePresetInput
} from '../src/engine.mjs';
import { createAppServer } from '../server.mjs';

test('matchDeviceProfile recognizes major Bluetooth audio brands and falls back cleanly', () => {
  assert.equal(matchDeviceProfile('WH-1000XM5').id, 'sony-wh-wf');
  assert.equal(matchDeviceProfile('Bose QuietComfort Ultra').id, 'bose-wireless');
  assert.equal(matchDeviceProfile('JBL Live Pro 2').id, 'jbl-jabra-pixel-buds');
  assert.equal(matchDeviceProfile('Pixel Buds Pro 2').id, 'jbl-jabra-pixel-buds');
  assert.equal(matchDeviceProfile('Galaxy Buds3 Pro').id, 'samsung-buds');
  assert.equal(matchDeviceProfile('Fairbuds Gen 2').id, 'fairbuds');
  assert.equal(matchDeviceProfile("Alex's AirPods Pro 3").id, 'airpods-pro');
  assert.equal(matchDeviceProfile('AirPods Max').id, 'airpods-max');
  assert.equal(matchDeviceProfile('AirPods').id, 'airpods-unspecified');
  assert.equal(matchDeviceProfile('Beats Studio Buds').id, 'beats-wireless');
  assert.equal(matchDeviceProfile('Sennheiser Momentum 4').id, 'sennheiser-wireless');
  assert.equal(matchDeviceProfile('Soundcore Liberty 4 NC').id, 'soundcore-wireless');
  assert.equal(matchDeviceProfile('Nothing Ear (2)').id, 'nothing-cmf');
  assert.equal(matchDeviceProfile('Audio-Technica ATH-M50xBT2').id, 'audio-technica');
  assert.equal(matchDeviceProfile('UE BOOM 3').id, 'bluetooth-speaker');
  assert.equal(matchDeviceProfile('UE BOOM 3').formFactor, 'speaker');
  for (const label of ['JBL Flip 6', 'Marshall Emberton II', 'Built-in Speakers']) {
    const report = diagnoseSession({ outputLabel: label, inputLabel: label, micActive: true, sampleRate: 48000, outputChannels: 2 });
    assert.equal(report.profile.formFactor, 'speaker');
    assert.ok(!report.scoreBreakdown.some(d => d.id === 'hfp-mic-trap'));
    assert.match(classifyFault(report, { speaker: 'left' }).title, /left channel/);
  }
  assert.equal(matchDeviceProfile('Sonos Move 2').id, 'bluetooth-speaker');
  assert.equal(matchDeviceProfile('Built-in Speakers').id, 'other-output');
  assert.equal(matchDeviceProfile('Some Random BT Headset').id, 'generic-wireless');
  assert.equal(matchDeviceProfile('').id, 'other-output');
});

test('diagnoseSession scores healthy stereo AirPods Pro with honest GATT scope', () => {
  const fixedNow = new Date('2026-12-20T12:00:00Z');
  const report = diagnoseSession({
    outputLabel: 'AirPods Pro',
    inputLabel: 'MacBook Pro Microphone',
    sampleRate: 48000,
    outputChannels: 2,
    baseLatencyMs: 5.3,
    outputLatencyMs: 42.1,
    micActive: true,
    inputGroupId: 'mac', outputGroupId: 'buds', micNoiseFloorDb: -60,
    inputSampleRate: 48000
  }, { now: fixedNow });

  assert.equal(report.ruleVersion, RULE_VERSION);
  assert.equal(report.timestamp, '2026-12-20T12:00:00.000Z');
  assert.equal(report.profile.id, 'airpods-pro');
  assert.equal(report.overall, 'ok');
  assert.equal(report.score, 100);
  assert.equal(report.coverage.measuredCount, 6);
  assert.equal(report.checks.find((c) => c.id === 'ble-battery').status, 'info');
});

test('diagnoseSession flags groupId HFP trap, high latency, whistle, and ignores invalid telemetry', () => {
  const report = diagnoseSession({
    outputLabel: 'WH-1000XM5 Stereo',
    inputLabel: 'WH-1000XM5 Hands-Free',
    outputGroupId: 'grp-123',
    inputGroupId: 'grp-123',
    sampleRate: 16000,
    outputChannels: 1,
    baseLatencyMs: 10,
    outputLatencyMs: 320,
    micActive: true,
    inputSampleRate: 16000,
    micNoiseFloorDb: -48,
    micClipCount: 0,
    micWhistleDb: 24,
    micWhistleHz: 3400,
    bleBatteryPct: 255 // out of domain -> ignored
  });

  assert.equal(report.overall, 'issue');
  assert.ok(report.score < 50);
  assert.equal(report.checks.find((c) => c.id === 'hfp-mic-trap').status, 'warn');
  assert.equal(report.checks.find((c) => c.id === 'sample-rate').status, 'issue');
  assert.equal(report.checks.find((c) => c.id === 'engine-latency').status, 'warn');
  assert.equal(report.checks.find((c) => c.id === 'mic-quality').status, 'warn');
  assert.equal(report.metrics.bleBatteryPct, null);
});

test('family notes and unrelated BLE data are informational', () => {
  const report = diagnoseSession({
    outputLabel: 'Sony WH-1000XM5',
    inputLabel: 'MacBook Pro Microphone',
    sampleRate: 48000,
    outputChannels: 2,
    bleBatteryPct: 82,
    bleManufacturer: 'Sony',
    bleModel: 'WH-1000XM5',
    bleFirmware: '2.3.1'
  });
  assert.equal(report.profile.id, 'sony-wh-wf');
  assert.equal(report.score, 100);
  assert.equal(report.metrics.bleFirmware, null);
  assert.equal(report.checks.find((c) => c.id === 'security-advisory').status, 'info');
});

test('diffDiagnosticReports catches sample rate, latency, battery, firmware, and score changes', () => {
  const prev = {
    deviceKey: 'sony-wh-wf:wh-1000xm5',
    score: 95,
    metrics: { sampleRate: 48000, outputLatencyMs: 60, bleBatteryPct: 80, bleFirmware: '2.1.0' }
  };
  const curr = {
    deviceKey: 'sony-wh-wf:wh-1000xm5',
    score: 60,
    metrics: { sampleRate: 16000, outputLatencyMs: 220, bleBatteryPct: 50, bleFirmware: '2.3.1' }
  };
  const changes = diffDiagnosticReports(prev, curr);
  assert.equal(changes.length, 5);
  assert.match(changes[0], /dropped: 48000 Hz → 16000 Hz/);
  assert.deepEqual(diffDiagnosticReports(prev, { ...curr, deviceKey: 'other:dev' }), []);
});

test('validatePresetInput strictly validates types, bounds, and normalizes -0', () => {
  const valid = validatePresetInput({
    name: 'My BT Curve',
    targetDevice: 'sony-wh-wf',
    preampDb: -0.01,
    gainsDb: [2, 1, 0, -1, 0, 1, 1, 0, -1, -2],
    balance: -0.001
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.value.gainsDb.length, EQ_BANDS.length);
  assert.ok(Object.is(valid.value.preampDb, 0));
  assert.ok(Object.is(valid.value.balance, 0));

  assert.equal(validatePresetInput(null).ok, false);
  assert.equal(validatePresetInput([]).ok, false);
  assert.equal(validatePresetInput({ name: 'Bad', preampDb: '0', gainsDb: new Array(10).fill(0) }).ok, false);
  assert.equal(validatePresetInput({ name: 'Bad', preampDb: 0, gainsDb: new Array(10).fill(0), balance: 'bad' }).ok, false);
  assert.equal(validatePresetInput({ name: 'Bad', preampDb: 0, gainsDb: new Array(10).fill(0), targetDevice: 123 }).ok, false);
  assert.equal(validatePresetInput({ name: '   ', preampDb: 0, gainsDb: new Array(10).fill(0) }).ok, false);
  assert.equal(validatePresetInput({ name: 'Bad', preampDb: 99, gainsDb: new Array(10).fill(0) }).ok, false);
  assert.equal(validatePresetInput({ name: 'Bad', preampDb: 0, gainsDb: [0, 1] }).ok, false);
  assert.equal(validatePresetInput({ name: 'Bad', preampDb: 0, gainsDb: [15, 0, 0, 0, 0, 0, 0, 0, 0, 0] }).ok, false);
});

test('parseAutoEqTxt maps filters to EQ bands and rejects invalid inputs', () => {
  const sample = [
    'Preamp: -4.2 dB',
    'Filter 1: ON LSC Fc 32 Hz Gain 3.0 dB Q 0.70',
    'Filter 2: ON PK Fc 1050 Hz Gain -2.5 dB Q 1.40',
    'Filter 3: ON HSC Fc 12000 Hz Gain -1.5 dB Q 0.70'
  ].join('\n');
  const parsed = parseAutoEqTxt(sample);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.preampDb, -4.2);
  assert.equal(parsed.value.filtersMapped, 3);
  assert.equal(parsed.value.gainsDb[0], 3.0);
  assert.equal(parsed.value.gainsDb[5], -2.5);
  assert.equal(parseAutoEqTxt('').ok, false);
  assert.equal(parseAutoEqTxt('random junk text').ok, false);
});

test('diagnoseSession flags DC offset, 50/60 Hz hum, and audio clock jitter', () => {
  const report = diagnoseSession({
    outputLabel: 'AirPods Pro',
    sampleRate: 48000,
    outputChannels: 2,
    micNoiseFloorDb: -48,
    micActive: true,
    micDcOffset: 0.08,
    micHumDb: -32,
    clockJitterMs: 42.5
  });
  assert.equal(report.checks.find((c) => c.id === 'mic-quality').status, 'warn');
  assert.match(report.checks.find((c) => c.id === 'mic-quality').summary, /DC offset/);
  assert.match(report.checks.find((c) => c.id === 'mic-quality').summary, /50\/60 Hz hum/);
  assert.equal(report.checks.find((c) => c.id === 'clock-jitter').status, 'warn');
});

test('HTTP API lifecycle, security guards, concurrency, and history persistence', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wireless-diag-test-'));
  const dataFile = path.join(tmpDir, 'presets.json');
  const historyFile = path.join(tmpDir, 'history.json');
  const server = createAppServer({ dataFile, historyFile });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Static index + security headers
    const indexRes = await fetch(`${baseUrl}/`);
    assert.equal(indexRes.status, 200);
    assert.ok(indexRes.headers.get('content-security-policy'));
    assert.equal(indexRes.headers.get('x-frame-options'), 'DENY');
    assert.match(await indexRes.text(), /SoundLint/);

    // Artwork serves as image/jpeg
    const artRes = await fetch(`${baseUrl}/assets/hero-wireless.jpg`);
    assert.equal(artRes.status, 200);
    assert.equal(artRes.headers.get('content-type'), 'image/jpeg');

    // Malformed URI, null byte, path traversal
    assert.equal((await fetch(`${baseUrl}/%E0%A4%A`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/index.html%00.js`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/assets`)).status, 403);

    // CSRF origin, Sec-Fetch-Site, Host rebinding & content-type guards
    const csrfRes = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ name: 'X', preampDb: 0, gainsDb: new Array(10).fill(0) })
    });
    assert.equal(csrfRes.status, 403);

    const fetchSiteRes = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
      body: JSON.stringify({ name: 'X', preampDb: 0, gainsDb: new Array(10).fill(0) })
    });
    assert.equal(fetchSiteRes.status, 403);

    const badHostStatus = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/health', headers: { Host: 'evil.example:4173' } }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(badHostStatus, 403);

    const hugeStatus = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: '/api/presets',
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': 17 * 1024 }
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        }
      );
      req.on('error', () => resolve(413));
      req.end('a'.repeat(17 * 1024));
    });
    assert.equal(hugeStatus, 413);

    const ctRes = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ name: 'X', preampDb: 0, gainsDb: new Array(10).fill(0) })
    });
    assert.equal(ctRes.status, 415);

    // Health & Profiles
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.service, 'soundlint');
    assert.equal(health.ruleVersion, RULE_VERSION);
    const profiles = await (await fetch(`${baseUrl}/api/profiles`)).json();
    assert.equal(profiles.profiles[0].id, 'sony-wh-wf');

    // Diagnose persists history + computes diff against same ruleVersion (skipping stale rule versions)
    const d1 = await (await fetch(`${baseUrl}/api/diagnose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outputLabel: 'AirPods Pro', sampleRate: 48000, outputChannels: 2 })
    })).json();
    assert.equal(d1.score, 100);
    const seeded = await JSON.parse(await fs.readFile(historyFile, 'utf8'));
    seeded.unshift({ ...seeded[0], id: 'diag-old', ruleVersion: '2025.01.0' });
    await fs.writeFile(historyFile, JSON.stringify(seeded, null, 2), 'utf8');
    const d2 = await (await fetch(`${baseUrl}/api/diagnose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outputLabel: 'AirPods Pro', sampleRate: 16000, outputChannels: 1 })
    })).json();
    assert.ok(d2.changesSinceLastRun.length >= 1);

    const hist = await (await fetch(`${baseUrl}/api/diagnostics/history`)).json();
    assert.equal(hist.history.length, 3);

    assert.equal((await fetch(`${baseUrl}/api/diagnostics/history`, { method: 'DELETE' })).status, 200);
    const histAfter = await (await fetch(`${baseUrl}/api/diagnostics/history`)).json();
    assert.equal(histAfter.history.length, 0);

    // 10 concurrent preset writes — zero lost updates or temp file collisions
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        fetch(`${baseUrl}/api/presets`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: `Concurrent ${i}`,
            targetDevice: 'all',
            preampDb: -1,
            gainsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            balance: 0
          })
        })
      )
    );
    assert.ok(responses.every((r) => r.status === 201));
    const listed = await (await fetch(`${baseUrl}/api/presets`)).json();
    const customCount = listed.presets.filter((p) => !p.builtin).length;
    assert.equal(customCount, 10);

    // Guard: cannot delete built-in preset
    assert.equal((await fetch(`${baseUrl}/api/presets/flat`, { method: 'DELETE' })).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/nope`)).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('a label or an idle mic alone cannot earn a score', () => {
  for (const input of [{}, { outputLabel: 'Built-in Speakers' }, { sampleRate: 48000, outputChannels: 2 }]) {
    const report = diagnoseSession(input);
    assert.equal(report.score, null);
    assert.notEqual(report.overall, 'ok');
  }
  assert.equal(diagnoseSession().coverage.measuredCount, 0);
  assert.equal(matchDeviceProfile('Built-in Speakers').id, 'other-output');
  assert.equal(matchDeviceProfile('Sony WF-1000XM5').formFactor, 'earbuds');
});

test('mic routing evidence distinguishes risk from unsupported guesses', () => {
  for (const pair of [
    { outputLabel: 'AirPods Pro', inputLabel: 'USB Mic', inputSampleRate: 16000, outputGroupId: 'a', inputGroupId: 'b' },
    { outputLabel: 'Built-in Speakers', inputLabel: 'Built-in Mic', outputGroupId: 'a', inputGroupId: 'a' },
    { outputLabel: 'AirPods Pro', inputLabel: 'Other Headset', outputGroupId: 'a', inputGroupId: 'b' }
  ]) {
    const report = diagnoseSession({ ...pair, micActive: true, sampleRate: 48000, outputChannels: 2 });
    assert.ok(!report.scoreBreakdown.some(d => d.id === 'hfp-mic-trap'));
  }
  const silent = diagnoseSession({ micActive: true, micNoiseFloorDb: -100 });
  assert.equal(silent.metrics.micNoiseFloorDb, null);
  assert.equal(silent.checks.find(c => c.id === 'mic-quality').status, 'warn');
  assert.equal(diagnoseSession({micNoiseFloorDb: -60}).checks.find(c => c.id === 'mic-quality').status, 'info');
});

test('unlinked Bluetooth data never changes a route score', () => {
  const report = diagnoseSession({ outputLabel: 'AirPods', sampleRate: 48000, outputChannels: 2, bleBatteryPct: 10, bleFirmware: 'another device' });
  assert.equal(report.score, 100);
  assert.equal(report.metrics.bleBatteryPct, null);
  assert.equal(report.metrics.bleFirmware, null);
});

test('signed AutoEq values preserve tenths and bad input cannot silently reset a curve', () => {
  const text = 'Preamp: +1.2 dB\nFilter 1: ON PK Fc 1000 Hz Gain +3.1 dB Q 1.41';
  const result = parseAutoEqTxt(text);
  assert.equal(result.value.preampDb, 1.2);
  assert.equal(result.value.gainsDb[5], 3.1);
  assert.equal(parseAutoEqTxt(text + '\nFilter 2: ON BAD Fc 123 Hz Gain 2 dB').ok, false);
  assert.equal(parseAutoEqTxt('Preamp: -3 dB\nFilter 2: ON PK bad').ok, false);
  assert.equal(parseAutoEqTxt('Preamp: +12 dB\nFilter 1: ON PK Fc 1000 Hz Gain 1 dB Q 1.0').ok, false);
  assert.equal(parseAutoEqTxt('Filter 1: ON PK Fc 1000 Hz Gain 8 dB Q 1.0\nFilter 2: ON PK Fc 1020 Hz Gain 6 dB Q 1.0').ok, false);
});

test('classifyFault separates ANC/mic/driver hardware faults from software routing honestly', () => {
  // Exact dual-bud ANC/Transparency static after failed factory reset
  const anc = classifyFault(null, {
    modeOff: 'clean',
    modeAnc: 'both',
    micSide: 'right',
    resetTried: 'yes'
  });
  assert.equal(anc.category, 'hardware-anc-mic');
  assert.equal(anc.confidence, 'high');
  assert.match(anc.summary, /both earbuds/i);

  // Driver fault persisting even with Noise Control Off
  const driver = classifyFault(null, {
    speaker: 'right',
    modeOff: 'right',
    resetTried: 'yes',
    failsSecondDevice: 'yes'
  });
  assert.equal(driver.category, 'hardware-driver');
  assert.equal(driver.confidence, 'high');

  // Single-earbud mic fault
  const mic = classifyFault(null, { micSide: 'right', resetTried: 'yes' });
  assert.equal(mic.category, 'hardware-single-mic');
  assert.equal(mic.confidence, 'high');
  assert.match(mic.nextSteps[0], /Always Left/);

  // Software / routing only
  const report = diagnoseSession({
    outputLabel: 'AirPods Pro',
    inputLabel: 'AirPods Pro',
    outputGroupId: 'g1',
    inputGroupId: 'g1',
    micActive: true,
    sampleRate: 48000,
    outputChannels: 2
  });
  const sw = classifyFault(report, {});
  assert.equal(sw.category, 'software-routing');
  assert.equal(sw.confidence, 'medium');

  // All tested paths clean
  const clean = classifyFault(null, {
    speaker: 'clean',
    modeOff: 'clean',
    modeAnc: 'clean',
    micSide: 'clean'
  });
  assert.equal(clean.category, 'no-fault-detected');
  assert.equal(clean.confidence, 'high');

  // No observations -> inconclusive
  const inc = classifyFault(null, {});
  assert.equal(inc.category, 'inconclusive');
  assert.equal(inc.confidence, 'low');
});

test('one clean observation cannot override an inconclusive mic or conflicting symptoms', () => {
  const silent = diagnoseSession({ outputLabel: 'AirPods', sampleRate: 48000, outputChannels: 2,
    micActive: true, micNoiseFloorDb: -100 });
  assert.equal(classifyFault(silent, { speaker: 'clean' }).category, 'inconclusive');
  const staticBothModes = classifyFault(null, { speaker: 'clean', modeOff: 'right', modeAnc: 'right' });
  assert.notEqual(staticBothModes.category, 'no-fault-detected');
  assert.doesNotMatch(classifyFault(null, { speaker: 'left' }).summary, /persists/i);
});

test('personal scores require complete, bounded answers and equally weighted groups', () => {
  assert.equal(Object.keys(LISTENING_PROFILES).length, 6);
  for (const [profile, groups] of Object.entries(LISTENING_PROFILES)) {
    const labels = Object.values(groups).flat().map(([label]) => label);
    assert.equal(new Set(labels).size, Object.keys(groups).length * 5);
    for (const value of [null, undefined, '4', 0, 6, 2.5, NaN, 1, 2, 3, 4, 5]) {
      const answers = Object.fromEntries(labels.map(label => [label, value]));
      assert.equal(listeningScore(profile, answers).score, [1,2,3,4,5].includes(value) ? (value-1)*25 : null);
    }
    const answers = Object.fromEntries(labels.map((label,i) => [label, [5,4,4,3,4][i] ?? 2]));
    assert.equal(listeningScore(profile, answers).score, labels.length === 5 ? 75 : 50);
    delete answers[labels.at(-1)];
    assert.equal(listeningScore(profile, answers).score, null);
  }
  assert.throws(() => listeningScore('invalid'), RangeError);
});

test('Mac default format overrides the graph without a duplicate call risk penalty', () => {
  const input = { outputLabel: 'AirPods (Bluetooth)', sampleRate: 48000, outputChannels: 2 };
  const graph = diagnoseSession(input);
  assert.equal(graph.metrics.formatSource, 'Browser');
  assert.equal(graph.profile.id, 'airpods-unspecified');
  const macOutput = { rate: 24000, channels: 1, family: 'airpods pro' };
  for (const micActive of [false, true]) {
    const report = diagnoseSession({ ...input, macOutput, micActive, inputLabel: input.outputLabel });
    assert.equal(report.profile.id, 'airpods-pro');
    assert.equal(report.metrics.browserRate, 48000);
    assert.equal(report.metrics.outputChannels, 1);
    assert.equal(report.score, 40);
  }
  assert.equal(diagnoseSession({ ...input, macOutput: { rate: 24000 } }).score, 100);
});

test('right playback noise during calls and loud bass do not imply a defective mic', () => {
  const verdict = classifyFault(null, { callSide: 'right', separateMic: 'clean', bass: 'loud' });
  assert.equal(verdict.category, 'listening-symptom');
  assert.equal(verdict.confidence, 'medium');
  assert.match(verdict.evidence.join(' '), /right.*high volume/);
  assert.match(verdict.summary, /separate microphone/);
});

test('hosted reviews reject other origins, validate input and share only public fields', async t => {
  const { default: handler } = await import('../api/reviews.js');
  const env = { ...process.env, UPSTASH_REDIS_REST_URL: 'https://example.test', UPSTASH_REDIS_REST_TOKEN: 'fixture' };
  const original = process.env;
  delete env.KV_REST_API_URL;
  delete env.KV_REST_API_TOKEN;
  process.env = env;
  t.after(() => { process.env = original; });
  let saved;
  let count = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://example.test/multi-exec');
    const [command] = JSON.parse(options.body);
    if (command[0] === 'INCR') return Response.json([{result: ++count}, {result: 1}]);
    if (command[0] === 'LPUSH') {
      saved = command[2];
      return Response.json([{result: 1}, {result: 'OK'}]);
    }
    return Response.json([{result: [saved]}]);
  });
  const headers = { host: 'site.test', origin: 'https://site.test', 'content-type': 'application/json' };
  const body = { guest: 'Lee', device: 'Buds', rating: 4, body: 'Comfortable for calls', privateLabel: 'excluded' };
  const res = { setHeader() {}, status(n) { this.code = n; return this; }, end() {}, json(data) { this.data = data; } };
  await handler({ method: 'POST', headers: {...headers, origin: 'https://other.test'}, body }, res);
  assert.equal(res.code, 403);
  await handler({ method: 'POST', headers, body: { ...body, rating: -1 } }, res);
  assert.equal(res.code, 400);
  await handler({ method: 'POST', headers, body }, res);
  assert.equal(res.code, 201);
  const { id, receipt } = res.data;
  assert.ok(receipt);
  await handler({ method: 'GET', headers }, res);
  assert.equal(res.data[0].guest, 'Lee');
  assert.equal(res.data[0].privateLabel, undefined);
  assert.equal(res.data[0].receipt, undefined);
  await handler({ method: 'POST', headers, body: { id, action: 'remove', receipt: 'a'.repeat(36) } }, res);
  assert.equal(res.code, 403);
  await handler({ method: 'POST', headers, body: { id, action: 'report' } }, res);
  assert.equal(res.code, 204);
  await handler({ method: 'POST', headers, body: { id, action: 'remove', receipt } }, res);
  assert.equal(res.code, 204);
  env.KV_REST_API_URL = env.UPSTASH_REDIS_REST_URL;
  env.KV_REST_API_TOKEN = env.UPSTASH_REDIS_REST_TOKEN;
  delete env.UPSTASH_REDIS_REST_URL;
  delete env.UPSTASH_REDIS_REST_TOKEN;
  await handler({ method: 'GET', headers }, res);
  assert.equal(res.code, 200);
  assert.equal(res.data[0].device, 'Buds');
  count = 5;
  await handler({ method: 'POST', headers, body }, res);
  assert.equal(res.code, 429);
});

test('hosted reviews normalize trailing slashes, skip corrupt entries, and guard headers', async t => {
  const { default: handler } = await import('../api/reviews.js');
  const original = process.env;
  const env = { ...process.env, KV_REST_API_URL: ' https://kv.test/// ', KV_REST_API_TOKEN: 'fixture' };
  delete env.UPSTASH_REDIS_REST_URL;
  delete env.UPSTASH_REDIS_REST_TOKEN;
  process.env = env;
  t.after(() => { process.env = original; });
  let mode = 'normal';
  let seenLimit = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://kv.test/multi-exec');
    const [cmd] = JSON.parse(options.body);
    if (mode === 'bad-shape') return Response.json({ error: 'unexpected' });
    if (cmd[0] === 'INCR') return Response.json([{ result: ++seenLimit }, { result: 1 }]);
    if (cmd[0] === 'LPUSH') return Response.json([{ result: 1 }, { result: 'OK' }]);
    return Response.json([{
      result: [
        'not-json',
        42,
        '[]',
        JSON.stringify({}),
        JSON.stringify({ id: 'bad', guest: 'X', device: 'Y', rating: 9, body: 'Out of range rating', created: '2026-12-21T00:00:00Z' }),
        JSON.stringify({ id: '1', guest: 'Sam', device: 'WH-1000XM5', rating: 5, body: 'Great ANC and balance.', created: '2026-12-21T00:00:00Z' })
      ]
    }]);
  });
  const makeRes = () => {
    const hdrs = {};
    return { hdrs, setHeader(k, v) { hdrs[k] = v; }, status(n) { this.code = n; return this; }, end() { this.ended = true; }, json(data) { this.data = data; } };
  };
  let res = makeRes();
  await handler({ method: 'DELETE', headers: {} }, res);
  assert.equal(res.code, 405);
  res = makeRes();
  await handler({ method: 'POST', headers: { 'content-type': 'application/json' }, body: {} }, res);
  assert.equal(res.code, 403);
  res = makeRes();
  await handler({ method: 'POST', headers: { host: 'site.test', origin: 'https://site.test', 'content-type': 'application/jsonp' }, body: {} }, res);
  assert.equal(res.code, 415);
  res = makeRes();
  await handler({ method: 'GET', headers: {} }, res);
  assert.equal(res.code, 200);
  assert.equal(res.data.length, 1);
  assert.equal(res.data[0].device, 'WH-1000XM5');
  seenLimit = 5;
  res = makeRes();
  await handler({
    method: 'POST',
    headers: { host: 'site.test', origin: 'https://site.test', 'content-type': 'application/json; charset=utf-8', 'x-forwarded-for': '203.0.113.10, 10.0.0.1' },
    body: { guest: 'Sam', device: 'WH-1000XM5', rating: 5, body: 'Great ANC and balance.' }
  }, res);
  assert.equal(res.code, 429);
  assert.equal(res.hdrs['Retry-After'], '60');
  mode = 'bad-shape';
  res = makeRes();
  await handler({ method: 'GET', headers: {} }, res);
  assert.equal(res.code, 503);
});

test('public/engine.mjs and service worker shell stay in sync with compiled frontend', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const [srcEngine, pubEngine, swCode] = await Promise.all([
    fs.readFile(path.join(root, 'src/engine.mjs'), 'utf8'),
    fs.readFile(path.join(root, 'public/engine.mjs'), 'utf8'),
    fs.readFile(path.join(root, 'public/sw.js'), 'utf8')
  ]);
  assert.equal(pubEngine, srcEngine, 'public/engine.mjs drifted from src/engine.mjs');
  for (const asset of ['/app.js', '/state.js', '/audio.js', '/probes.js', '/render.js', '/mic-processor.js', '/listening.js', '/reviews.js', '/engine.mjs']) {
    assert.ok(swCode.includes(`'${asset}'`), `sw.js SHELL_ASSETS missing ${asset}`);
  }
});

test('worklet mic glitch telemetry is surfaced without changing score deductions', () => {
  const base = {
    outputLabel: 'AirPods Pro',
    outputGroupId: 'grp-airpods',
    inputLabel: 'MacBook Pro Microphone',
    inputGroupId: 'grp-mac',
    sampleRate: 48000,
    outputChannels: 2,
    baseLatencyMs: 5,
    outputLatencyMs: 12,
    micActive: true,
    micNoiseFloorDb: -58,
    micDcOffset: 0.001,
    micHumDb: -70,
    micClipCount: 0,
    micWhistleDb: 3,
    clockJitterMs: 3.1
  };
  const clean = diagnoseSession({ ...base, micCaptureMode: 'analyser' });
  const glitched = diagnoseSession({ ...base, micCaptureMode: 'worklet', micGlitchCount: 3 });
  assert.equal(glitched.score, clean.score);
  const micCheck = glitched.checks.find(c => c.id === 'mic-quality');
  assert.equal(micCheck.measured.captureMode, 'worklet');
  assert.equal(micCheck.measured.glitchCount, 3);
  assert.match(micCheck.summary, /3 impulse spikes detected.*ungraded/);
  const fractional = diagnoseSession({ ...base, micCaptureMode: 'worklet', micGlitchCount: 2.5 });
  assert.equal(fractional.checks.find(c => c.id === 'mic-quality').measured.glitchCount, null);
});

test('multi-brand device profiles match cleanly and speakers avoid false headset HFP penalty', () => {
  const cases = [
    ['Sony WH-1000XM5', 'sony-wh-wf'],
    ['Bose QuietComfort Ultra', 'bose-wireless'],
    ['Beats Studio Pro', 'beats-wireless'],
    ['Samsung Galaxy Buds3 Pro', 'samsung-buds'],
    ['Fairphone Fairbuds', 'fairbuds'],
    ['JBL Charge 5 Speaker', 'bluetooth-speaker']
  ];
  for (const [label, expectedId] of cases) {
    assert.equal(diagnoseSession({ outputLabel: label, sampleRate: 48000, outputChannels: 2 }).profile.id, expectedId);
  }
  const speakerReport = diagnoseSession({
    outputLabel: 'JBL Charge 5 Speaker',
    outputGroupId: 'grp-spk',
    inputLabel: 'JBL Charge 5 Speaker',
    inputGroupId: 'grp-spk',
    sampleRate: 48000,
    outputChannels: 2,
    micActive: true
  });
  const hfp = speakerReport.checks.find(c => c.id === 'hfp-mic-trap');
  assert.equal(hfp.status, 'ok');
  assert.equal(speakerReport.score, 100);
  for (const label of ['Marshall Major IV', 'JBL Tune 770NC', 'Jabra Evolve2 75', 'Soundcore Space Q45']) {
    assert.equal(matchDeviceProfile(label).formFactor, 'over-ear', `Expected over-ear for ${label}`);
  }
});

test('engine audit fixes: unscorable breakdown, HFP dedupe, AutoEq bounds, diffs, and classifyFault priority', () => {
  const unscorable = diagnoseSession({ sampleRate: 48000, outputChannels: 2 });
  assert.equal(unscorable.score, null);
  assert.equal(unscorable.scoreBreakdown.length, 0);

  const browserDrop = diagnoseSession({
    outputLabel: 'AirPods Pro',
    outputGroupId: 'grp-1',
    inputLabel: 'AirPods Pro',
    inputGroupId: 'grp-1',
    sampleRate: 16000,
    outputChannels: 1,
    micActive: true
  });
  assert.equal(browserDrop.score, 40, 'Browser-mode low rate (-35) and mono (-25) should not stack HFP (-20)');

  assert.equal(parseAutoEqTxt('Filter 1: ON PK Fc 0.5 Hz Gain 2 dB Q 1').ok, false);
  assert.equal(parseAutoEqTxt('Filter 1: ON PK Fc 1000 Hz Gain 2 dB Q 0').ok, false);
  assert.equal(parseAutoEqTxt('Filter 1: ON PK Fc 1000 Hz Gain 12.04 dB Q 1').ok, true);

  const prev = diagnoseSession({ outputLabel: 'AirPods Pro', sampleRate: 48000, outputChannels: 2, micActive: true, micNoiseFloorDb: -60, clockJitterMs: 2 });
  const curr = diagnoseSession({ outputLabel: 'AirPods Pro', sampleRate: 48000, outputChannels: 1, micActive: true, micNoiseFloorDb: -40, clockJitterMs: 30 });
  const diffs = diffDiagnosticReports(prev, curr).join(' ');
  assert.match(diffs, /2 ch → 1 ch/);
  assert.match(diffs, /Mic level/);
  assert.match(diffs, /Clock drift/);

  const ancWins = classifyFault(null, { callSide: 'right', modeAnc: 'right', modeOff: 'clean', resetTried: 'yes' });
  assert.equal(ancWins.category, 'hardware-anc-mic');
  assert.equal(ancWins.confidence, 'high');

  assert.equal(classifyFault(null, { resetTried: 'fixed' }).title, 'Issue Resolved by Factory Reset');
  assert.equal(classifyFault(null, { failsSecondDevice: 'no' }).confidence, 'low');
  const cleanAll = classifyFault(diagnoseSession({ outputLabel: 'AirPods Pro', sampleRate: 48000, outputChannels: 2 }), { callSide: 'clean', bass: 'clean' });
  assert.equal(cleanAll.category, 'no-fault-detected');
});

test('local server rejects cross-port localhost CSRF and flushes 413 JSON cleanly', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'soundlint-sec-'));
  const server = createAppServer({ dataFile: path.join(dir, 'presets.json'), historyFile: path.join(dir, 'history.json') });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  t.after(async () => {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    await fs.rm(dir, { recursive: true, force: true });
  });
  const csrf = await fetch(`${base}/api/diagnostics/history`, {
    method: 'DELETE',
    headers: { Origin: `http://127.0.0.1:${port === 3000 ? 3001 : 3000}` }
  });
  assert.equal(csrf.status, 403);
  const big = await fetch(`${base}/api/diagnose`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ pad: 'x'.repeat(20 * 1024) })
  });
  assert.equal(big.status, 413);
});

test('shareable summary omits both personalized labels and call risk never stacks on mono or low rate', () => {
  const input = { outputLabel: "Sam's AirPods Pro", inputLabel: "Pat's AirPods", micActive: true,
    outputGroupId: 'secret-group', inputGroupId: 'secret-group' };
  for (const [sampleRate, outputChannels, score] of [[48000,2,80], [48000,1,75], [24000,2,65], [24000,1,40]]) {
    const report = diagnoseSession({ ...input, sampleRate, outputChannels });
    assert.equal(report.score, score);
    const summary = formatTextSummary(report, classifyFault(report, { callSide: 'right' }));
    assert.match(summary, /AirPods Pro/);
    assert.doesNotMatch(summary, /Sam|Pat's|secret-group/);
  }
});
