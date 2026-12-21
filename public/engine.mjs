// SoundLint — single-authority deterministic engine: device profiles, preset validation,
// AutoEq import parsing, deep audio/BLE diagnostics with 0-100 scoring, and regression diffing.

export const RULE_VERSION = '2026.12.8';

export const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const DEVICE_PROFILES = [
  {
    id: 'sony-wh-wf',
    name: 'Sony Wireless (WH / WF)',
    match: /sony|wh-1000|wf-1000/i,
    family: 'bluetooth-generic',
    formFactor: 'over-ear',
    bluetoothBatteryNote:
      'Try "Scan Bluetooth LE" for GATT Battery (0x180F) & Device Info (0x180A). Some Sony models expose telemetry only in Sony Sound Connect.',
    knownIssues: [
      'Security: Update firmware to patch Google Fast Pair "WhisperPair" (CVE-2025-36911) hijacking/eavesdropping.',
      'Classic BT drops stereo playback to mono (HFP) when the headset mic is active; switch Input to a built-in/USB mic.',
      'Multipoint + LDAC priority can reduce stability in crowded 2.4 GHz environments.'
    ],
    defaultPresetId: 'balanced-reference'
  },
  {
    id: 'bose-wireless',
    name: 'Bose Wireless (QuietComfort / SoundLink)',
    match: /bose|quietcomfort|soundlink/i,
    family: 'bluetooth-generic',
    formFactor: 'over-ear',
    bluetoothBatteryNote:
      'Use "Scan Bluetooth LE" to read standard GATT Battery (0x180F) and firmware info (0x180A) if exposed.',
    knownIssues: [
      'Mic activation over Classic Bluetooth triggers HFP mono downgrade.',
      'Check firmware updates in the Bose app for multipoint and connection stability fixes.'
    ],
    defaultPresetId: 'flat'
  },
  {
    id: 'bluetooth-speaker',
    name: 'Bluetooth / Wireless Speaker',
    match: /(?<!built-in\s)(?:ue\s*boom|megaboom|jbl\s*(?:charge|flip|xtreme|go|clip|pulse|partybox)\b|charge\s*[456]|flip\s*[567]|xtreme\s*[234]|boombox|wonderboom|marshall\s*(emberton|stanmore|acton|kilburn)|sonos(?!\s*ace)|homepod|bluetooth.*speaker|bt.*speaker)/i,
    family: 'bluetooth-generic',
    formFactor: 'speaker',
    bluetoothBatteryNote:
      'Some Bluetooth speakers expose standard GATT Battery (0x180F) and firmware info (0x180A). Try "Scan Bluetooth LE".',
    knownIssues: [
      'Compare the same passage from a second seat to check for a room effect.',
      'Use the 20 Hz–18 kHz Sweep at moderate volume to spot cabinet rattle or blown passive radiators.'
    ],
    defaultPresetId: 'flat'
  },
  {
    id: 'jbl-jabra-pixel-buds',
    name: 'Fast Pair Audio (JBL / Jabra / Pixel Buds / OnePlus / Marshall)',
    match: /jbl|jabra|pixel buds|oneplus|xiaomi|marshall/i,
    family: 'bluetooth-generic',
    formFactor: 'earbuds',
    bluetoothBatteryNote:
      'Use "Scan Bluetooth LE" to attempt reading standard GATT Battery (0x180F) and Device Info (0x180A).',
    knownIssues: [
      'Security: Update firmware immediately to patch Google Fast Pair "WhisperPair" (CVE-2025-36911).',
      'Classic Bluetooth mic activation forces compressed mono (HFP) playback unless using LE Audio / TMAP.'
    ],
    defaultPresetId: 'balanced-reference'
  },
  {
    id: 'samsung-buds',
    name: 'Samsung Galaxy Buds',
    match: /galaxy buds|samsung.*buds/i,
    family: 'bluetooth-generic',
    formFactor: 'earbuds',
    bluetoothBatteryNote:
      'Galaxy Buds use proprietary telemetry for individual L/R/Case levels on non-Samsung hosts.',
    knownIssues: [
      'High-bitrate Samsung Seamless Codec is limited to Samsung devices; other hosts fall back to AAC/SBC.',
      'Mic activation over Classic Bluetooth drops playback to mono (HFP).'
    ],
    defaultPresetId: 'balanced-reference'
  },
  {
    id: 'fairbuds',
    name: 'Fairphone Fairbuds',
    match: /fairbuds|fairphone/i,
    family: 'bluetooth-generic',
    formFactor: 'earbuds',
    bluetoothBatteryNote:
      'Use "Scan Bluetooth LE" to attempt standard GATT Battery (0x180F) and Device Info (0x180A) reads.',
    knownIssues: [
      'Modular user-replaceable batteries in buds and case — replace cells directly if runtime drops.',
      'ANC is mild compared to sealed flagships; ensure a tight ear tip seal for best isolation.'
    ],
    defaultPresetId: 'balanced-reference'
  },
  {
    id: 'airpods-pro',
    name: 'Apple AirPods Pro',
    match: /airpods\s*pro/i,
    family: 'apple-airpods',
    formFactor: 'earbuds',
    bluetoothBatteryNote:
      'Chrome Web Bluetooth cannot read individual AirPods Pro battery (L/R/Case) or ANC mode because Apple uses proprietary OS-level protocols instead of GATT 0x180F.',
    knownIssues: [
      'Classic Bluetooth drops stereo music to compressed mono (HFP) when the AirPods mic is active.',
      'Silicone tips degrade over time and can lose acoustic seal while talking or moving.'
    ],
    defaultPresetId: 'balanced-reference'
  },
  {
    id: 'airpods-max',
    name: 'Apple AirPods Max',
    match: /airpods\s*max/i,
    family: 'apple-airpods',
    formFactor: 'over-ear',
    bluetoothBatteryNote:
      'Chrome Web Bluetooth cannot read AirPods Max battery or toggle ANC/Transparency due to proprietary Apple Bluetooth protocols.',
    knownIssues: [
      'Earcup condensation can accumulate during long sessions; inspect and wipe dry periodically.',
      'Wireless lossless is unsupported over Bluetooth; use USB-C/wired connection for lossless.',
      'Mic activation over Bluetooth triggers HFP mono downgrade.'
    ],
    defaultPresetId: 'balanced-reference'
  },
  {
    id: 'airpods-unspecified',
    name: 'Apple AirPods (model unknown)',
    match: /airpods/i,
    family: 'apple-airpods',
    formFactor: 'earbuds',
    bluetoothBatteryNote:
      'Chrome Web Bluetooth cannot read AirPods battery or mode settings due to proprietary Apple protocols.',
    knownIssues: [
      'The browser label alone cannot distinguish standard, Pro and Max models.',
      'Mic activation over Bluetooth triggers HFP mono downgrade.'
    ],
    defaultPresetId: 'vocal-clarity'
  },
  {
    id: 'beats-wireless',
    name: 'Beats Wireless',
    match: /beats|powerbeats|studio buds/i,
    family: 'apple-airpods',
    formFactor: 'earbuds',
    bluetoothBatteryNote:
      'Proprietary pairing blocks Chrome Web Bluetooth from reading battery or ANC mode on most Beats models.',
    knownIssues: [
      'Security: Install latest firmware to patch Bluetooth authentication flaws (e.g., CVE-2025-20701 on Beats Studio Buds).'
    ],
    defaultPresetId: 'balanced-reference'
  },
  {
    id: 'sennheiser-wireless',
    name: 'Sennheiser Wireless',
    match: /sennheiser|momentum|accentum|hd\s*450|cx\s*plus/i,
    family: 'bluetooth-generic',
    formFactor: 'over-ear',
    bluetoothBatteryNote:
      'Try "Scan Bluetooth LE" for GATT Battery (0x180F) & Device Info (0x180A). Some Sennheiser models expose telemetry only in Smart Control.',
    knownIssues: [
      'Classic Bluetooth mic activation triggers HFP mono downgrade; switch Input to your built-in/USB mic for calls.',
      'Check Sennheiser Smart Control for firmware updates covering aptX stability and multipoint.'
    ],
    defaultPresetId: 'flat'
  },
  {
    id: 'soundcore-wireless',
    name: 'Anker Soundcore',
    match: /soundcore|liberty\s*\d|space\s*(q|a|one)|motion\s*\+|flare/i,
    family: 'bluetooth-generic',
    formFactor: 'generic',
    bluetoothBatteryNote:
      'Try "Scan Bluetooth LE" for standard GATT Battery (0x180F) and firmware info (0x180A) if supported.',
    knownIssues: [
      'Some Soundcore earbuds emphasize bass/treble out of the box — try Balanced Reference or AutoEq import.',
      'Mic activation over Classic Bluetooth drops stereo music to mono (HFP).'
    ],
    defaultPresetId: 'balanced-reference'
  },
  {
    id: 'nothing-cmf',
    name: 'Nothing Ear / CMF Buds',
    match: /nothing\s*ear|cmf\s*buds|\bear\s*\([123a]\)/i,
    family: 'bluetooth-generic',
    formFactor: 'earbuds',
    bluetoothBatteryNote:
      'Use "Scan Bluetooth LE" to attempt reading standard GATT Battery (0x180F) and Device Info (0x180A).',
    knownIssues: [
      'Dual-connection/LDAC modes can affect stability in crowded 2.4 GHz environments.',
      'Classic Bluetooth mic activation triggers HFP mono downgrade.'
    ],
    defaultPresetId: 'balanced-reference'
  },
  {
    id: 'audio-technica',
    name: 'Audio-Technica Wireless',
    match: /audio-technica|ath-[ms]/i,
    family: 'bluetooth-generic',
    formFactor: 'over-ear',
    bluetoothBatteryNote:
      'Use "Scan Bluetooth LE" to check whether standard GATT Battery (0x180F) is exposed.',
    knownIssues: [
      'Keep Classic BT playback separate from headset mic input to preserve stereo quality.'
    ],
    defaultPresetId: 'flat'
  },
  {
    id: 'generic-wireless',
    name: 'Generic Bluetooth / Wireless Device',
    match: /bluetooth|wireless|\bbt\b|hands[- ]?free/i,
    family: 'bluetooth-generic',
    formFactor: 'generic',
    bluetoothBatteryNote:
      'Use "Scan Bluetooth LE" to read standard GATT Battery (0x180F) and Device Information (0x180A) if supported.',
    knownIssues: [
      'If audio turns muffled during calls or gaming, switch Input mic to your built-in/USB mic (or enable LE Audio / TMAP if both devices support it).',
      'Keep device firmware updated to patch Fast Pair and Bluetooth authentication vulnerabilities.'
    ],
    defaultPresetId: 'flat'
  },
  {
    id: 'other-output',
    name: 'Audio output',
    match: /.*/,
    family: 'unknown',
    formFactor: 'generic',
    bluetoothBatteryNote: 'The browser could not identify a Bluetooth device from this name.',
    knownIssues: ['No wireless profile identified. Verify the output in your system audio settings.'],
    defaultPresetId: 'flat'
  }
];

export const BUILTIN_PRESETS = [
  {
    id: 'flat',
    name: 'Flat (Bypass Reference)',
    builtin: true,
    targetDevice: 'all',
    preampDb: 0,
    gainsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    description: 'Zero EQ modification for honest A/B testing.'
  },
  {
    id: 'balanced-reference',
    name: 'Balanced Reference (Most BT Headphones)',
    builtin: true,
    targetDevice: 'all',
    preampDb: -2,
    gainsDb: [1.5, 1.0, 0.0, -0.5, 0.0, 0.5, 1.0, 0.5, -0.5, -1.0],
    description: 'Tightens sub-bass, cleans lower-mid warmth, and smooths sharp upper treble.'
  },
  {
    id: 'tight-bass',
    name: 'Tight Bass Boost (In-Ear / Seal Fix)',
    builtin: true,
    targetDevice: 'all',
    preampDb: -4.5,
    gainsDb: [4.5, 3.5, 2.0, 0.0, -0.5, 0.0, 0.5, 0.5, 0.0, -0.5],
    description: 'Restores low-end punch when earbuds or headphones have a slightly loose seal.'
  },
  {
    id: 'vocal-clarity',
    name: 'Vocal / Call Clarity',
    builtin: true,
    targetDevice: 'all',
    preampDb: -2.5,
    gainsDb: [-3.0, -2.0, -1.0, 0.0, 1.5, 2.5, 2.0, 1.0, 0.0, -1.0],
    description: 'Cuts rumble and boosts speech intelligibility for podcasts, meetings, and calls.'
  },
  {
    id: 'late-night',
    name: 'Late Night (Low Ear Fatigue)',
    builtin: true,
    targetDevice: 'all',
    preampDb: -2,
    gainsDb: [2.0, 1.5, 0.5, 0.0, -0.5, -1.0, -1.5, -2.5, -3.0, -3.5],
    description: 'Warmer low-volume curve that softens harsh treble and ear fatigue.'
  }
];

export const BROWSER_HARD_LIMITS = [
  'Active Bluetooth codec & bitrate (SBC / AAC / aptX / LDAC / LC3) are not exposed by Chrome.',
  'In-ear / Automatic Ear Detection sensors (whether earbuds are physically in your ear) are NOT exposed to any browser for proprietary and privacy reasons.',
  'Classic Bluetooth link RSSI, packet loss, and retransmissions are unavailable in Web Bluetooth.',
  'Apple AirPods L/R/Case battery, ear-tip fit, ANC/Transparency, and H1/H2 firmware are proprietary.',
  'Web Audio AnalyserNode measures the digital signal leaving Chrome, not acoustic driver output inside the ear canal.'
];

export function serializeProfile(profile) {
  return {
    id: profile.id,
    name: profile.name,
    family: profile.family,
    formFactor: profile.formFactor,
    bluetoothBatteryNote: profile.bluetoothBatteryNote,
    knownIssues: profile.knownIssues,
    defaultPresetId: profile.defaultPresetId
  };
}

export function matchDeviceProfile(label = '') {
  const safeLabel = typeof label === 'string' ? label.trim() : '';
  const matched =
    DEVICE_PROFILES.find((p) => p.match.test(safeLabel)) ||
    DEVICE_PROFILES[DEVICE_PROFILES.length - 1];
  const formFactor =
    matched.formFactor === 'speaker' || (matched.family === 'unknown' && /\bspeakers?\b/i.test(safeLabel))
      ? 'speaker'
      : /wf-|earbuds|buds|airpods(?!\s*max)|nothing\s*ear|liberty\s*\d/i.test(safeLabel)
        ? 'earbuds'
        : /wh-|airpods\s*max|quietcomfort.*headphones|headphones|beats.*(solo|studio)|momentum|accentum|ath-|major\s*(?:iii|iv|v|3|4|5)\b|(?:tune|live)\s*(?:5\d\d|6\d\d|7\d\d)(?:nc|bt)?\b|evolve\s*2?\b|space\s*(?:q\d+|one)\b/i.test(safeLabel)
          ? 'over-ear'
          : matched.formFactor || 'generic';
  return {
    ...serializeProfile(matched),
    formFactor,
    matchedLabel: safeLabel || 'Unknown output device'
  };
}

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function round(v, decimals = 1) {
  const factor = Math.pow(10, decimals);
  const r = Math.round(v * factor) / factor;
  return Object.is(r, -0) ? 0 : r;
}

function boundedNumber(v, min, max) {
  if (!isFiniteNumber(v)) return null;
  if (v < min || v > max) return null;
  return v;
}

export function validatePresetInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Preset body must be a JSON object.' };
  }

  if (typeof body.name !== 'string') {
    return { ok: false, error: 'Preset name must be a string.' };
  }
  const rawName = body.name.trim();
  if (rawName.length < 1 || rawName.length > 60) {
    return { ok: false, error: 'Preset name must be 1 to 60 characters.' };
  }

  if (!isFiniteNumber(body.preampDb) || body.preampDb < -12 || body.preampDb > 6) {
    return { ok: false, error: 'preampDb must be a finite number between -12 and 6.' };
  }

  if (!Array.isArray(body.gainsDb) || body.gainsDb.length !== EQ_BANDS.length) {
    return { ok: false, error: `gainsDb must be an array of ${EQ_BANDS.length} numbers.` };
  }

  const gainsDb = [];
  for (let i = 0; i < EQ_BANDS.length; i++) {
    const val = body.gainsDb[i];
    if (!isFiniteNumber(val) || val < -12 || val > 12) {
      return { ok: false, error: `Band ${EQ_BANDS[i]} Hz gain must be a finite number between -12 and 12 dB.` };
    }
    gainsDb.push(round(val, 1));
  }

  const rawBalance = body.balance === undefined ? 0 : body.balance;
  if (!isFiniteNumber(rawBalance) || rawBalance < -1 || rawBalance > 1) {
    return { ok: false, error: 'balance must be a finite number between -1 and 1.' };
  }

  let targetDevice = 'all';
  if (body.targetDevice !== undefined) {
    if (typeof body.targetDevice !== 'string') {
      return { ok: false, error: 'targetDevice must be a string.' };
    }
    const trimmed = body.targetDevice.trim();
    if (trimmed.length > 40) {
      return { ok: false, error: 'targetDevice must be at most 40 characters.' };
    }
    targetDevice = trimmed || 'all';
  }

  return {
    ok: true,
    value: {
      name: rawName,
      targetDevice,
      preampDb: round(body.preampDb, 1),
      gainsDb,
      balance: round(rawBalance, 2)
    }
  };
}

export function diagnoseSession(input = {}, { now = new Date() } = {}) {
  const safe = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const outputLabel = typeof safe.outputLabel === 'string' ? safe.outputLabel.trim().slice(0, 120) : '';
  const inputLabel = typeof safe.inputLabel === 'string' ? safe.inputLabel.trim().slice(0, 120) : '';
  const outputGroupId = typeof safe.outputGroupId === 'string' ? safe.outputGroupId.trim().slice(0, 120) : '';
  const inputGroupId = typeof safe.inputGroupId === 'string' ? safe.inputGroupId.trim().slice(0, 120) : '';

  const browserRate = boundedNumber(safe.sampleRate, 8000, 384000);
  const browserChannels = boundedNumber(safe.outputChannels, 1, 32);
  const osRate = boundedNumber(safe.macOutput?.rate, 8000, 384000);
  const osChannels = boundedNumber(safe.macOutput?.channels, 1, 32);
  const native = Boolean(browserRate && browserChannels && Number.isInteger(osRate) && Number.isInteger(osChannels));
  const sampleRate = native ? osRate : browserRate;
  const outputChannels = native ? osChannels : browserChannels;
  const source = native ? 'macOS default' : 'Browser';
  const baseLatencyMs = boundedNumber(safe.baseLatencyMs, 0, 5000);
  const outputLatencyMs = boundedNumber(safe.outputLatencyMs, 0, 5000);
  const inputSampleRate = boundedNumber(safe.inputSampleRate, 8000, 384000);
  const inputChannels = boundedNumber(safe.inputChannels, 1, 16);
  const micActive = safe.micActive === true;
  const level = boundedNumber(safe.micNoiseFloorDb, -120, 0);
  const micNoiseFloorDb = micActive && level !== null && level > -100 ? level : null;
  const micDcOffset = boundedNumber(safe.micDcOffset, 0, 1);
  const micHumDb = boundedNumber(safe.micHumDb, -120, 20);
  const rawClip = boundedNumber(safe.micClipCount, 0, 100000);
  const micClipCount = rawClip !== null && Number.isInteger(rawClip) ? rawClip : null;
  const micWhistleDb = boundedNumber(safe.micWhistleDb, 0, 100);
  const micWhistleHz = boundedNumber(safe.micWhistleHz, 20, 24000);
  const rawGlitch = boundedNumber(safe.micGlitchCount, 0, 100000);
  const micGlitchCount = rawGlitch !== null && Number.isInteger(rawGlitch) ? rawGlitch : null;
  const micCaptureMode = safe.micCaptureMode === 'worklet' ? 'worklet' : safe.micCaptureMode === 'analyser' ? 'analyser' : null;
  const clockJitterMs = boundedNumber(safe.clockJitterMs, 0, 2000);
  const profile = matchDeviceProfile(outputLabel);
  if (native && profile.id === 'airpods-unspecified' && ['airpods pro', 'airpods max'].includes(safe.macOutput.family)) {
    Object.assign(profile, matchDeviceProfile(safe.macOutput.family), { matchedLabel: outputLabel });
  }
  const checks = [];
  const scoreBreakdown = [];
  let score = 100;
  let measuredCount = 0;
  const totalMeasurable = 7;

  const deduct = (id, points, reason) => {
    if (points > 0) {
      score -= points;
      scoreBreakdown.push({ id, delta: -points, reason });
    }
  };

  // 1. Device recognition
  if (!outputLabel) {
    checks.push({
      id: 'device-detection',
      title: 'Output identification',
      status: 'warn',
      summary: 'Output name unavailable. Use “Allow mic and show names” to reveal device names.'
    });
  } else {
    measuredCount++;
    checks.push({
      id: 'device-detection',
      title: 'Output identification',
      status: 'ok',
      summary: `Matched "${outputLabel}" → ${profile.name}.`
    });
  }

  checks.push({
    id: 'format-source', title: 'Output evidence', status: 'info',
    summary: native
      ? `macOS default · ${osRate} Hz / ${osChannels} ch. Browser · ${browserRate} Hz / ${browserChannels} ch. Snapshot only.`
      : 'Browser settings only. Actual device format and microphone use in other apps are unknown.'
  });

  // 2. Sample rate check
  if (sampleRate === null) {
    checks.push({
      id: 'sample-rate',
      title: 'Playback sample rate',
      status: 'warn',
      summary: 'Select Run checks to measure the playback sample rate.'
    });
  } else {
    measuredCount++;
    if (sampleRate < 44100) {
      checks.push({
        id: 'sample-rate',
        title: 'Playback sample rate',
        status: 'issue',
        summary: `Low output sample rate (${sampleRate} Hz). Check the system audio format and call mode.`
      });
      deduct('sample-rate', 35, `Low sample rate (${sampleRate} Hz)`);
    } else {
      checks.push({
        id: 'sample-rate',
        title: 'Playback sample rate',
        status: 'ok',
        summary: `${source} sample rate (${sampleRate} Hz).`
      });
    }
  }

  // 3. Stereo channel count
  if (outputChannels !== null) {
    measuredCount++;
    if (outputChannels >= 2) {
      checks.push({
        id: 'stereo-channels',
        title: 'Output channels',
        status: 'ok',
        summary: `${source} output configured for ${outputChannels} channels. Use Left and Right tones to verify separation.`
      });
    } else {
      checks.push({
        id: 'stereo-channels',
        title: 'Output channels',
        status: 'issue',
        summary: `Mono output (${outputChannels} channel) detected — check OS routing or Bluetooth HFP mode.`
      });
      deduct('stereo-channels', 25, 'Mono output detected');
    }
  }

  // A matching input is evidence of a possible profile switch, never proof of the codec.
  const comparableGroups = Boolean(outputGroupId && inputGroupId);
  const sameDevice = comparableGroups
    ? outputGroupId === inputGroupId
    : Boolean(outputLabel && outputLabel.toLowerCase() === inputLabel.toLowerCase());
  const canCompare = micActive && Boolean(outputLabel && inputLabel) && (comparableGroups || sameDevice);
  const hfpRisk = canCompare && sameDevice && profile.family !== 'unknown' && profile.formFactor !== 'speaker';
  if (canCompare) measuredCount++;
  checks.push({
    id: 'hfp-mic-trap',
    title: 'Microphone routing during probe',
    status: hfpRisk ? 'warn' : canCompare ? 'ok' : 'info',
    summary: !micActive ? 'Mic not tested in this run. Other apps’ microphone use is unknown.'
      : !canCompare ? 'Unable to verify whether input and output share a device.'
      : hfpRisk ? 'The input and output appear to share a headset. Calls may reduce playback quality. Try a separate mic.'
      : sameDevice ? 'Input and output share a device. Bluetooth mode is unknown.'
      : 'The browser reports different input and output groups.',
    measured: { inputLabel, inputSampleRate, inputChannels }
  });
  if (hfpRisk && sampleRate !== null && outputChannels !== null && sampleRate >= 44100 && outputChannels > 1) {
    deduct('hfp-mic-trap', 20, 'Possible headset call-mode switch during mic use');
  } else if (hfpRisk && (sampleRate === null || outputChannels === null)) {
    deduct('hfp-mic-trap', 20, 'Possible headset call-mode switch during mic use');
  }

  // 5. Buffer & Bluetooth pipeline latency
  if (baseLatencyMs !== null || outputLatencyMs !== null) {
    measuredCount++;
    const base = baseLatencyMs !== null ? round(baseLatencyMs, 1) : null;
    const out = outputLatencyMs !== null ? round(outputLatencyMs, 1) : null;

    if (out !== null && out > 250) {
      checks.push({
        id: 'engine-latency',
        title: 'Playback latency',
        status: 'warn',
        summary: `High reported output latency (${out} ms; base ${base ?? '—'} ms). Expect noticeable lip-sync or gaming lag over Bluetooth.`
      });
      deduct('engine-latency', 10, `High output latency (${out} ms)`);
    } else {
      const detail =
        out !== null
          ? `Base buffer ${base ?? '—'} ms · Output latency ${out} ms.`
          : `Browser AudioContext base latency is ${base} ms (excludes Bluetooth radio latency).`;
      checks.push({
        id: 'engine-latency',
        title: 'Playback latency',
        status: 'ok',
        summary: detail
      });
    }
  }

  // 6. Live mic circuit probe: multi-frame RMS noise floor, DC offset, hum, clipping & whistle
  if (micNoiseFloorDb === null) {
    checks.push({
      id: 'mic-quality', title: 'Mic signal', status: micActive ? 'warn' : 'info',
      summary: micActive ? 'No usable signal. Check mute and input selection, then retry.' : 'Select “Test microphone” to check the input signal.'
    });
  } else {
    measuredCount++;
    const noisy = micNoiseFloorDb > -35;
    const clipping = micClipCount !== null && micClipCount > 5;
    const whistle = micWhistleDb !== null && micWhistleDb > 18;
    const highDc = micDcOffset !== null && micDcOffset > 0.03;
    const hum = micHumDb !== null && micHumDb > -40;

    const flags = [
      clipping ? `${micClipCount} clipped samples` : null,
      whistle ? `tonal spike +${round(micWhistleDb, 1)} dB near ${round(micWhistleHz ?? 0, 0)} Hz` : null,
      highDc ? `DC offset ${round(micDcOffset, 3)} (preamp bias)` : null,
      hum ? `50/60 Hz hum (${round(micHumDb, 1)} dBFS)` : null
    ].filter(Boolean);

    const glitchNote = micCaptureMode === 'worklet' && micGlitchCount !== null && micGlitchCount > 0
      ? ` ${micGlitchCount} impulse spike${micGlitchCount === 1 ? '' : 's'} detected (possible crackle/dropout; ungraded).`
      : '';
    const micMeasured = micCaptureMode ? { measured: { captureMode: micCaptureMode, glitchCount: micGlitchCount } } : {};

    if (flags.length > 0) {
      checks.push({
        id: 'mic-quality',
        title: 'Microphone signal',
        status: 'warn',
        summary: `Sample level ${round(micNoiseFloorDb, 1)} dBFS — flagged ${flags.join(', ')}.${glitchNote}`,
        ...micMeasured
      });
      deduct('mic-quality', 10, `Mic anomaly: ${flags[0]}`);
    } else if (noisy) {
      checks.push({
        id: 'mic-quality',
        title: 'Microphone signal',
        status: 'warn',
        summary: `Elevated mic level (${round(micNoiseFloorDb, 1)} dBFS) — speech and background sounds can affect this reading.${glitchNote}`,
        ...micMeasured
      });
      deduct('mic-quality', 5, 'Elevated mic level');
    } else {
      checks.push({
        id: 'mic-quality',
        title: 'Microphone signal',
        status: 'ok',
        summary: `Sample level ${round(micNoiseFloorDb, 1)} dBFS. No anomalies detected in the available readings.${glitchNote}`,
        ...micMeasured
      });
    }
  }

  // 6b. Audio clock drift / jitter check
  if (clockJitterMs !== null) {
    measuredCount++;
    const roundedJitter = round(clockJitterMs, 1);
    if (roundedJitter > 25) {
      checks.push({
        id: 'clock-jitter',
        title: 'Audio clock stability',
        status: 'warn',
        summary: `Elevated audio clock drift/jitter (${roundedJitter} ms). Repeat with fewer apps open to check for scheduling delays.`
      });
      deduct('clock-jitter', 10, `Audio clock jitter (${roundedJitter} ms)`);
    } else {
      checks.push({
        id: 'clock-jitter',
        title: 'Audio clock stability',
        status: 'ok',
        summary: `Stable audio render clock (${roundedJitter} ms max drift).`
      });
    }
  }

  // Family advisories cannot establish the patch status of an individual unit.
  if (profile.knownIssues.some((i) => /security|cve-|whisperpair/i.test(i))) {
    checks.push({
      id: 'security-advisory', title: 'Family advisory', status: 'info',
      summary: 'See profile notes. This check does not verify your model or firmware version.'
    });
  }
  checks.push({ id: 'ble-battery', title: 'Bluetooth telemetry', status: 'info', summary: profile.bluetoothBatteryNote });

  score = Math.max(0, Math.min(100, Math.round(score)));
  const issueCount = checks.filter((c) => c.status === 'issue').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;
  const scorable = Boolean(outputLabel && sampleRate && outputChannels);
  const overall = issueCount > 0 ? 'issue' : warnCount > 0 ? 'warn' : scorable ? 'ok' : 'info';

  return {
    ruleVersion: RULE_VERSION,
    timestamp: now.toISOString(),
    deviceKey: `${profile.id}:${(outputLabel || 'unknown').toLowerCase()}`,
    score: scorable ? score : null,
    scoreBreakdown,
    coverage: { measuredCount, totalMeasurable },
    overall,
    issueCount,
    warnCount,
    profile,
    checks,
    metrics: {
      formatSource: source, browserRate, browserChannels,
      sampleRate,
      outputChannels,
      baseLatencyMs: baseLatencyMs !== null ? round(baseLatencyMs, 1) : null,
      outputLatencyMs: outputLatencyMs !== null ? round(outputLatencyMs, 1) : null,
      inputSampleRate,
      bleBatteryPct: null,
      bleFirmware: null,
      micNoiseFloorDb: micNoiseFloorDb !== null ? round(micNoiseFloorDb, 1) : null,
      clockJitterMs: clockJitterMs !== null ? round(clockJitterMs, 1) : null
    },
    assumptions: BROWSER_HARD_LIMITS
  };
}

// Parse Equalizer APO / AutoEq .txt format and map onto EQ_BANDS (nearest log-frequency bin).
export function parseAutoEqTxt(text = '') {
  if (typeof text !== 'string' || text.trim().length === 0) {
    return { ok: false, error: 'AutoEq file is empty.' };
  }
  if (text.length > 64 * 1024) {
    return { ok: false, error: 'AutoEq file is too large (max 64 KB).' };
  }

  let preampDb = 0;
  const gainsDb = new Array(EQ_BANDS.length).fill(0);
  const filterRegex = /^Filter\s+\d+:\s*ON\s+(?:PK|LSC|HSC|LS|HS|PEQ)\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*dB(?:\s+Q\s+\d+(?:\.\d+)?)?$/i;
  let count = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split('#')[0].trim();
    if (!line || /^Filter\s+\d+:\s*OFF\b/i.test(line)) continue;
    const preamp = line.match(/^Preamp:\s*([+-]?\d+(?:\.\d+)?)\s*dB$/i);
    if (preamp) {
      preampDb = Number(preamp[1]);
      if (preampDb < -12 || preampDb > 6) return { ok: false, error: 'Preamp must be between -12 and +6 dB.' };
      continue;
    }
    const match = line.match(filterRegex);
    if (!match) return { ok: false, error: 'Unsupported or malformed AutoEq line. Use numbered parametric filters.' };
    const fc = Number(match[1]);
    const gain = Number(match[2]);
    const qMatch = line.match(/\bQ\s+(\d+(?:\.\d+)?)$/i);
    if (qMatch && !(Number(qMatch[1]) > 0)) return { ok: false, error: 'Filter Q must be greater than 0.' };
    if (!Number.isFinite(fc) || fc < 10 || fc > 24000 || !Number.isFinite(gain)) return { ok: false, error: 'Invalid frequency (10–24000 Hz) or gain.' };
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < EQ_BANDS.length; i++) {
      const dist = Math.abs(Math.log10(fc) - Math.log10(EQ_BANDS[i]));
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    gainsDb[bestIdx] += gain;
    count++;
  }

  if (gainsDb.some(gain => Math.abs(round(gain, 1)) > 12)) {
    return { ok: false, error: 'Combined gain exceeds the ±12 dB band range.' };
  }
  if (count === 0) {
    return { ok: false, error: 'No valid Equalizer APO / AutoEq Filter lines found.' };
  }

  return {
    ok: true,
    value: {
      preampDb: round(preampDb, 1),
      gainsDb: gainsDb.map(gain => round(gain, 1)),
      filtersMapped: count
    }
  };
}

export function diffDiagnosticReports(prev, curr) {
  if (!prev || !curr || prev.deviceKey !== curr.deviceKey) return [];
  if (prev.ruleVersion !== curr.ruleVersion) return [];
  const changes = [];
  const pm = prev.metrics || {};
  const cm = curr.metrics || {};
  if (pm.formatSource !== cm.formatSource) return [];

  if (typeof pm.sampleRate === 'number' && typeof cm.sampleRate === 'number' && pm.sampleRate !== cm.sampleRate) {
    const dir = cm.sampleRate < pm.sampleRate ? 'dropped' : 'increased';
    changes.push(`Sample rate ${dir}: ${pm.sampleRate} Hz → ${cm.sampleRate} Hz`);
  }
  if (typeof pm.outputChannels === 'number' && typeof cm.outputChannels === 'number' && pm.outputChannels !== cm.outputChannels) {
    changes.push(`Output channels: ${pm.outputChannels} ch → ${cm.outputChannels} ch`);
  }
  if (typeof pm.outputLatencyMs === 'number' && typeof cm.outputLatencyMs === 'number') {
    const delta = round(cm.outputLatencyMs - pm.outputLatencyMs, 1);
    if (Math.abs(delta) >= 25) {
      changes.push(`Output latency ${delta > 0 ? `+${delta}` : delta} ms (${pm.outputLatencyMs} → ${cm.outputLatencyMs} ms)`);
    }
  }
  if (typeof pm.micNoiseFloorDb === 'number' && typeof cm.micNoiseFloorDb === 'number') {
    const delta = round(cm.micNoiseFloorDb - pm.micNoiseFloorDb, 1);
    if (Math.abs(delta) >= 10) {
      changes.push(`Mic level ${delta > 0 ? `+${delta}` : delta} dB (${pm.micNoiseFloorDb} → ${cm.micNoiseFloorDb} dBFS)`);
    }
  }
  if (typeof pm.clockJitterMs === 'number' && typeof cm.clockJitterMs === 'number') {
    const delta = round(cm.clockJitterMs - pm.clockJitterMs, 1);
    if (Math.abs(delta) >= 15) {
      changes.push(`Clock drift ${delta > 0 ? `+${delta}` : delta} ms (${pm.clockJitterMs} → ${cm.clockJitterMs} ms)`);
    }
  }
  if (typeof pm.bleBatteryPct === 'number' && typeof cm.bleBatteryPct === 'number' && pm.bleBatteryPct !== cm.bleBatteryPct) {
    changes.push(`BLE battery: ${pm.bleBatteryPct}% → ${cm.bleBatteryPct}%`);
  }
  if (pm.bleFirmware && cm.bleFirmware && pm.bleFirmware !== cm.bleFirmware) {
    changes.push(`Firmware changed: ${pm.bleFirmware} → ${cm.bleFirmware}`);
  }
  if (prev.coverage?.measuredCount === curr.coverage?.measuredCount && typeof prev.score === 'number' && typeof curr.score === 'number' && prev.score !== curr.score) {
    const delta = curr.score - prev.score;
    changes.push(`Session score ${delta > 0 ? `+${delta}` : delta} pts (${prev.score} → ${curr.score})`);
  }
  return changes;
}

const VALID_SIDE = new Set(['unknown', 'clean', 'left', 'right', 'both']);
const VALID_BOOL_TRI = new Set(['unknown', 'yes', 'no']);
const VALID_RESET = new Set(['unknown', 'yes', 'fixed']);

// Deterministic differential classifier separating software/routing vs likely acoustic/hardware faults.
// Never claims certainty when observations are missing; always traces back to evidence.
export function classifyFault(report = null, observations = {}) {
  const obs = observations && typeof observations === 'object' ? observations : {};
  const pickSide = (v) => (typeof v === 'string' && VALID_SIDE.has(v) ? v : 'unknown');
  const pickTri = (v) => (typeof v === 'string' && VALID_BOOL_TRI.has(v) ? v : 'unknown');

  const speaker = pickSide(obs.speaker);
  const modeOff = pickSide(obs.modeOff);
  const modeAnc = pickSide(obs.modeAnc);
  const micSide = pickSide(obs.micSide);
  const resetTried = typeof obs.resetTried === 'string' && VALID_RESET.has(obs.resetTried) ? obs.resetTried : 'unknown';
  const failsSecondDevice = pickTri(obs.failsSecondDevice);

  const checks = Array.isArray(report?.checks) ? report.checks : [];
  const hasHfp = checks.some((c) => c.id === 'hfp-mic-trap' && c.status === 'warn');
  const hasLowSr = checks.some((c) => c.id === 'sample-rate' && c.status === 'issue');
  const hasMono = checks.some((c) => c.id === 'stereo-channels' && c.status === 'issue');
  const hasMicAnomaly = checks.some((c) => c.id === 'mic-quality' && c.status === 'warn');
  const hasJitter = checks.some((c) => c.id === 'clock-jitter' && c.status === 'warn');
  const softwareFlags = [
    hasLowSr ? 'Low output sample rate (< 44.1 kHz)' : null,
    hasMono ? 'Mono output (1 channel)' : null,
    hasHfp ? 'Input and output share the same headset (possible HFP switch)' : null,
    hasJitter ? 'Elevated audio clock drift/jitter' : null
  ].filter(Boolean);

  const speakerOutput = report?.profile?.formFactor === 'speaker';
  const sideText = (s) => speakerOutput ? (s === 'both' ? 'both channels' : s + ' channel') : (s === 'both' ? 'both earbuds' : s === 'left' ? 'left earbud' : 'right earbud');
  const ancFault = modeAnc === 'left' || modeAnc === 'right' || modeAnc === 'both';
  const offFault = modeOff === 'left' || modeOff === 'right' || modeOff === 'both';
  const speakerFault = speaker === 'left' || speaker === 'right' || speaker === 'both';
  const micFault = micSide === 'left' || micSide === 'right' || micSide === 'both';
  const anyHardwareObs = ancFault || offFault || speakerFault || micFault;

  const callSide = pickSide(obs.callSide);
  const hearsStatic = ['left', 'right', 'both'].includes(callSide);
  const bass = ['loud', 'normal'].includes(obs.bass);

  if (resetTried === 'fixed' && !anyHardwareObs && !hearsStatic && !bass && !hasMicAnomaly && softwareFlags.length === 0) {
    return {
      ruleVersion: RULE_VERSION,
      category: 'no-fault-detected',
      confidence: 'medium',
      title: 'Issue Resolved by Factory Reset',
      summary: 'A reset cleared the symptom, which points to a previous firmware or pairing state issue rather than persistent hardware damage.',
      evidence: ['Factory reset cleared the reported symptom.'],
      nextSteps: ['Monitor over the next few days and re-test if the symptom returns.']
    };
  }

  // 1. Classic ANC / Transparency mic-mesh or MEMS mic fault
  if (ancFault && (modeOff === 'clean' || modeOff === 'unknown')) {
    const high = modeOff === 'clean' && (resetTried === 'yes' || failsSecondDevice === 'yes');
    const evidence = [
      `Static/noise reported in ANC/Transparency on ${sideText(modeAnc)}.`,
      modeOff === 'clean' ? 'Noise disappears when Noise Control is set to Off.' : 'Confirm Noise Control = Off to rule out driver rattle.',
      resetTried === 'yes' ? 'Factory reset did not clear the symptom.' : null,
      failsSecondDevice === 'yes' ? 'Reproduces on a second host device.' : null,
      micFault ? `Microphone isolation also flags ${sideText(micSide)}.` : null
    ].filter(Boolean);
    return {
      ruleVersion: RULE_VERSION,
      category: 'hardware-anc-mic',
      confidence: high ? 'high' : modeOff === 'clean' ? 'medium' : 'low',
      title: 'Likely ANC / Feedback Microphone or Mesh Fault',
      summary: `Because noise appears in Transparency / Noise Cancellation on ${sideText(modeAnc)}${modeOff === 'clean' ? ' and stops when Off' : ''}, the noise control microphone path is worth testing. This does not identify a failed component.`,
      evidence,
      nextSteps: [
        'Gently dry-brush the outer and inner mic meshes (no liquids, pins, or compressed air).',
        resetTried === 'yes' ? 'Keep Noise Control set to Off to avoid triggering the noisy mic loop.' : 'Try a factory reset once to rule out a firmware glitch.',
        'If unchanged, book a hardware service diagnostic (warranty / authorized repair).'
      ]
    };
  }

  // 2. Consistent driver / speaker fault when Noise Control = Off still produces static
  if (offFault) {
    const high = failsSecondDevice === 'yes' && resetTried === 'yes';
    return {
      ruleVersion: RULE_VERSION,
      category: 'hardware-driver',
      confidence: high ? 'high' : 'medium',
      title: `Likely Acoustic / Driver Fault (${sideText(modeOff)})`,
      summary: `Static persists on ${sideText(modeOff)} with noise control off. Check for an obstruction or a speaker issue.`,
      evidence: [
        `Static persists with Noise Control = Off (${sideText(modeOff)}).`,
        speakerFault ? `Tone/sweep test flagged ${sideText(speaker)}.` : null,
        resetTried === 'yes' ? 'Factory reset did not resolve it.' : null,
        failsSecondDevice === 'yes' ? 'Reproduces on a second device.' : null
      ].filter(Boolean),
      nextSteps: [
        'Clean the speaker grille gently with a dry soft brush.',
        failsSecondDevice === 'unknown' ? 'Repeat the Left/Right check on a second device (phone vs computer).' : 'Compare repair cost vs replacement.',
        'Use Print / PDF to bring this receipt to a service check.'
      ]
    };
  }

  // 3. Call-mode static that explicitly cleared when switching to a separate microphone
  if (hearsStatic && obs.separateMic === 'clean') {
    return {
      ruleVersion: RULE_VERSION,
      category: 'listening-symptom',
      confidence: 'medium',
      title: 'Playback static during microphone use',
      summary: 'Switching inputs cleared the static. Use a separate microphone for calls. The affected component is unknown.',
      evidence: [
        `Static heard in playback (${sideText(callSide)}) with the headset microphone active.`,
        'Playback cleared with a separate microphone.',
        speakerFault ? `Tone/sweep test also flagged ${sideText(speaker)}.` : null,
        bass ? `Bass breaks up at ${obs.bass === 'loud' ? 'high' : 'comfortable'} volume.` : null,
        micFault ? `Recorded microphone noise also reported (${sideText(micSide)}).` : null
      ].filter(Boolean),
      nextSteps: [
        'Keep the output fixed. Compare the headset and computer microphones, then compare noise control modes.',
        bass ? 'Keep volume comfortable. Bypass EQ and compare two tracks. Avoid repeating loud playback.' : null,
        'Repeat on another device. If the symptom persists at comfortable levels, ask for a service check.'
      ].filter(Boolean)
    };
  }

  // 4. Generic speaker tone/sweep flag without Noise Control = Off confirmation
  if (speakerFault && !ancFault) {
    const high = failsSecondDevice === 'yes' && resetTried === 'yes';
    return {
      ruleVersion: RULE_VERSION,
      category: 'hardware-driver',
      confidence: high ? 'high' : failsSecondDevice === 'yes' ? 'medium' : 'low',
      title: `Likely Acoustic / Driver Fault (${sideText(speaker)})`,
      summary: `The listening test flagged ${sideText(speaker)}. Repeat with noise control off and EQ bypassed to isolate the cause.`,
      evidence: [
        `Tone/sweep test flagged ${sideText(speaker)}.`,
        resetTried === 'yes' ? 'Factory reset did not resolve it.' : null,
        failsSecondDevice === 'yes' ? 'Reproduces on a second device.' : null
      ].filter(Boolean),
      nextSteps: [
        'Clean the speaker grille gently with a dry soft brush.',
        failsSecondDevice === 'unknown' ? 'Repeat the Left/Right check on a second device (phone vs computer).' : 'Compare repair cost vs replacement.',
        'Use Print / PDF to bring this receipt to a service check.'
      ]
    };
  }

  // 3. Single-earbud microphone isolation fault
  if (micFault) {
    const high = resetTried === 'yes' || failsSecondDevice === 'yes';
    return {
      ruleVersion: RULE_VERSION,
      category: 'hardware-single-mic',
      confidence: high ? 'high' : 'medium',
      title: `Likely Microphone Fault (${sideText(micSide)})`,
      summary: `Isolation points to the ${sideText(micSide)} microphone assembly rather than stereo playback.`,
      evidence: [
        `Call/mic test isolated noise to ${sideText(micSide)}.`,
        hasMicAnomaly ? 'Browser mic probe also flagged a signal anomaly.' : null,
        resetTried === 'yes' ? 'Factory reset did not resolve it.' : null,
        failsSecondDevice === 'yes' ? 'Reproduces on a second host device.' : null
      ].filter(Boolean),
      nextSteps: [
        speakerOutput ? 'Use a separate built-in or USB mic for calls.' : micSide === 'right' ? 'If your device allows choosing a mic side, set Microphone to Always Left as an immediate workaround.' : micSide === 'left' ? 'If your device allows choosing a mic side, set Microphone to Always Right as an immediate workaround.' : 'Use a separate built-in or USB mic for calls.',
        'Gently dry-brush the affected microphone mesh.',
        'If the issue persists, ask the manufacturer to test the microphone before replacing hardware.'
      ]
    };
  }

  // 6. Listening symptoms during calls or loud bass (when no stronger hardware or isolated mic observation matched)
  if (hearsStatic || bass) {
    return {
      ruleVersion: RULE_VERSION,
      category: 'listening-symptom',
      confidence: 'low',
      title: hearsStatic ? 'Playback static during microphone use' : 'Bass breakup reported',
      summary: 'Listening symptoms can occur even with a high route score. These observations cannot identify a failed part.',
      evidence: [
        hearsStatic && `Static heard in playback (${sideText(callSide)}) with the headset microphone active.`,
        hearsStatic && obs.separateMic === 'noisy' && 'Static persisted with a separate microphone.',
        bass && `Bass breaks up at ${obs.bass === 'loud' ? 'high' : 'comfortable'} volume.`
      ].filter(Boolean),
      nextSteps: [
        hearsStatic && 'Keep the output fixed. Compare the headset and computer microphones, then compare noise control modes.',
        bass && 'Keep volume comfortable. Bypass EQ and compare two tracks. Avoid repeating loud playback.',
        'Repeat on another device. If the symptom persists at comfortable levels, ask for a service check.'
      ].filter(Boolean)
    };
  }

  // 7. Software / routing / host issue
  if (!anyHardwareObs && (softwareFlags.length > 0 || failsSecondDevice === 'no')) {
    const hostConfirmed = softwareFlags.length > 0 && failsSecondDevice === 'no';
    return {
      ruleVersion: RULE_VERSION,
      category: 'software-routing',
      confidence: hostConfirmed ? 'high' : softwareFlags.length > 0 ? 'medium' : 'low',
      title: softwareFlags.length > 0 ? 'Likely Software or Bluetooth Routing Issue' : 'Possible Host-Specific Routing Issue',
      summary: softwareFlags.length > 0
        ? 'Observed warnings point to host audio routing, call-mode switching, or scheduling delays rather than proven earbud hardware damage.'
        : 'No browser warnings were detected, so because the symptom only happens on this device, host settings or pairing state are worth checking first.',
      evidence: [
        ...softwareFlags,
        failsSecondDevice === 'no' ? 'Issue does not reproduce on a second device.' : null
      ].filter(Boolean),
      nextSteps: [
        'On Mac/PC, set Sound Input to your built-in or USB microphone while keeping Output on the headset.',
        'Close heavy background tabs/apps and run checks again to re-check clock jitter.',
        'Complete the ANC/Transparency & Left/Right listening checks above if physical static still occurs.'
      ]
    };
  }

  // 8. All tested paths clean vs insufficient evidence
  const anyClean = speaker === 'clean' || modeOff === 'clean' || modeAnc === 'clean' || micSide === 'clean' || obs.callSide === 'clean' || obs.bass === 'clean';
  if (anyClean && !anyHardwareObs && !hasMicAnomaly && !report?.issueCount && !report?.warnCount && softwareFlags.length === 0 && resetTried !== 'yes' && failsSecondDevice !== 'yes') {
    return {
      ruleVersion: RULE_VERSION,
      category: 'no-fault-detected',
      confidence: speaker === 'clean' && modeOff === 'clean' && modeAnc === 'clean' && micSide === 'clean' ? 'high' : 'low',
      title: 'No Fault Detected in Completed Checks',
      summary: 'Your completed browser checks and manual observations look normal. Hardware health outside these tests (battery wear, sensors, codecs) cannot be confirmed by a browser.',
      evidence: [
        speaker === 'clean' ? 'Left/Right speaker test clean.' : null,
        modeOff === 'clean' ? 'Noise Control = Off clean.' : null,
        modeAnc === 'clean' ? 'Transparency / ANC clean.' : null,
        micSide === 'clean' ? 'Microphone test clean.' : null,
        obs.callSide === 'clean' ? 'No playback static during headset mic use.' : null,
        obs.bass === 'clean' ? 'Bass playback clear.' : null
      ].filter(Boolean),
      nextSteps: ['Complete any remaining steps above if an intermittent issue still occurs.']
    };
  }

  return {
    ruleVersion: RULE_VERSION,
    category: 'inconclusive',
    confidence: 'low',
    title: 'Need Controlled Test Observations',
    summary: 'Browser telemetry alone cannot separate software routing from physical hardware damage. Complete the quick checks above to narrow down the fault.',
    evidence: hasMicAnomaly ? ['The microphone check needs attention. Check the input and repeat the probe in a quiet room.']
      : anyHardwareObs || anyClean ? ['Results are mixed. Repeat the affected checks on the same output.']
      : ['No differential listening observations recorded yet.'],
    nextSteps: speakerOutput ? [
      'Compare a familiar track from two different seats.',
      'Check for rattles with the equalizer bypassed.',
      'Repeat with a second source at a similar level.'
    ] : [
      'Compare Left vs Right tones and Sweep.',
      'Compare Noise Control Off vs Transparency / ANC.',
      'Compare Left vs Right mic (or a separate computer mic), and note whether resetting helped.'
    ]
  };
}

// A listener's rubric, separate from browser telemetry. Each complete group has equal weight.
const tone = ['Tonal balance', 'Are familiar voices and instruments natural, without muffled or piercing notes?'];
const bass = ['Bass definition', 'Can you follow separate low notes without boom or loss of detail?'];
const clean = ['Clean playback', 'Listen for buzzing, rattles or crackle on sustained notes and busy passages.'];
const image = ['Stereo balance', 'Does a centered voice stay in the middle? Check left and right placement too.'];
const speech = [
  ['Word clarity', 'Can you understand every word and distinguish soft consonants?'],
  ['Voice tone', 'Does the recording sound like your voice, without a hollow or metallic quality?'],
  ['Background control', 'Repeat near ordinary room noise. Is your voice still easy to follow?'],
  ['Clean capture', 'Listen for clipping, pops, dropouts or level changes between words.'],
  ['Position consistency', 'Repeat after turning your head or repositioning the mic. Is the level stable?']
];
const headphones = [tone, bass, clean, image, ['Fit consistency', 'Reseat the cups. Does the sound stay consistent with small changes in fit?']];
const earbuds = [tone, bass, clean, image, ['Seal consistency', 'Refit both buds twice. Do bass and balance stay consistent as you move your jaw?']];
export const LISTENING_PROFILES = {
  speaker: { Playback: [tone, bass, clean,
    ['Room coverage', 'Move a seat to either side. Do voices and treble stay clear?'],
    ['Dynamics', 'Do drum hits and louder passages keep their impact without pumping at your usual volume?']] },
  headphones: { Playback: headphones },
  earbuds: { Playback: earbuds },
  headset: { Playback: headphones, Microphone: speech },
  budsMic: { Playback: earbuds, Microphone: speech },
  mic: { Microphone: speech }
};

export function listeningScore(profile, ratings = {}) {
  if (!Object.hasOwn(LISTENING_PROFILES, profile)) throw new RangeError('Unknown listening profile');
  const groups = Object.entries(LISTENING_PROFILES[profile]).map(([name, questions]) => {
    const items = questions.map(([label]) => {
      const value = ratings?.[label];
      const rating = Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
      return { label, rating, points: rating === null ? null : (rating - 1) * 25 };
    });
    const completed = items.filter(item => item.rating !== null).length;
    const score = completed === items.length
      ? items.reduce((sum, item) => sum + item.points, 0) / items.length : null;
    return { name, items, completed, score };
  });
  const score = groups.every(group => group.score !== null)
    ? groups.reduce((sum, group) => sum + group.score, 0) / groups.length : null;
  return { method: 'Personal listening rubric v1', profile, groups, score };
}

export function formatTextSummary(report = null, verdict = null) {
  const lines = ['SoundLint Diagnostic Summary'];
  if (report?.profile?.name) {
    // Profile names come from the catalog. OS labels can contain a person's name.
    lines.push(`Device: ${report.profile.name}`);
  }
  if (report) {
    const scoreText = report.score === null ? 'Incomplete' : `${report.score}/100`;
    lines.push(`Route score: ${scoreText} (${report.coverage?.measuredCount ?? 0}/${report.coverage?.totalMeasurable ?? 7} checks · rules ${report.ruleVersion})`);
    const m = report.metrics || {};
    const specs = [
      m.formatSource ? `source: ${m.formatSource}` : null,
      m.sampleRate ? `${m.sampleRate} Hz` : null,
      m.outputChannels ? `${m.outputChannels} ch` : null,
      m.outputLatencyMs !== null && m.outputLatencyMs !== undefined ? `output latency ${m.outputLatencyMs} ms` : null,
      m.clockJitterMs !== null && m.clockJitterMs !== undefined ? `jitter ${m.clockJitterMs} ms` : null,
      m.micNoiseFloorDb !== null && m.micNoiseFloorDb !== undefined ? `mic ${m.micNoiseFloorDb} dBFS` : null
    ].filter(Boolean);
    if (specs.length > 0) lines.push(`Measured: ${specs.join(' · ')}`);
    const flagged = (report.checks || []).filter(c => c.status === 'warn' || c.status === 'issue');
    if (flagged.length > 0) {
      lines.push('', 'Flagged checks:');
      for (const c of flagged) lines.push(`- ${c.title}: ${c.summary}`);
    }
  }
  if (verdict?.title) {
    lines.push('', `Triage: ${verdict.title} (${verdict.confidence} confidence)`);
    if (Array.isArray(verdict.evidence)) {
      for (const item of verdict.evidence) lines.push(`- ${item}`);
    }
  }
  lines.push('', 'Note: Browser checks cannot directly read proprietary AirPods battery/ANC/in-ear sensors, Classic BT RSSI, or active codec.', 'Checked with SoundLint: https://soundlint.vercel.app/');
  return lines.join('\n');
}
