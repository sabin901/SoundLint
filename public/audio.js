// SoundLint Web Audio 10-band EQ graph, spectrum viewport, tab capture, and acoustic tests.
import { byId, dbToLinear, formatBalance, formatFreq, setPill, state } from './state.js';
// --- Web Audio Engine ---
export function ensureAudioGraph() {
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
export function applyEqToGraph() {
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
export function computeCurveDb(freqs) {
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
export function drawViewport() {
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
export function stopSpectrumLoop() {
    if (state.spectrumRaf !== null) {
        cancelAnimationFrame(state.spectrumRaf);
        state.spectrumRaf = null;
    }
}
export function syncSpectrumLoopState() {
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
export function stopAcousticTest() {
    if (state.activeTestStop) {
        state.activeTestStop();
        state.activeTestStop = null;
    }
    byId('test-status').textContent = 'Ready';
    syncSpectrumLoopState();
}
export function startTimedTest(label, nodes, stopSource, durationMs) {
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
export async function connectMusicTab() {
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
export function runChannelTone(side) {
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
export function runPhaseTest() {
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
export function runSweepTest() {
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
export function runPinkNoise() {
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
export function runBalanceRefTone() {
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
export function nudgeBalance(delta) {
    const next = delta === 0 ? 0 : Math.max(-1, Math.min(1, Math.round((state.balance + delta) * 100) / 100));
    state.balance = Object.is(next, -0) ? 0 : next;
    byId('balance-slider').value = String(state.balance);
    byId('balance-val').textContent = formatBalance(state.balance);
    applyEqToGraph();
}
