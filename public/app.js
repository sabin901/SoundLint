// iDiagnose — strict TypeScript frontend.
// Dual-mode: uses /api/* locally when available, or private browser localStorage + shared engine.mjs when deployed statically.
import { setupReviews } from './reviews.js';
import { setupListening } from './listening.js';
import { BUILTIN_PRESETS, EQ_BANDS, RULE_VERSION, classifyFault, diagnoseSession, diffDiagnosticReports, matchDeviceProfile, parseAutoEqTxt, validatePresetInput } from './engine.mjs';
const LS_PRESETS_KEY = 'wd:custom-presets';
const LS_HISTORY_KEY = 'wd:diagnostics-history';
const MAX_LOCAL_HISTORY = 50;
const MAX_CUSTOM_PRESETS = 100;
function readLocalArray(key) {
    try {
        const raw = window.localStorage.getItem(key);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    }
    catch {
        return [];
    }
}
function writeLocalArray(key, items) {
    try {
        window.localStorage.setItem(key, JSON.stringify(items));
        return true;
    }
    catch {
        return false;
    }
}
const state = {
    backendOnline: false,
    activeView: 'dashboard',
    eqBands: [...EQ_BANDS],
    presets: [...BUILTIN_PRESETS],
    activePresetId: 'balanced-reference',
    eqEnabled: true,
    preampDb: -2,
    gainsDb: [1.5, 1, 0, -0.5, 0, 0.5, 1, 0.5, -0.5, -1],
    balance: 0,
    outputLabel: '',
    inputLabel: '',
    outputGroupId: '',
    inputGroupId: '',
    lastReport: null,
    history: [],
    audioCtx: null,
    preampNode: null,
    filters: [],
    curveFilters: [],
    pannerNode: null,
    analyserNode: null,
    mediaSourceNode: null,
    activeTestStop: null,
    fileObjectUrl: null,
    spectrumRaf: null,
    historyReqId: 0
};
const STATUS_LABELS = {
    ok: 'No measured issues',
    warn: 'Attention',
    issue: 'Issue Found',
    info: 'Info'
};
function byId(id) {
    const el = document.getElementById(id);
    if (!el)
        throw new Error(`Missing required element #${id}`);
    return el;
}
function formatFreq(hz) {
    return hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
}
function formatDb(db) {
    return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
}
function formatBalance(val) {
    if (val === 0)
        return 'Center';
    return val < 0 ? `L ${Math.round(Math.abs(val) * 100)}%` : `R ${Math.round(val * 100)}%`;
}
function dbToLinear(db) {
    return Math.pow(10, db / 20);
}
function setPill(el, text, level) {
    el.textContent = text;
    el.className = `pill pill-${level}`;
}
async function readJsonSafe(res) {
    try {
        return (await res.json());
    }
    catch {
        return {};
    }
}
function switchView(view) {
    if (state.activeView === 'listen' && view !== 'listen')
        listening.leave();
    if (view !== 'customize' && (view !== 'diagnose' || byId('music-tab').getAttribute('aria-pressed') === 'true'))
        stopAcousticTest();
    if (view === 'listen')
        byId('audio-player').pause();
    state.activeView = view;
    window.scrollTo(0, 0);
    const views = ['dashboard', 'diagnose', 'listen', 'customize', 'history', 'reviews'];
    for (const v of views) {
        byId(`view-${v}`).classList.toggle('active', v === view);
        const tab = byId(`tab-${v}`);
        tab.classList.toggle('active', v === view);
        if (v === view)
            tab.setAttribute('aria-current', 'page');
        else
            tab.removeAttribute('aria-current');
    }
    if (view === 'customize') {
        drawViewport();
        syncSpectrumLoopState();
    }
    else {
        stopSpectrumLoop();
    }
}
// --- Web Audio Engine ---
function ensureAudioGraph() {
    if (!state.audioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx)
            throw new Error('Web Audio API is unavailable in this browser.');
        const ctx = new AudioCtx();
        const preamp = ctx.createGain();
        const makeFilter = (freq, idx) => {
            const f = ctx.createBiquadFilter();
            f.type = idx === 0 ? 'lowshelf' : idx === state.eqBands.length - 1 ? 'highshelf' : 'peaking';
            f.frequency.value = freq;
            f.Q.value = 1.0;
            f.gain.value = 0;
            return f;
        };
        const filters = state.eqBands.map(makeFilter);
        // Drawing must never write to live AudioParams or interrupt their gain ramps.
        state.curveFilters = state.eqBands.map(makeFilter);
        const panner = ctx.createStereoPanner();
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -1.0;
        limiter.knee.value = 6.0;
        limiter.ratio.value = 12.0;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.1;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.78;
        let node = preamp;
        for (const f of filters) {
            node.connect(f);
            node = f;
        }
        node.connect(panner);
        panner.connect(limiter);
        limiter.connect(analyser);
        analyser.connect(ctx.destination);
        state.audioCtx = ctx;
        state.preampNode = preamp;
        state.filters = filters;
        state.pannerNode = panner;
        state.analyserNode = analyser;
        const player = byId('audio-player');
        state.mediaSourceNode = ctx.createMediaElementSource(player);
        state.mediaSourceNode.connect(preamp);
    }
    if (state.audioCtx.state === 'suspended') {
        void state.audioCtx.resume();
    }
    applyEqToGraph();
    return state.audioCtx;
}
function applyEqToGraph() {
    const active = state.eqEnabled;
    if (state.audioCtx && state.preampNode && state.pannerNode) {
        const now = state.audioCtx.currentTime;
        state.preampNode.gain.setTargetAtTime(active ? dbToLinear(state.preampDb) : 1.0, now, 0.02);
        state.filters.forEach((f, idx) => {
            const gain = active ? (state.gainsDb[idx] ?? 0) : 0;
            f.gain.setTargetAtTime(gain, now, 0.02);
            state.curveFilters[idx].gain.value = gain;
        });
        state.pannerNode.pan.setTargetAtTime(active ? state.balance : 0, now, 0.02);
    }
    setPill(byId('viewport-mode-pill'), active ? 'EQ enabled' : 'Bypassed', active ? 'ok' : 'warn');
    byId('eq-toggle-label').textContent = active ? 'Bypass EQ' : 'Enable EQ';
    byId('curve-note').textContent = state.audioCtx
        ? 'Live spectrum for the connected tab, player or test audio.'
        : 'Estimated curve. Start playback for the filter response and live spectrum.';
    if (state.activeView === 'customize')
        drawViewport();
}
function computeCurveDb(freqs) {
    const out = new Float32Array(freqs.length);
    if (!state.eqEnabled)
        return out;
    if (state.audioCtx) {
        const mag = new Float32Array(freqs.length);
        const phase = new Float32Array(freqs.length);
        out.fill(state.preampDb);
        for (const f of state.curveFilters) {
            f.getFrequencyResponse(freqs, mag, phase);
            for (let j = 0; j < freqs.length; j++) {
                out[j] += 20 * Math.log10(Math.max(mag[j], 1e-6));
            }
        }
        return out;
    }
    for (let j = 0; j < freqs.length; j++) {
        const logF = Math.log10(freqs[j]);
        let db = state.preampDb;
        for (let i = 0; i < state.eqBands.length; i++) {
            const dist = logF - Math.log10(state.eqBands[i]);
            const g = state.gainsDb[i] ?? 0;
            if (i === 0 && dist <= 0)
                db += g;
            else if (i === state.eqBands.length - 1 && dist >= 0)
                db += g;
            else
                db += g * Math.exp(-(dist * dist) / (2 * 0.16 * 0.16));
        }
        out[j] = db;
    }
    return out;
}
function drawViewport() {
    const canvas = byId('spectrum-canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx)
        return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0)
        return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(180, Math.round(rect.height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0b0c0e';
    ctx.fillRect(0, 0, w, h);
    const padL = 38;
    const padR = 14;
    const padT = 14;
    const padB = 24;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const minF = 20;
    const maxF = Math.min(20000, (state.audioCtx?.sampleRate ?? 48000) / 2);
    const xForFreq = (f) => padL + ((Math.log10(f) - Math.log10(minF)) / (Math.log10(maxF) - Math.log10(minF))) * plotW;
    const yForDb = (db) => padT + ((14 - Math.max(-14, Math.min(14, db))) / 28) * plotH;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const db of [-12, -6, 0, 6, 12]) {
        const y = yForDb(db);
        ctx.strokeStyle = db === 0 ? '#323846' : '#1b1f27';
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
        ctx.fillStyle = db === 0 ? '#c7cdd8' : '#6b7280';
        ctx.fillText(`${db > 0 ? '+' : ''}${db}`, padL - 7, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const f of state.eqBands) {
        const x = xForFreq(f);
        ctx.strokeStyle = '#191d24';
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, h - padB);
        ctx.stroke();
        ctx.fillStyle = '#6b7280';
        ctx.fillText(formatFreq(f), x, h - padB + 6);
    }
    if (state.analyserNode && state.audioCtx && state.audioCtx.state === 'running') {
        const bins = new Uint8Array(state.analyserNode.frequencyBinCount);
        state.analyserNode.getByteFrequencyData(bins);
        const sr = state.audioCtx.sampleRate;
        ctx.beginPath();
        let started = false;
        for (let i = 1; i < bins.length; i++) {
            const f = (i * sr) / (2 * bins.length);
            if (f < minF || f > maxF)
                continue;
            const x = xForFreq(f);
            const y = padT + plotH - (bins[i] / 255) * plotH;
            if (!started) {
                ctx.moveTo(x, padT + plotH);
                ctx.lineTo(x, y);
                started = true;
            }
            else {
                ctx.lineTo(x, y);
            }
        }
        if (started) {
            ctx.lineTo(w - padR, padT + plotH);
            ctx.closePath();
            ctx.fillStyle = 'rgba(72, 211, 181, 0.16)';
            ctx.fill();
        }
    }
    const samples = 160;
    const freqs = new Float32Array(samples + 1);
    for (let i = 0; i <= samples; i++) {
        freqs[i] = minF * Math.pow(maxF / minF, i / samples);
    }
    const curve = computeCurveDb(freqs);
    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
        const x = xForFreq(freqs[i]);
        const y = yForDb(curve[i]);
        if (i === 0)
            ctx.moveTo(x, y);
        else
            ctx.lineTo(x, y);
    }
    ctx.strokeStyle = state.eqEnabled ? '#6ce0c4' : '#6b7280';
    ctx.lineWidth = 2;
    ctx.stroke();
    const zeroY = yForDb(0);
    ctx.lineTo(w - padR, zeroY);
    ctx.lineTo(padL, zeroY);
    ctx.closePath();
    ctx.fillStyle = state.eqEnabled ? 'rgba(72, 211, 181, 0.12)' : 'rgba(107, 114, 128, 0.06)';
    ctx.fill();
}
function stopSpectrumLoop() {
    if (state.spectrumRaf !== null) {
        cancelAnimationFrame(state.spectrumRaf);
        state.spectrumRaf = null;
    }
}
function syncSpectrumLoopState() {
    const player = byId('audio-player');
    const shouldAnimate = state.activeView === 'customize' && (state.activeTestStop !== null || !player.paused);
    if (shouldAnimate && state.spectrumRaf === null) {
        const tick = () => {
            drawViewport();
            state.spectrumRaf = requestAnimationFrame(tick);
        };
        state.spectrumRaf = requestAnimationFrame(tick);
    }
    else if (!shouldAnimate) {
        stopSpectrumLoop();
    }
}
// --- Acoustic Tests (full node cleanup) ---
function stopAcousticTest() {
    if (state.activeTestStop) {
        state.activeTestStop();
        state.activeTestStop = null;
    }
    byId('test-status').textContent = 'Ready';
    syncSpectrumLoopState();
}
function startTimedTest(label, nodes, stopSource, durationMs) {
    byId('test-status').textContent = label;
    const timer = durationMs !== undefined ? window.setTimeout(stopAcousticTest, durationMs) : null;
    state.activeTestStop = () => {
        if (timer !== null)
            window.clearTimeout(timer);
        try {
            stopSource();
        }
        catch { /* already stopped */ }
        for (const n of nodes) {
            try {
                n.disconnect();
            }
            catch { /* already disconnected */ }
        }
    };
    syncSpectrumLoopState();
}
async function connectMusicTab() {
    const button = byId('music-tab');
    const note = byId('music-status');
    if (button.getAttribute('aria-pressed') === 'true') {
        stopAcousticTest();
        return;
    }
    button.disabled = true;
    let stream;
    const release = () => {
        stream?.getTracks().forEach(track => track.stop());
        button.setAttribute('aria-pressed', 'false');
        byId('music-label').textContent = 'Connect music tab';
        note.textContent = 'Tab disconnected. Playback returns to the original tab.';
    };
    try {
        const ctx = ensureAudioGraph();
        const options = {
            video: { displaySurface: 'browser' },
            audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
            selfBrowserSurface: 'exclude', systemAudio: 'exclude', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude'
        };
        stream = await navigator.mediaDevices.getDisplayMedia(options);
        const [video] = stream.getVideoTracks();
        const [audio] = stream.getAudioTracks();
        if (state.activeView !== 'customize' || !audio || !audio.getSettings().suppressLocalAudioPlayback || video?.getSettings().displaySurface !== 'browser') {
            release();
            note.textContent = 'Choose a Chrome tab and enable Share tab audio.';
            return;
        }
        // Chrome requires video to start tab capture. Do not process or store frames.
        video.enabled = false;
        const source = ctx.createMediaStreamSource(stream);
        stopAcousticTest();
        byId('audio-player').pause();
        source.connect(state.preampNode);
        startTimedTest('Music tab', [source], release);
        for (const track of stream.getTracks())
            track.addEventListener('ended', stopAcousticTest, { once: true });
        button.setAttribute('aria-pressed', 'true');
        byId('music-label').textContent = 'Disconnect tab';
        note.textContent = 'Tab connected. Play music in the selected tab and compare with Bypass EQ.';
    }
    catch {
        release();
        note.textContent = 'Tab audio unavailable. Allow sharing in desktop Chrome or load a local file.';
    }
    finally {
        button.disabled = false;
    }
}
function runChannelTone(side) {
    stopAcousticTest();
    const ctx = ensureAudioGraph();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    osc.type = 'sine';
    osc.frequency.value = side === 'left' ? 440 : 523.25;
    gain.gain.value = 0.14;
    pan.pan.value = side === 'left' ? -1 : 1;
    osc.connect(gain);
    gain.connect(pan);
    pan.connect(state.analyserNode);
    osc.start();
    startTimedTest(`Playing ${side.toUpperCase()} channel`, [osc, gain, pan], () => osc.stop(), 2400);
}
function runPhaseTest() {
    stopAcousticTest();
    const ctx = ensureAudioGraph();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const merger = ctx.createChannelMerger(2);
    const inv = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 180;
    gain.gain.value = 0.12;
    inv.gain.value = 1;
    osc.connect(gain);
    gain.connect(merger, 0, 0);
    gain.connect(inv);
    inv.connect(merger, 0, 1);
    merger.connect(state.analyserNode);
    osc.start();
    const flipTimer = window.setTimeout(() => {
        inv.gain.value = -1;
        byId('test-status').textContent = 'Out-of-phase (wide/hollow)';
    }, 2000);
    startTimedTest('In-phase (centered)', [osc, gain, inv, merger], () => {
        window.clearTimeout(flipTimer);
        osc.stop();
    }, 4200);
}
function runSweepTest() {
    stopAcousticTest();
    const ctx = ensureAudioGraph();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const now = ctx.currentTime;
    const dur = 8;
    osc.frequency.setValueAtTime(20, now);
    osc.frequency.exponentialRampToValueAtTime(18000, now + dur);
    gain.gain.setValueAtTime(0.08, now);
    osc.connect(gain);
    gain.connect(state.preampNode);
    osc.start(now);
    osc.stop(now + dur);
    startTimedTest('Sweeping 20 Hz → 18 kHz…', [osc, gain], () => osc.stop(), dur * 1000 + 100);
}
function runPinkNoise() {
    stopAcousticTest();
    const ctx = ensureAudioGraph();
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(2, bufferSize, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
        const out = buffer.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < bufferSize; i++) {
            const white = Math.random() * 2 - 1;
            b0 = 0.99886 * b0 + white * 0.0555179;
            b1 = 0.99332 * b1 + white * 0.0750759;
            b2 = 0.96900 * b2 + white * 0.1538520;
            b3 = 0.86650 * b3 + white * 0.3104856;
            b4 = 0.55000 * b4 + white * 0.5329522;
            b5 = -0.7616 * b5 - white * 0.0168980;
            out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04;
            b6 = white * 0.115926;
        }
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(state.preampNode);
    src.start();
    startTimedTest('Pink noise playing', [src], () => src.stop());
}
function runBalanceRefTone() {
    stopAcousticTest();
    const ctx = ensureAudioGraph();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    osc.type = 'sine';
    osc.frequency.value = 1000;
    gain.gain.value = 0.1;
    pan.pan.value = -1;
    osc.connect(gain);
    gain.connect(pan);
    pan.connect(state.pannerNode);
    osc.start();
    let side = -1;
    const flip = window.setInterval(() => {
        side = side === -1 ? 1 : -1;
        pan.pan.setTargetAtTime(side, ctx.currentTime, 0.01);
    }, 650);
    startTimedTest('Alternating L/R 1 kHz reference (follows balance slider)', [osc, gain, pan], () => {
        window.clearInterval(flip);
        osc.stop();
    }, 5200);
}
function nudgeBalance(delta) {
    const next = delta === 0 ? 0 : Math.max(-1, Math.min(1, Math.round((state.balance + delta) * 100) / 100));
    state.balance = Object.is(next, -0) ? 0 : next;
    byId('balance-slider').value = String(state.balance);
    byId('balance-val').textContent = formatBalance(state.balance);
    applyEqToGraph();
}
// --- Live Mic Circuit Probe: BT warmup + multi-frame RMS, DC offset, 50/60 Hz hum, clipping & whistle ---
async function measureMicArtifacts(stream) {
    const ctx = ensureAudioGraph();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    src.connect(analyser);
    try {
        const timeBuf = new Float32Array(analyser.fftSize);
        const freqBuf = new Float32Array(analyser.frequencyBinCount);
        const frameMs = Math.ceil(1000 * analyser.fftSize / ctx.sampleRate);
        // Wait briefly (up to ~600 ms) for Bluetooth HFP mic path to wake up before sampling
        for (let w = 0; w < 6; w++) {
            await new Promise((r) => window.setTimeout(r, 100));
            analyser.getFloatTimeDomainData(timeBuf);
            let sq = 0;
            for (let i = 0; i < timeBuf.length; i++)
                sq += timeBuf[i] * timeBuf[i];
            if (Math.sqrt(sq / timeBuf.length) > 1e-5)
                break;
        }
        const frames = 8;
        let totalRmsSq = 0;
        let totalClips = 0;
        let maxDc = 0;
        let maxHumDb = -120;
        let maxWhistleDb = 0;
        let whistleHz = 0;
        const nyquist = ctx.sampleRate / 2;
        for (let frame = 0; frame < frames; frame++) {
            await new Promise((r) => window.setTimeout(r, frameMs));
            analyser.getFloatTimeDomainData(timeBuf);
            analyser.getFloatFrequencyData(freqBuf);
            let sum = 0;
            let sumSq = 0;
            for (let i = 0; i < timeBuf.length; i++) {
                const s = timeBuf[i];
                sum += s;
                sumSq += s * s;
                if (Math.abs(s) >= 0.99)
                    totalClips++;
            }
            const dc = Math.abs(sum / timeBuf.length);
            if (dc > maxDc)
                maxDc = dc;
            totalRmsSq += sumSq / timeBuf.length;
            const valid = [];
            let peakDb = -160;
            let peakIdx = 0;
            for (let i = 1; i < freqBuf.length; i++) {
                const hz = (i * nyquist) / freqBuf.length;
                const db = freqBuf[i];
                if (!Number.isFinite(db))
                    continue;
                if (hz >= 45 && hz <= 65 && db > maxHumDb) {
                    maxHumDb = db;
                }
                if (hz >= 100 && hz <= 12000) {
                    valid.push(db);
                    if (db > peakDb) {
                        peakDb = db;
                        peakIdx = i;
                    }
                }
            }
            valid.sort((a, b) => a - b);
            const medianDb = valid.length > 0 ? valid[Math.floor(valid.length / 2)] : -100;
            const spike = Math.max(0, peakDb - medianDb);
            if (peakDb > -60 && spike > maxWhistleDb) {
                maxWhistleDb = spike;
                whistleHz = (peakIdx * nyquist) / freqBuf.length;
            }
        }
        const avgRms = Math.sqrt(totalRmsSq / frames);
        return {
            micNoiseFloorDb: Math.max(-100, Math.min(0, 20 * Math.log10(Math.max(avgRms, 1e-5)))),
            micDcOffset: maxDc, micHumDb: maxHumDb, micClipCount: totalClips,
            micWhistleDb: maxWhistleDb, micWhistleHz: whistleHz
        };
    }
    finally {
        src.disconnect();
        analyser.disconnect();
    }
}
// --- Audio Clock Drift / Jitter Probe ---
async function measureClockJitter() {
    // Let the render thread start. Discard a transient spike unless it repeats.
    await new Promise(resolve => window.setTimeout(resolve, 200));
    const first = await sampleClock();
    if (first === null || first <= 25)
        return first;
    const repeat = await sampleClock();
    return repeat !== null && repeat > 25 ? repeat : null;
}
async function sampleClock() {
    if (!state.audioCtx || state.audioCtx.state !== 'running') {
        return null;
    }
    const ctx = state.audioCtx;
    const startAudio = ctx.currentTime;
    const startPerf = performance.now();
    let maxDriftMs = 0;
    for (let i = 0; i < 6; i++) {
        await new Promise((r) => window.setTimeout(r, 70));
        const audioElapsedMs = (ctx.currentTime - startAudio) * 1000;
        const perfElapsedMs = performance.now() - startPerf;
        const drift = Math.abs(audioElapsedMs - perfElapsedMs);
        if (drift > maxDriftMs)
            maxDriftMs = drift;
    }
    return ctx.state === 'running' && ctx.currentTime > startAudio ? maxDriftMs : null;
}
let runId = 0;
let probing = false;
let refreshPending = false;
async function detectAndDiagnose(action = 'preview') {
    if (probing) {
        if (action === 'preview')
            refreshPending = true;
        return;
    }
    const id = ++runId;
    const select = byId('output-device-select');
    const note = byId('device-note');
    const buttons = ['btn-dash-diagnose', 'btn-diagnose', 'btn-mic-probe', 'btn-connect-mic'].map(k => byId(k));
    const measuring = action === 'measure' || action === 'mic';
    let stream;
    let ctx = state.audioCtx;
    let preMicJitterMs = null;
    try {
        if (action !== 'preview') {
            probing = true;
            for (const button of buttons)
                button.disabled = true;
            select.disabled = true;
            note.textContent = action === 'mic' ? 'Measuring playback clock, then sampling microphone…' : 'Checking output…';
            ctx = ensureAudioGraph();
            if (ctx.state !== 'running')
                await ctx.resume();
            if (action === 'switch') {
                if (!ctx.setSinkId)
                    throw new Error('Select the output in system settings.');
                await ctx.setSinkId(select.value);
            }
            if (action === 'mic') {
                stopAcousticTest();
                byId('audio-player').pause();
                // Measure playback clock jitter BEFORE opening the BT mic so A2DP→HFP handoff doesn't cause a false spike
                preMicJitterMs = await measureClockJitter();
                stream = await navigator.mediaDevices.getUserMedia({
                    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
                });
            }
        }
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (id !== runId)
            return;
        const outputs = devices.filter(d => d.kind === 'audiooutput');
        const inputs = devices.filter(d => d.kind === 'audioinput');
        const sink = ctx?.sinkId || '';
        let output = sink ? outputs.find(d => d.deviceId === sink) : undefined;
        if (sink && !output && ctx?.setSinkId) {
            await ctx.setSinkId('');
            if (id !== runId)
                return;
            note.textContent = 'Selected output disconnected. Using the system default.';
        }
        output ??= outputs.find(d => d.deviceId === 'default') ?? outputs[0];
        const track = stream?.getAudioTracks()[0];
        const settings = track?.getSettings();
        const input = inputs.find(d => settings?.deviceId && d.deviceId === settings.deviceId)
            ?? inputs.find(d => d.deviceId === 'default') ?? inputs[0];
        const outputLabel = (output?.label ?? '').replace(/^Default\s*-\s*/i, '');
        const inputLabel = (track?.label || input?.label || '').replace(/^Default\s*-\s*/i, '');
        const choices = outputs.filter(o => o.deviceId && o.deviceId !== 'default' && o.label);
        const routable = typeof (ctx ?? window.AudioContext?.prototype)?.setSinkId === 'function';
        byId('sink-switcher-row').hidden = !routable || choices.length === 0;
        select.replaceChildren(new Option('System default', ''), ...choices.map(o => new Option(o.label, o.deviceId)));
        select.value = ctx?.sinkId || '';
        const outputGroupId = output?.groupId ?? '';
        const inputGroupId = settings?.groupId || input?.groupId || '';
        if (action === 'preview' &&
            state.lastReport &&
            outputLabel === state.outputLabel &&
            inputLabel === state.inputLabel &&
            outputGroupId === state.outputGroupId &&
            inputGroupId === state.inputGroupId)
            return;
        if (outputLabel !== state.outputLabel || outputGroupId !== state.outputGroupId) {
            listening.route(outputLabel, matchDeviceProfile(outputLabel).formFactor);
            for (const field of document.querySelectorAll('.obs-grid select')) {
                field.value = 'unknown';
            }
        }
        state.outputLabel = outputLabel;
        state.inputLabel = inputLabel;
        state.outputGroupId = outputGroupId;
        state.inputGroupId = inputGroupId;
        const mic = stream ? await measureMicArtifacts(stream) : null;
        const clockJitterMs = action === 'mic' ? preMicJitterMs : measuring ? await measureClockJitter() : null;
        // Sample while the microphone is still active. An explicit sink may differ from the Mac default.
        const macOutput = measuring && state.backendOnline && !ctx?.sinkId && output?.deviceId === 'default' && outputLabel
            ? await fetch('/api/default-output', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(2400)
            }).then(res => res.ok ? res.json() : null).catch(() => null)
            : null;
        const usable = track && !track.muted && track.readyState === 'live';
        stream?.getTracks().forEach(t => t.stop());
        stream = undefined;
        if (id !== runId)
            return;
        const running = measuring && ctx?.state === 'running' ? ctx : null;
        const payload = {
            outputLabel, inputLabel,
            outputGroupId, inputGroupId,
            macOutput, sampleRate: running?.sampleRate,
            outputChannels: running?.destination.channelCount,
            baseLatencyMs: running ? running.baseLatency * 1000 : null,
            outputLatencyMs: running && running.outputLatency > 0 ? running.outputLatency * 1000 : null,
            micActive: Boolean(track),
            inputSampleRate: settings?.sampleRate,
            inputChannels: settings?.channelCount,
            ...(usable ? mic : null), clockJitterMs
        };
        if (action !== 'preview') {
            note.textContent = action === 'switch' ? 'App output switched. Run a diagnosis for a new reading.'
                : action === 'mic' ? 'Microphone released. Results describe the sample taken during the probe.'
                    : 'Playback checks complete. Microphone testing is optional.';
        }
        await runDiagnosis(payload, measuring, id);
    }
    catch (err) {
        if (id !== runId)
            return;
        select.value = ctx?.sinkId || '';
        const message = err instanceof Error ? err.message : String(err);
        note.textContent = action === 'mic' && err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Microphone permission denied. You can still run playback checks. To retry, allow microphone access in site settings.'
            : `Could not complete the check. ${message}`;
        byId('dash-subtitle').textContent = note.textContent;
        if (!state.lastReport)
            await runDiagnosis({}, false, id);
    }
    finally {
        stream?.getTracks().forEach(t => t.stop());
        if (action !== 'preview') {
            probing = false;
            for (const button of buttons)
                button.disabled = false;
            select.disabled = false;
            if (refreshPending) {
                refreshPending = false;
                void detectAndDiagnose();
            }
        }
    }
}
async function scanBleBattery() {
    const nav = navigator;
    if (!nav.bluetooth) {
        byId('vital-ble').textContent = 'Unsupported';
        byId('device-note').textContent = 'Use desktop Chrome/Edge on localhost or HTTPS for Web Bluetooth.';
        return;
    }
    const decoder = new TextDecoder('utf-8');
    const readText = async (service, charName) => {
        try {
            const ch = await service.getCharacteristic(charName);
            return decoder.decode(await ch.readValue()).trim();
        }
        catch {
            return '';
        }
    };
    let device = null;
    const buttons = ['btn-ble', 'btn-connect-ble'].map(id => byId(id));
    for (const button of buttons)
        button.disabled = true;
    byId('vital-ble').textContent = 'Scanning…';
    try {
        device = await nav.bluetooth.requestDevice({
            acceptAllDevices: true,
            optionalServices: ['battery_service', 'device_information']
        });
        const server = await device.gatt.connect();
        const parts = [];
        try {
            const batService = await server.getPrimaryService('battery_service');
            const batChar = await batService.getCharacteristic('battery_level');
            const battery = (await batChar.readValue()).getUint8(0);
            if (battery <= 100)
                parts.push(`${battery}%`);
        }
        catch { /* optional */ }
        try {
            const infoService = await server.getPrimaryService('device_information');
            for (const key of ['manufacturer_name', 'model_number', 'firmware_revision', 'hardware_revision']) {
                const value = await readText(infoService, key + '_string');
                if (value)
                    parts.push(key.replaceAll('_', ' ') + ' ' + value);
            }
        }
        catch { /* optional */ }
        const summary = `${device.name || 'Unnamed BLE device'} · ${parts.join(' · ') || 'No standard battery or device info'}`;
        byId('vital-ble').textContent = summary;
        byId('device-note').textContent = `Separate Bluetooth scan · ${summary}. Excluded from the playback report.`;
    }
    catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        const cancelled = (err instanceof DOMException && err.name === 'NotFoundError') || /cancelled|canceled/i.test(raw);
        byId('vital-ble').textContent = cancelled ? 'Cancelled' : 'No reading';
        byId('device-note').textContent = cancelled
            ? 'BLE scan cancelled — no accessory selected. (AirPods audio connects in macOS/Windows Bluetooth, not here.)'
            : `Bluetooth scan stopped. ${raw}`;
    }
    finally {
        for (const button of buttons)
            button.disabled = false;
        try {
            device?.gatt.disconnect?.();
        }
        catch { /* ignore */ }
    }
}
async function runDiagnosis(payload, save, id) {
    const preview = diagnoseSession(payload);
    if (!save || preview.score === null) {
        state.lastReport = preview;
        renderDashboard(preview);
        renderDiagnosis(preview);
        renderHistory();
        return;
    }
    let report = null;
    if (state.backendOnline) {
        try {
            const res = await fetch('/api/diagnose', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (res.ok)
                report = (await res.json());
        }
        catch {
            // Render the local result below without mixing the two history stores.
        }
        if (!report) {
            byId('device-note').textContent = 'Server unreachable. This result was not saved.';
            report = preview;
        }
    }
    if (!report) {
        const localReport = preview;
        const prevSame = state.history.find((h) => h.deviceKey === localReport.deviceKey && h.ruleVersion === localReport.ruleVersion) ?? null;
        const changes = diffDiagnosticReports(prevSame, localReport);
        localReport.changesSinceLastRun = changes;
        report = localReport;
        const snapshot = {
            id: `diag-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: report.timestamp,
            ruleVersion: report.ruleVersion,
            deviceKey: report.deviceKey,
            profileId: report.profile.id,
            profileName: report.profile.name,
            outputLabel: report.profile.matchedLabel ?? report.profile.name,
            score: preview.score,
            overall: report.overall,
            issueCount: report.issueCount,
            warnCount: report.warnCount,
            coverage: report.coverage,
            metrics: report.metrics,
            changes
        };
        const next = [snapshot, ...state.history].slice(0, MAX_LOCAL_HISTORY);
        if (writeLocalArray(LS_HISTORY_KEY, next))
            state.history = next;
        else
            byId('device-note').textContent = 'Browser storage unavailable. This result was not saved.';
    }
    if (id !== runId)
        return;
    state.lastReport = report;
    renderDashboard(report);
    renderDiagnosis(report);
    if (state.backendOnline) {
        await loadHistory();
    }
    else {
        renderHistory();
    }
}
// --- Rendering ---
function renderDashboard(report) {
    const art = byId('device-art');
    const shape = report.profile.formFactor;
    const artwork = shape === 'over-ear' ? 'headphones' : shape;
    art.hidden = !['earbuds', 'headphones', 'speaker'].includes(artwork ?? '');
    if (!art.hidden)
        art.src = `/assets/device-${artwork}.jpg`;
    const speaker = shape === 'speaker';
    byId('ear-guide').hidden = speaker;
    for (const key of ['obs-mode-off', 'obs-mode-anc', 'obs-mic-side', 'obs-call-side', 'obs-separate-mic']) {
        byId(key).closest('label').hidden = speaker;
    }
    byId('dash-device-name').textContent = state.outputLabel || 'System audio';
    byId('dash-subtitle').textContent = !state.outputLabel
        ? 'Open Device setup to identify your speakers or headphones.'
        : report.score === null ? 'Run checks to measure the current playback route.'
            : 'Playback checks complete. Use the listening test to rate what you hear.';
    byId('conn-dot').classList.toggle('connected', Boolean(state.outputLabel));
    const deductions = byId('deductions');
    deductions.replaceChildren();
    if (report.score === null) {
        deductions.textContent = 'Waiting for a named output and playback measurements.';
    }
    else {
        for (const item of report.scoreBreakdown) {
            const li = document.createElement('li');
            li.textContent = item.delta + ' · ' + item.reason;
            deductions.append(li);
        }
        const total = document.createElement('li');
        total.textContent = '100' + report.scoreBreakdown.map(item => ' − ' + Math.abs(item.delta)).join('') + ' = ' + report.score + ' points';
        deductions.append(total);
    }
    // Health ring (circumference 2 * pi * 50 ≈ 314.16)
    const circumference = 314.16;
    const arc = byId('health-ring-arc');
    const clamped = Math.max(0, Math.min(100, report.score ?? 0));
    arc.style.strokeDashoffset = String(circumference * (1 - clamped / 100));
    arc.setAttribute('class', `ring-arc is-${report.overall}`);
    byId('health-score-val').textContent = report.score === null ? '—' : String(clamped);
    byId('health-score-label').textContent = report.score === null ? 'Pending'
        : report.overall !== 'ok' ? STATUS_LABELS[report.overall]
            : report.coverage.measuredCount < report.coverage.totalMeasurable ? 'Partial' : 'Measured';
    byId('health-coverage').textContent = `${report.coverage.measuredCount}/${report.coverage.totalMeasurable} probes`;
    setPill(byId('dash-overall'), report.score === null ? 'Incomplete' : STATUS_LABELS[report.overall], report.score === null ? 'info' : report.overall);
    // Vitals
    byId('format-source').textContent = report.score === null ? 'Format pending'
        : report.metrics.formatSource === 'macOS default' ? 'macOS default output · snapshot'
            : 'Browser only · actual output unverified';
    byId('vital-output').textContent = state.outputLabel || 'Name unavailable';
    byId('vital-channels').textContent = report.metrics.outputChannels ? `${report.metrics.outputChannels} ch configured` : 'Channels: —';
    byId('vital-mic').textContent = state.inputLabel || 'Name unavailable';
    const hfpCheck = report.checks.find((c) => c.id === 'hfp-mic-trap');
    byId('vital-hfp').textContent = hfpCheck?.status === 'warn' ? 'Call-mode risk during probe' : hfpCheck?.status === 'ok' ? 'Routing checked' : 'Routing unverified';
    byId('vital-sr').textContent = report.metrics.sampleRate ? `${report.metrics.sampleRate} Hz` : 'Not started';
    byId('vital-latency').textContent =
        report.metrics.outputLatencyMs !== null
            ? `Out ${report.metrics.outputLatencyMs} ms`
            : report.metrics.baseLatencyMs !== null
                ? `Base ${report.metrics.baseLatencyMs} ms`
                : 'Latency: —';
    // Top findings (max 3)
    const findingsEl = byId('dash-findings');
    findingsEl.innerHTML = '';
    const prioritized = [...report.checks]
        .sort((a, b) => ({ issue: 0, warn: 1, info: 2, ok: 3 })[a.status] - ({ issue: 0, warn: 1, info: 2, ok: 3 })[b.status])
        .slice(0, 3);
    for (const c of prioritized) {
        const row = document.createElement('div');
        row.className = 'finding-row';
        const dot = document.createElement('span');
        dot.className = `status-dot ${c.status}`;
        const body = document.createElement('div');
        const t = document.createElement('strong');
        t.textContent = c.title;
        const p = document.createElement('p');
        p.textContent = c.summary;
        body.append(t, p);
        row.append(dot, body);
        findingsEl.appendChild(row);
    }
}
function getObservations() {
    return {
        speaker: byId('obs-speaker').value,
        modeOff: byId('obs-mode-off').value,
        modeAnc: byId('obs-mode-anc').value,
        callSide: byId('obs-call-side').value,
        separateMic: byId('obs-separate-mic').value,
        bass: byId('obs-bass').value,
        micSide: byId('obs-mic-side').value,
        resetTried: byId('obs-reset').value,
        failsSecondDevice: byId('obs-second-device').value
    };
}
function renderFaultVerdict() {
    const verdict = classifyFault(state.lastReport, getObservations());
    const badgeLevel = verdict.category === 'no-fault-detected'
        ? 'ok'
        : verdict.category === 'inconclusive'
            ? 'info'
            : verdict.confidence === 'high'
                ? 'issue'
                : 'warn';
    setPill(byId('fault-badge'), `${verdict.confidence.charAt(0).toUpperCase()}${verdict.confidence.slice(1)} confidence`, badgeLevel);
    byId('fault-title').textContent = verdict.title;
    const symptom = byId('reported-symptom');
    symptom.hidden = verdict.category !== 'listening-symptom';
    symptom.textContent = verdict.evidence.join(' ');
    byId('fault-summary').textContent = verdict.summary;
    const evEl = byId('fault-evidence');
    evEl.innerHTML = '';
    for (const line of verdict.evidence) {
        const li = document.createElement('li');
        li.textContent = line;
        evEl.appendChild(li);
    }
    const stEl = byId('fault-steps');
    stEl.innerHTML = '';
    for (const step of verdict.nextSteps) {
        const li = document.createElement('li');
        li.textContent = step;
        stEl.appendChild(li);
    }
}
function buildExportReport() {
    if (!state.lastReport)
        return null;
    const observations = getObservations();
    return {
        ...state.lastReport,
        observations,
        faultAssessment: classifyFault(state.lastReport, observations)
    };
}
function renderDiagnosis(report) {
    byId('device-profile-name').textContent = report.profile.name;
    byId('rule-version').textContent = report.ruleVersion;
    byId('diag-timestamp').textContent = `Checked ${new Date(report.timestamp).toLocaleTimeString()}`;
    const { measuredCount, totalMeasurable } = report.coverage;
    const score = report.score === null ? 'Incomplete' : `${STATUS_LABELS[report.overall]} · ${report.score}/100`;
    setPill(byId('diag-overall'), `${score} · ${measuredCount}/${totalMeasurable} checks`, report.score === null ? 'info' : report.overall);
    renderFaultVerdict();
    const changesEl = byId('diag-changes');
    if (report.changesSinceLastRun && report.changesSinceLastRun.length > 0) {
        changesEl.hidden = false;
        changesEl.textContent = `Since last run: ${report.changesSinceLastRun.join(' · ')}`;
    }
    else {
        changesEl.hidden = true;
    }
    const checksEl = byId('diag-checks');
    checksEl.innerHTML = '';
    for (const c of report.checks) {
        const card = document.createElement('div');
        card.className = 'check-item';
        const head = document.createElement('div');
        head.className = 'check-head';
        const dot = document.createElement('span');
        dot.className = `status-dot ${c.status}`;
        const title = document.createElement('strong');
        title.textContent = c.title;
        const summary = document.createElement('p');
        summary.textContent = c.summary;
        head.append(dot, title);
        card.append(head, summary);
        checksEl.appendChild(card);
    }
    const issuesEl = byId('known-issues-list');
    issuesEl.innerHTML = '';
    for (const issue of report.profile.knownIssues) {
        const li = document.createElement('li');
        li.textContent = issue;
        issuesEl.appendChild(li);
    }
    const limitsEl = byId('assumptions-list');
    limitsEl.innerHTML = '';
    for (const item of report.assumptions) {
        const li = document.createElement('li');
        li.textContent = item;
        limitsEl.appendChild(li);
    }
}
function renderSparkline(entries) {
    const box = byId('dash-sparkline');
    box.innerHTML = '';
    const recent = [...entries].slice(0, 12).reverse();
    if (recent.length === 0) {
        const p = document.createElement('p');
        p.className = 'muted';
        p.textContent = 'Run checks to create a baseline for this output.';
        box.appendChild(p);
        byId('trend-avg').textContent = '—';
        byId('trend-count').textContent = '0';
        byId('trend-last').textContent = '—';
        setPill(byId('trend-delta'), 'No history', 'info');
        return;
    }
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 320 72');
    svg.style.width = '100%';
    svg.style.height = '100%';
    const pts = recent.map((e, i) => {
        const x = recent.length === 1 ? 160 : 12 + (i / (recent.length - 1)) * 296;
        const y = 62 - (Math.max(0, Math.min(100, e.score)) / 100) * 50;
        return { x, y, score: e.score, timestamp: e.timestamp };
    });
    if (pts.length > 1) {
        const line = document.createElementNS(svgNS, 'polyline');
        line.setAttribute('fill', 'none');
        line.setAttribute('stroke', '#167669');
        line.setAttribute('stroke-width', '2');
        line.setAttribute('points', pts.map((p) => `${p.x},${p.y}`).join(' '));
        svg.appendChild(line);
    }
    for (const p of pts) {
        const c = document.createElementNS(svgNS, 'circle');
        c.setAttribute('cx', String(p.x));
        c.setAttribute('cy', String(p.y));
        c.setAttribute('r', '3.5');
        c.setAttribute('fill', p.score >= 85 ? '#167669' : p.score >= 65 ? '#f59e0b' : '#ef4444');
        const tip = document.createElementNS(svgNS, 'title');
        tip.textContent = `${p.score}/100 · ${new Date(p.timestamp).toLocaleString()}`;
        c.appendChild(tip);
        svg.appendChild(c);
    }
    box.appendChild(svg);
    const avg = Math.round(recent.reduce((sum, e) => sum + e.score, 0) / recent.length);
    byId('trend-avg').textContent = `${avg}/100`;
    byId('trend-count').textContent = String(entries.length);
    byId('trend-last').textContent = new Date(entries[0].timestamp).toLocaleTimeString();
    if (recent.length >= 2) {
        const delta = recent[recent.length - 1].score - recent[0].score;
        setPill(byId('trend-delta'), delta === 0 ? 'Stable' : `${delta > 0 ? '+' : ''}${delta} pts`, delta < 0 ? 'warn' : 'ok');
    }
    else {
        setPill(byId('trend-delta'), 'Baseline', 'info');
    }
}
function renderHistory() {
    const filterSelect = byId('history-filter');
    const prevFilter = filterSelect.value || 'all';
    const devices = Array.from(new Set(state.history.map((h) => h.outputLabel || h.profileName)));
    filterSelect.innerHTML = '';
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'All Devices';
    filterSelect.appendChild(allOpt);
    for (const d of devices) {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = d;
        filterSelect.appendChild(opt);
    }
    filterSelect.value = devices.includes(prevFilter) ? prevFilter : 'all';
    const items = filterSelect.value === 'all'
        ? state.history
        : state.history.filter((h) => (h.outputLabel || h.profileName) === filterSelect.value);
    const current = state.history.filter(h => h.deviceKey === state.lastReport?.deviceKey && h.ruleVersion === RULE_VERSION && h.metrics?.formatSource === state.lastReport?.metrics.formatSource);
    const headCount = current[0]?.coverage.measuredCount;
    renderSparkline(headCount === undefined ? [] : current.filter(h => h.coverage.measuredCount === headCount));
    const listEl = byId('history-list');
    listEl.innerHTML = '';
    if (items.length === 0) {
        const p = document.createElement('p');
        p.className = 'muted';
        p.textContent = 'No diagnostic snapshots recorded yet.';
        listEl.appendChild(p);
        return;
    }
    for (const h of items) {
        const card = document.createElement('div');
        card.className = 'history-card';
        const score = document.createElement('div');
        score.className = `history-score ${h.overall}`;
        score.textContent = String(h.score ?? '—');
        const main = document.createElement('div');
        main.className = 'history-main';
        const title = document.createElement('strong');
        title.textContent = h.outputLabel || h.profileName;
        const meta = document.createElement('p');
        const sr = h.metrics?.sampleRate ? `${h.metrics.sampleRate} Hz` : 'SR —';
        meta.textContent = `${new Date(h.timestamp).toLocaleString()} · ${h.metrics?.formatSource ?? "Browser"} · ${sr} · ${h.coverage.measuredCount}/${h.coverage.totalMeasurable} probes${h.ruleVersion === RULE_VERSION ? '' : ' · Earlier scoring rules'}`;
        main.append(title, meta);
        if (h.changes && h.changes.length > 0) {
            const ch = document.createElement('div');
            ch.className = 'history-changes';
            ch.textContent = `Δ ${h.changes.join(' · ')}`;
            main.appendChild(ch);
        }
        const badge = document.createElement('span');
        setPill(badge, STATUS_LABELS[h.overall], h.overall);
        card.append(score, main, badge);
        listEl.appendChild(card);
    }
}
async function loadHistory() {
    if (!state.backendOnline) {
        state.history = readLocalArray(LS_HISTORY_KEY);
        renderHistory();
        return;
    }
    const reqId = ++state.historyReqId;
    try {
        const res = await fetch('/api/diagnostics/history');
        if (!res.ok)
            throw new Error('History request failed');
        const data = (await res.json());
        if (reqId === state.historyReqId) {
            byId('history-status').textContent = '';
            state.history = data.history;
            renderHistory();
        }
    }
    catch {
        if (reqId === state.historyReqId) {
            byId('history-status').textContent = 'Could not refresh history from the local server.';
        }
    }
}
// --- EQ & Presets ---
function renderEqSliders() {
    const container = byId('eq-sliders');
    container.innerHTML = '';
    state.eqBands.forEach((freq, idx) => {
        const band = document.createElement('div');
        band.className = 'fader-band';
        const initial = state.gainsDb[idx] ?? 0;
        const gain = document.createElement('span');
        gain.className = 'fader-gain';
        gain.textContent = `${initial > 0 ? '+' : ''}${initial.toFixed(1)}`;
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'fader-slider';
        slider.min = '-12';
        slider.max = '12';
        slider.step = '0.1';
        slider.setAttribute('aria-label', `${freq} Hz gain in dB`);
        slider.value = String(initial);
        slider.addEventListener('input', () => {
            const g = Number(slider.value);
            state.gainsDb[idx] = g;
            gain.textContent = `${g > 0 ? '+' : ''}${g.toFixed(1)}`;
            applyEqToGraph();
        });
        const label = document.createElement('span');
        label.className = 'fader-freq';
        label.textContent = formatFreq(freq);
        band.append(gain, slider, label);
        container.appendChild(band);
    });
    byId('preamp-slider').value = String(state.preampDb);
    byId('preamp-val').textContent = formatDb(state.preampDb);
    byId('balance-slider').value = String(state.balance);
    byId('balance-val').textContent = formatBalance(state.balance);
}
function renderPresetSelect() {
    const select = byId('preset-select');
    select.innerHTML = '';
    for (const p of state.presets) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.builtin ? p.name : `★ ${p.name}`;
        select.appendChild(opt);
    }
    if (state.presets.some((p) => p.id === state.activePresetId)) {
        select.value = state.activePresetId;
    }
    else if (state.presets.length > 0) {
        state.activePresetId = state.presets[0].id;
        select.value = state.activePresetId;
    }
    const current = state.presets.find((p) => p.id === state.activePresetId);
    byId('btn-delete-preset').disabled = !current || current.builtin;
}
function loadPresetById(id) {
    const p = state.presets.find((x) => x.id === id);
    if (!p)
        return;
    state.activePresetId = p.id;
    state.preampDb = p.preampDb;
    state.gainsDb = [...p.gainsDb];
    state.balance = p.balance ?? 0;
    renderEqSliders();
    renderPresetSelect();
    applyEqToGraph();
}
function exportEqualizerApo() {
    const safeDevice = (state.outputLabel || 'Wireless Device').replace(/[\r\n]+/g, ' ').trim();
    const lines = [
        '# Exported from iDiagnose',
        `# Device: ${safeDevice}`,
        `Preamp: ${state.preampDb.toFixed(1)} dB`
    ];
    state.eqBands.forEach((freq, idx) => {
        const type = idx === 0 ? 'LSC' : idx === state.eqBands.length - 1 ? 'HSC' : 'PK';
        lines.push(`Filter ${idx + 1}: ON ${type} Fc ${freq} Hz Gain ${(state.gainsDb[idx] ?? 0).toFixed(1)} dB Q 1.00`);
    });
    const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'idiagnose-eq-preset.txt';
    a.click();
    URL.revokeObjectURL(url);
    byId('eq-status').textContent = 'Exported idiagnose-eq-preset.txt (Equalizer APO / Peace / AutoEq).';
}
async function initBackend() {
    try {
        const [healthRes, presetsRes] = await Promise.all([fetch('/api/health'), fetch('/api/presets')]);
        if (!healthRes.ok || !presetsRes.ok)
            throw new Error('Backend unavailable');
        const health = (await healthRes.json());
        const presetsData = (await presetsRes.json());
        state.backendOnline = true;
        state.eqBands = health.eqBands;
        state.presets = presetsData.presets;
        setPill(byId('backend-badge'), 'Online · Local server', 'ok');
        byId('rule-version').textContent = health.ruleVersion;
    }
    catch {
        state.backendOnline = false;
        state.eqBands = [...EQ_BANDS];
        state.presets = [...BUILTIN_PRESETS, ...readLocalArray(LS_PRESETS_KEY)];
        state.history = readLocalArray(LS_HISTORY_KEY);
        setPill(byId('backend-badge'), 'Browser storage', 'ok');
        byId('rule-version').textContent = RULE_VERSION;
    }
    renderPresetSelect();
    loadPresetById(state.activePresetId);
}
function renderConnectCapabilities() {
    const container = byId('connect-capabilities');
    container.innerHTML = '';
    const hasMedia = Boolean(navigator.mediaDevices?.enumerateDevices);
    const hasSink = typeof window.AudioContext?.prototype?.setSinkId === 'function';
    const hasBle = Boolean(navigator.bluetooth);
    const items = [
        {
            title: 'Secure Context',
            status: window.isSecureContext ? 'ok' : 'issue',
            detail: window.isSecureContext ? 'localhost / HTTPS ready.' : 'Open via https:// or http://localhost.'
        },
        {
            title: 'Audio Device API',
            status: hasMedia ? 'ok' : 'issue',
            detail: hasMedia ? 'Supported in this browser.' : 'Unavailable — use desktop Chrome/Edge.'
        },
        {
            title: 'In-Page Output Switcher',
            status: hasSink ? 'ok' : 'warn',
            detail: hasSink ? 'AudioContext.setSinkId supported.' : 'Switch outputs in OS Bluetooth settings.'
        },
        {
            title: 'Web Bluetooth (BLE)',
            status: hasBle ? 'ok' : 'warn',
            detail: hasBle ? 'Ready for BLE GATT accessories only.' : 'Unavailable (use desktop Chrome/Edge).'
        }
    ];
    for (const item of items) {
        const card = document.createElement('div');
        card.className = 'check-item';
        const head = document.createElement('div');
        head.className = 'check-head';
        const dot = document.createElement('span');
        dot.className = `status-dot ${item.status}`;
        const title = document.createElement('strong');
        title.textContent = item.title;
        const detail = document.createElement('p');
        detail.textContent = item.detail;
        head.append(dot, title);
        card.append(head, detail);
        container.appendChild(card);
    }
}
function wireEvents() {
    byId('tab-listen').addEventListener('click', () => switchView('listen'));
    byId('btn-dash-listen').addEventListener('click', () => switchView('listen'));
    for (const id of ['btn-method', 'close-method']) {
        byId(id).addEventListener('click', () => {
            const panel = byId('method');
            panel.hidden = !panel.hidden;
            byId('btn-method').setAttribute('aria-expanded', String(!panel.hidden));
            if (panel.hidden)
                byId('btn-method').focus();
            else
                panel.scrollIntoView({ block: 'nearest' });
        });
    }
    byId('tab-dashboard').addEventListener('click', () => switchView('dashboard'));
    byId('tab-diagnose').addEventListener('click', () => switchView('diagnose'));
    const loadReviews = setupReviews();
    byId('tab-reviews').addEventListener('click', () => {
        switchView('reviews');
        void loadReviews();
    });
    byId('tab-customize').addEventListener('click', () => switchView('customize'));
    byId('tab-history').addEventListener('click', () => switchView('history'));
    byId('btn-dash-diagnose').addEventListener('click', () => void detectAndDiagnose('measure'));
    byId('btn-dash-connect').addEventListener('click', () => {
        const panel = byId('connect-panel');
        panel.hidden = !panel.hidden;
        byId('btn-dash-connect').setAttribute('aria-expanded', String(!panel.hidden));
        if (!panel.hidden) {
            renderConnectCapabilities();
            panel.scrollIntoView({ block: 'nearest' });
        }
    });
    byId('btn-connect-close').addEventListener('click', () => {
        byId('connect-panel').hidden = true;
        byId('btn-dash-connect').setAttribute('aria-expanded', 'false');
        byId('btn-dash-connect').focus();
    });
    byId('btn-connect-mic').addEventListener('click', () => {
        switchView('diagnose');
        void detectAndDiagnose('mic');
    });
    byId('btn-connect-ble').addEventListener('click', () => void scanBleBattery());
    byId('btn-connect-route').addEventListener('click', () => switchView('diagnose'));
    byId('btn-dash-customize').addEventListener('click', () => switchView('customize'));
    byId('btn-dash-checks').addEventListener('click', () => switchView('diagnose'));
    byId('btn-diagnose').addEventListener('click', () => void detectAndDiagnose('measure'));
    byId('btn-mic-probe').addEventListener('click', () => void detectAndDiagnose('mic'));
    byId('btn-ble').addEventListener('click', () => void scanBleBattery());
    byId('btn-print-receipt').addEventListener('click', () => {
        switchView('diagnose');
        window.print();
    });
    byId('btn-download-receipt').addEventListener('click', () => {
        const exported = buildExportReport();
        if (!exported)
            return;
        const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `idiagnose-report-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
    });
    for (const field of document.querySelectorAll('.obs-grid select')) {
        field.addEventListener('change', renderFaultVerdict);
    }
    byId('output-device-select').addEventListener('change', () => void detectAndDiagnose('switch'));
    byId('autoeq-import').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file)
            return;
        e.target.value = '';
        if (file.size > 65536) {
            byId('eq-status').textContent = 'Import failed. Choose a text file up to 64 KB.';
            return;
        }
        const text = await file.text();
        const parsed = parseAutoEqTxt(text);
        if (!parsed.ok || !parsed.value) {
            byId('eq-status').textContent = `Import failed: ${parsed.error ?? 'Invalid AutoEq file.'}`;
            return;
        }
        state.preampDb = parsed.value.preampDb;
        state.gainsDb = [...parsed.value.gainsDb];
        renderEqSliders();
        applyEqToGraph();
        byId('eq-status').textContent = `Imported ${parsed.value.filtersMapped} filter(s) from ${file.name}. Approximation on 10 fixed bands. Filter widths and shapes may differ.`;
    });
    byId('btn-copy-receipt').addEventListener('click', async () => {
        const exported = buildExportReport();
        if (!exported)
            return;
        try {
            await navigator.clipboard.writeText(JSON.stringify(exported, null, 2));
            byId('device-note').textContent = 'Copied diagnostic report JSON to clipboard.';
        }
        catch {
            byId('device-note').textContent = 'Clipboard permission denied.';
        }
    });
    byId('btn-test-left').addEventListener('click', () => runChannelTone('left'));
    byId('btn-test-right').addEventListener('click', () => runChannelTone('right'));
    byId('btn-test-phase').addEventListener('click', () => runPhaseTest());
    byId('btn-test-sweep').addEventListener('click', () => runSweepTest());
    byId('btn-test-pink').addEventListener('click', () => runPinkNoise());
    byId('btn-test-stop').addEventListener('click', () => stopAcousticTest());
    byId('btn-pink-eq').addEventListener('click', () => runPinkNoise());
    byId('btn-stop-eq').addEventListener('click', () => {
        stopAcousticTest();
        byId('audio-player').pause();
    });
    byId('btn-eq-toggle').addEventListener('click', () => {
        ensureAudioGraph();
        state.eqEnabled = !state.eqEnabled;
        applyEqToGraph();
    });
    byId('btn-reset-eq').addEventListener('click', () => loadPresetById('flat'));
    byId('btn-export-apo').addEventListener('click', () => exportEqualizerApo());
    byId('btn-bal-play').addEventListener('click', () => runBalanceRefTone());
    byId('btn-bal-left').addEventListener('click', () => nudgeBalance(-0.05));
    byId('btn-bal-center').addEventListener('click', () => nudgeBalance(0));
    byId('btn-bal-right').addEventListener('click', () => nudgeBalance(0.05));
    byId('preset-select').addEventListener('change', (e) => {
        loadPresetById(e.target.value);
    });
    byId('preamp-slider').addEventListener('input', (e) => {
        state.preampDb = Number(e.target.value);
        byId('preamp-val').textContent = formatDb(state.preampDb);
        applyEqToGraph();
    });
    byId('balance-slider').addEventListener('input', (e) => {
        state.balance = Number(e.target.value);
        byId('balance-val').textContent = formatBalance(state.balance);
        applyEqToGraph();
    });
    const player = byId('audio-player');
    const musicTab = byId('music-tab');
    musicTab.hidden = !navigator.mediaDevices?.getDisplayMedia || !('suppressLocalAudioPlayback' in navigator.mediaDevices.getSupportedConstraints());
    musicTab.addEventListener('click', () => void connectMusicTab());
    window.addEventListener('pagehide', stopAcousticTest);
    player.addEventListener('play', () => { stopAcousticTest(); ensureAudioGraph(); syncSpectrumLoopState(); });
    player.addEventListener('pause', () => syncSpectrumLoopState());
    player.addEventListener('ended', () => syncSpectrumLoopState());
    byId('audio-file').addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file)
            return;
        ensureAudioGraph();
        if (state.fileObjectUrl)
            URL.revokeObjectURL(state.fileObjectUrl);
        state.fileObjectUrl = URL.createObjectURL(file);
        player.src = state.fileObjectUrl;
        void player.play().catch(() => {
            byId('eq-status').textContent = 'Playback failed. Check the audio format and try Play again.';
        });
    });
    byId('save-preset-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = byId('preset-name-input');
        const name = input.value.trim();
        if (!name)
            return;
        const rawPreset = {
            name,
            targetDevice: state.lastReport?.profile?.id || 'all',
            preampDb: state.preampDb,
            gainsDb: state.gainsDb,
            balance: state.balance
        };
        if (!state.backendOnline) {
            const check = validatePresetInput(rawPreset);
            if (!check.ok || !check.value) {
                byId('eq-status').textContent = `Save failed: ${check.error ?? 'Invalid preset'}`;
                return;
            }
            const existingCustom = readLocalArray(LS_PRESETS_KEY);
            if (existingCustom.length >= MAX_CUSTOM_PRESETS) {
                byId('eq-status').textContent = `Save failed: Maximum of ${MAX_CUSTOM_PRESETS} custom presets reached.`;
                return;
            }
            const uniquePart = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID().slice(0, 8)
                : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
            const preset = {
                id: `custom-${uniquePart}`,
                builtin: false,
                ...check.value
            };
            if (!writeLocalArray(LS_PRESETS_KEY, [...existingCustom, preset])) {
                byId('eq-status').textContent = 'Save failed. Browser storage is full or unavailable.';
                return;
            }
            state.presets.push(preset);
            state.activePresetId = preset.id;
            input.value = '';
            renderPresetSelect();
            byId('eq-status').textContent = `Saved "${preset.name}" privately in your browser.`;
            return;
        }
        try {
            const res = await fetch('/api/presets', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(rawPreset)
            });
            const data = await readJsonSafe(res);
            if (!res.ok || !data.preset) {
                byId('eq-status').textContent = `Save failed: ${String(data.error ?? `HTTP ${res.status}`)}`;
                return;
            }
            const preset = data.preset;
            state.presets.push(preset);
            state.activePresetId = preset.id;
            input.value = '';
            renderPresetSelect();
            byId('eq-status').textContent = `Saved preset "${preset.name}".`;
        }
        catch {
            byId('eq-status').textContent = 'Could not reach backend.';
        }
    });
    byId('btn-delete-preset').addEventListener('click', async () => {
        const id = state.activePresetId;
        if (!id.startsWith('custom-'))
            return;
        if (!state.backendOnline) {
            const nextCustom = readLocalArray(LS_PRESETS_KEY).filter((p) => p.id !== id);
            if (!writeLocalArray(LS_PRESETS_KEY, nextCustom)) {
                byId('eq-status').textContent = 'Delete failed. Browser storage is unavailable.';
                return;
            }
            state.presets = state.presets.filter((p) => p.id !== id);
            state.activePresetId = 'balanced-reference';
            renderPresetSelect();
            loadPresetById(state.activePresetId);
            byId('eq-status').textContent = 'Custom preset deleted from browser storage.';
            return;
        }
        try {
            const res = await fetch(`/api/presets/${encodeURIComponent(id)}`, { method: 'DELETE' });
            if (!res.ok) {
                const data = await readJsonSafe(res);
                byId('eq-status').textContent = `Delete failed: ${String(data.error ?? `HTTP ${res.status}`)}`;
                return;
            }
            state.presets = state.presets.filter((p) => p.id !== id);
            state.activePresetId = 'balanced-reference';
            renderPresetSelect();
            loadPresetById(state.activePresetId);
            byId('eq-status').textContent = 'Custom preset deleted.';
        }
        catch {
            byId('eq-status').textContent = 'Could not reach backend.';
        }
    });
    byId('history-filter').addEventListener('change', () => renderHistory());
    byId('btn-clear-history').addEventListener('click', async () => {
        if (!state.backendOnline) {
            if (!writeLocalArray(LS_HISTORY_KEY, [])) {
                byId('history-status').textContent = 'Could not clear browser history.';
                return;
            }
            byId('history-status').textContent = 'Diagnostic history cleared.';
            state.history = [];
            renderHistory();
            return;
        }
        try {
            const res = await fetch('/api/diagnostics/history', { method: 'DELETE' });
            if (!res.ok) {
                const data = await readJsonSafe(res);
                byId('history-status').textContent = `Clear history failed: ${String(data.error ?? `HTTP ${res.status}`)}`;
                return;
            }
            state.historyReqId++;
            state.history = [];
            renderHistory();
            byId('history-status').textContent = 'Diagnostic history cleared.';
        }
        catch {
            byId('history-status').textContent = 'Could not reach server to clear history.';
        }
    });
    window.addEventListener('resize', () => {
        if (state.activeView === 'customize')
            drawViewport();
    });
    window.addEventListener('pagehide', (event) => {
        stopAcousticTest();
        stopSpectrumLoop();
        if (event.persisted)
            return;
        if (state.fileObjectUrl)
            URL.revokeObjectURL(state.fileObjectUrl);
        if (state.audioCtx)
            void state.audioCtx.close();
    });
    navigator.mediaDevices?.addEventListener?.('devicechange', () => {
        void detectAndDiagnose();
    });
}
const listening = setupListening(ensureAudioGraph, () => {
    stopAcousticTest();
    byId('audio-player').pause();
});
wireEvents();
renderEqSliders();
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => { });
}
void initBackend().then(loadHistory).then(() => detectAndDiagnose());
