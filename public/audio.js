// SoundLint Web Audio 10-band EQ graph, true L/R balance, transparent bypass, viewport, tab capture, and acoustic tests.
import { byId, dbToLinear, formatBalance, formatFreq, setPill, state } from './state.js';
function setTestStatus(text) {
    byId('test-status').textContent = text;
    const eqStatus = document.getElementById('eq-test-status');
    if (eqStatus)
        eqStatus.textContent = text;
}
// --- Web Audio Engine ---
export function ensureAudioGraph() {
    if (!state.audioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx)
            throw new Error('Web Audio API is unavailable in this browser.');
        const ctx = new AudioCtx();
        try {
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
            const curveFilters = state.eqBands.map(makeFilter);
            // Force speaker-style upmix so mono sources duplicate to L+R before discrete ChannelSplitterNode(2).
            const stereoBus = ctx.createGain();
            stereoBus.channelCount = 2;
            stereoBus.channelCountMode = 'explicit';
            stereoBus.channelInterpretation = 'speakers';
            // True L/R balance (ChannelSplitter -> separate L/R gains -> ChannelMerger).
            // Unlike StereoPannerNode on stereo input, this attenuates without cross-mixing the opposite ear.
            const splitter = ctx.createChannelSplitter(2);
            const balL = ctx.createGain();
            const balR = ctx.createGain();
            const merger = ctx.createChannelMerger(2);
            const limiter = ctx.createDynamicsCompressor();
            limiter.threshold.value = -1.0;
            limiter.knee.value = 6.0;
            limiter.ratio.value = 12.0;
            limiter.attack.value = 0.003;
            limiter.release.value = 0.1;
            // Parallel crossfaded paths allow click-free EQ/limiter bypass with zero lookahead when bypassed.
            const eqPathGain = ctx.createGain();
            const bypassPathGain = ctx.createGain();
            eqPathGain.gain.value = state.eqEnabled ? 1 : 0;
            bypassPathGain.gain.value = state.eqEnabled ? 0 : 1;
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 2048;
            analyser.smoothingTimeConstant = 0.78;
            let node = preamp;
            for (const f of filters) {
                node.connect(f);
                node = f;
            }
            node.connect(stereoBus);
            stereoBus.connect(splitter);
            splitter.connect(balL, 0);
            splitter.connect(balR, 1);
            balL.connect(merger, 0, 0);
            balR.connect(merger, 0, 1);
            merger.connect(limiter);
            limiter.connect(eqPathGain);
            eqPathGain.connect(analyser);
            merger.connect(bypassPathGain);
            bypassPathGain.connect(analyser);
            analyser.connect(ctx.destination);
            const player = byId('audio-player');
            const mediaSource = ctx.createMediaElementSource(player);
            mediaSource.connect(preamp);
            state.audioCtx = ctx;
            state.preampNode = preamp;
            state.filters = filters;
            state.curveFilters = curveFilters;
            state.balanceLeftNode = balL;
            state.balanceRightNode = balR;
            state.balanceMergerNode = merger;
            state.limiterNode = limiter;
            state.eqPathGain = eqPathGain;
            state.bypassPathGain = bypassPathGain;
            state.analyserNode = analyser;
            state.mediaSourceNode = mediaSource;
        }
        catch (err) {
            void ctx.close().catch(() => { });
            throw err;
        }
    }
    if (state.audioCtx.state === 'suspended') {
        void state.audioCtx.resume();
    }
    applyEqToGraph();
    return state.audioCtx;
}
export function applyEqToGraph() {
    const active = state.eqEnabled;
    if (state.audioCtx &&
        state.preampNode &&
        state.balanceLeftNode &&
        state.balanceRightNode &&
        state.eqPathGain &&
        state.bypassPathGain) {
        const now = state.audioCtx.currentTime;
        state.preampNode.gain.setTargetAtTime(active ? dbToLinear(state.preampDb) : 1.0, now, 0.02);
        state.filters.forEach((f, idx) => {
            const gain = active ? (state.gainsDb[idx] ?? 0) : 0;
            f.gain.setTargetAtTime(gain, now, 0.02);
            state.curveFilters[idx].gain.value = gain;
        });
        // Keep L/R balance active in both EQ and bypass modes so channel compensation and reference tones match the slider.
        const leftGain = state.balance > 0 ? Math.max(0, 1 - state.balance) : 1;
        const rightGain = state.balance < 0 ? Math.max(0, 1 + state.balance) : 1;
        state.balanceLeftNode.gain.setTargetAtTime(leftGain, now, 0.02);
        state.balanceRightNode.gain.setTargetAtTime(rightGain, now, 0.02);
        // Crossfade the limiter while the filters return to flat. Both paths keep the chosen balance.
        state.eqPathGain.gain.setTargetAtTime(active ? 1 : 0, now, 0.008);
        state.bypassPathGain.gain.setTargetAtTime(active ? 0 : 1, now, 0.008);
    }
    setPill(byId('viewport-mode-pill'), active ? 'EQ enabled' : 'Bypassed', active ? 'ok' : 'warn');
    byId('btn-eq-toggle').setAttribute('aria-pressed', String(active));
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
export function drawViewport(showSpectrum = true) {
    const canvas = byId('spectrum-canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx)
        return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0)
        return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(180, Math.round(rect.width));
    const h = Math.max(160, Math.round(rect.height));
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
    ctx.lineWidth = 1;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const db of [-12, -6, 0, 6, 12]) {
        const y = yForDb(db);
        ctx.strokeStyle = db === 0 ? '#3b4252' : '#1b1f27';
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
        ctx.fillStyle = db === 0 ? '#d8dee9' : '#9ca3af';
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
        ctx.fillStyle = '#9ca3af';
        ctx.fillText(formatFreq(f), x, h - padB + 6);
    }
    if (showSpectrum && state.analyserNode && state.audioCtx && state.audioCtx.state === 'running') {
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
    ctx.strokeStyle = state.eqEnabled ? '#6ce0c4' : '#9ca3af';
    ctx.lineWidth = 2;
    ctx.stroke();
    const zeroY = yForDb(0);
    ctx.lineTo(w - padR, zeroY);
    ctx.lineTo(padL, zeroY);
    ctx.closePath();
    ctx.fillStyle = state.eqEnabled ? 'rgba(72, 211, 181, 0.12)' : 'rgba(156, 163, 175, 0.08)';
    ctx.fill();
}
export function stopSpectrumLoop() {
    if (state.spectrumRaf !== null) {
        cancelAnimationFrame(state.spectrumRaf);
        state.spectrumRaf = null;
    }
    if (state.activeView === 'customize')
        drawViewport(false);
}
export function syncSpectrumLoopState() {
    const player = byId('audio-player');
    const shouldAnimate = state.activeView === 'customize' && (state.activeTestStop !== null || !player.paused);
    if (shouldAnimate && state.spectrumRaf === null) {
        const tick = () => {
            drawViewport(true);
            state.spectrumRaf = requestAnimationFrame(tick);
        };
        state.spectrumRaf = requestAnimationFrame(tick);
    }
    else if (!shouldAnimate) {
        stopSpectrumLoop();
    }
}
// --- Acoustic Tests (full node cleanup, fade envelopes, non-overlapping playback) ---
export function stopAcousticTest() {
    const stop = state.activeTestStop;
    state.activeTestStop = null;
    if (stop)
        stop();
    setTestStatus('Ready');
    syncSpectrumLoopState();
}
export function startTimedTest(label, nodes, stopSource, durationMs) {
    setTestStatus(label);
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
function pausePlayerForTest() {
    byId('audio-player').pause();
}
function scheduleFade(gainParam, now, level, durationSec) {
    gainParam.setValueAtTime(0, now);
    gainParam.linearRampToValueAtTime(level, now + 0.015);
    if (durationSec !== undefined && durationSec > 0.06) {
        gainParam.setValueAtTime(level, now + durationSec - 0.025);
        gainParam.linearRampToValueAtTime(0, now + durationSec);
    }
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
        if (stream.getTracks().some(t => t.readyState === 'ended')) {
            release();
            return;
        }
        // Chrome requires video to start tab capture. Do not process or store frames.
        video.enabled = false;
        const source = ctx.createMediaStreamSource(stream);
        stopAcousticTest();
        pausePlayerForTest();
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
    pausePlayerForTest();
    const ctx = ensureAudioGraph();
    const now = ctx.currentTime;
    const dur = 2.4;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    osc.type = 'sine';
    osc.frequency.value = side === 'left' ? 440 : 523.25;
    scheduleFade(gain.gain, now, 0.14, dur);
    pan.pan.value = side === 'left' ? -1 : 1;
    osc.connect(gain);
    gain.connect(pan);
    pan.connect(state.analyserNode);
    osc.start(now);
    osc.stop(now + dur + 0.02);
    startTimedTest(`Playing ${side.toUpperCase()} channel`, [osc, gain, pan], () => osc.stop(), dur * 1000 + 60);
}
export function runPhaseTest() {
    stopAcousticTest();
    pausePlayerForTest();
    const ctx = ensureAudioGraph();
    const now = ctx.currentTime;
    const dur = 4.2;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const merger = ctx.createChannelMerger(2);
    const inv = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 180;
    scheduleFade(gain.gain, now, 0.12, dur);
    inv.gain.setValueAtTime(1, now);
    // Smooth polarity ramp prevents a step click from sounding like static.
    inv.gain.linearRampToValueAtTime(1, now + 1.98);
    inv.gain.linearRampToValueAtTime(-1, now + 2.02);
    osc.connect(gain);
    gain.connect(merger, 0, 0);
    gain.connect(inv);
    inv.connect(merger, 0, 1);
    merger.connect(state.analyserNode);
    osc.start(now);
    osc.stop(now + dur + 0.02);
    const flipTimer = window.setTimeout(() => {
        setTestStatus('Out-of-phase (wide/hollow)');
    }, 2000);
    startTimedTest('In-phase (centered)', [osc, gain, inv, merger], () => {
        window.clearTimeout(flipTimer);
        osc.stop();
    }, dur * 1000 + 60);
}
export function runSweepTest() {
    stopAcousticTest();
    pausePlayerForTest();
    const ctx = ensureAudioGraph();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const now = ctx.currentTime;
    const dur = 8;
    osc.frequency.setValueAtTime(20, now);
    osc.frequency.exponentialRampToValueAtTime(18000, now + dur);
    scheduleFade(gain.gain, now, 0.08, dur);
    osc.connect(gain);
    gain.connect(state.preampNode);
    osc.start(now);
    osc.stop(now + dur + 0.02);
    startTimedTest('Sweeping 20 Hz → 18 kHz…', [osc, gain], () => {
        try {
            osc.stop();
        }
        catch { /* scheduled stop already elapsed */ }
    }, dur * 1000 + 100);
}
export function runPinkNoise() {
    stopAcousticTest();
    pausePlayerForTest();
    const ctx = ensureAudioGraph();
    const bufferSize = ctx.sampleRate * 2;
    const xfade = Math.min(2048, Math.floor(bufferSize / 16));
    const totalLen = bufferSize + xfade;
    const buffer = ctx.createBuffer(2, bufferSize, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
        const raw = new Float32Array(totalLen);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < totalLen; i++) {
            const white = Math.random() * 2 - 1;
            b0 = 0.99886 * b0 + white * 0.0555179;
            b1 = 0.99332 * b1 + white * 0.0750759;
            b2 = 0.96900 * b2 + white * 0.1538520;
            b3 = 0.86650 * b3 + white * 0.3104856;
            b4 = 0.55000 * b4 + white * 0.5329522;
            b5 = -0.7616 * b5 - white * 0.0168980;
            raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04;
            b6 = white * 0.115926;
        }
        const out = buffer.getChannelData(ch);
        out.set(raw.subarray(0, bufferSize));
        // Equal-power crossfade extra tail into head so wrap from sample bufferSize-1 to 0 is seamless.
        for (let i = 0; i < xfade; i++) {
            const theta = (i / xfade) * (Math.PI / 2);
            out[i] = raw[bufferSize + i] * Math.cos(theta) + raw[i] * Math.sin(theta);
        }
    }
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    scheduleFade(gain.gain, ctx.currentTime, 1);
    src.buffer = buffer;
    src.loop = true;
    src.connect(gain);
    gain.connect(state.preampNode);
    src.start();
    startTimedTest('Pink noise playing', [src, gain], () => src.stop());
}
export function runBalanceRefTone() {
    stopAcousticTest();
    pausePlayerForTest();
    const ctx = ensureAudioGraph();
    const now = ctx.currentTime;
    const dur = 5.2;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    // Route via splitter/gains so Left/Right alternation obeys the true L/R balance control.
    const leftG = ctx.createGain();
    const rightG = ctx.createGain();
    const merger = ctx.createChannelMerger(2);
    osc.type = 'sine';
    osc.frequency.value = 1000;
    scheduleFade(gain.gain, now, 0.1, dur);
    leftG.gain.value = 1;
    rightG.gain.value = 0;
    osc.connect(gain);
    gain.connect(leftG);
    gain.connect(rightG);
    leftG.connect(merger, 0, 0);
    rightG.connect(merger, 0, 1);
    merger.connect(state.preampNode);
    osc.start(now);
    osc.stop(now + dur + 0.02);
    let side = -1;
    const flip = window.setInterval(() => {
        side = side === -1 ? 1 : -1;
        const t = ctx.currentTime;
        leftG.gain.setTargetAtTime(side === -1 ? 1 : 0, t, 0.01);
        rightG.gain.setTargetAtTime(side === 1 ? 1 : 0, t, 0.01);
    }, 650);
    startTimedTest('Alternating L/R 1 kHz reference (follows balance slider)', [osc, gain, leftG, rightG, merger], () => {
        window.clearInterval(flip);
        osc.stop();
    }, dur * 1000 + 80);
}
export function nudgeBalance(delta) {
    const next = delta === 0 ? 0 : Math.max(-1, Math.min(1, Math.round((state.balance + delta) * 100) / 100));
    state.balance = Object.is(next, -0) ? 0 : next;
    byId('balance-slider').value = String(state.balance);
    byId('balance-val').textContent = formatBalance(state.balance);
    applyEqToGraph();
}
