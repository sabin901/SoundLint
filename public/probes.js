// Live microphone capture (AudioWorklet with AnalyserNode fallback) and audio clock drift probe.
import { ensureAudioGraph } from './audio.js';
import { state } from './state.js';
const workletLoads = new WeakMap();
function ensureMicWorklet(ctx) {
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined')
        return Promise.resolve(false);
    const existing = workletLoads.get(ctx);
    if (existing)
        return existing;
    const load = ctx.audioWorklet.addModule('/mic-processor.js').then(() => true, () => {
        workletLoads.delete(ctx);
        return false;
    });
    workletLoads.set(ctx, load);
    return load;
}
function flushWorklet(node) {
    return new Promise((resolve) => {
        const timer = window.setTimeout(() => {
            node.port.onmessage = null;
            resolve(null);
        }, 300);
        node.port.onmessage = (event) => {
            if (event.data?.type === 'stats') {
                window.clearTimeout(timer);
                node.port.onmessage = null;
                resolve(event.data);
            }
        };
        try {
            node.port.postMessage({ cmd: 'flush' });
        }
        catch {
            window.clearTimeout(timer);
            node.port.onmessage = null;
            resolve(null);
        }
    });
}
// --- Live Mic Circuit Probe: BT warmup + AudioWorklet zero-drop stats + FFT hum & whistle ---
export async function measureMicArtifacts(stream) {
    const ctx = ensureAudioGraph();
    let src = null;
    let analyser = null;
    let workletNode = null;
    let silentGain = null;
    let workletFailed = false;
    try {
        src = ctx.createMediaStreamSource(stream);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 4096;
        analyser.smoothingTimeConstant = 0;
        src.connect(analyser);
        const useWorklet = await ensureMicWorklet(ctx);
        if (useWorklet) {
            try {
                workletNode = new AudioWorkletNode(ctx, 'mic-capture', {
                    numberOfInputs: 1,
                    numberOfOutputs: 1,
                    outputChannelCount: [1]
                });
                workletNode.onprocessorerror = () => { workletFailed = true; };
                // Route through a muted gain node so Chrome pulls process() without speaker output.
                silentGain = ctx.createGain();
                silentGain.gain.value = 0;
                src.connect(workletNode);
                workletNode.connect(silentGain);
                silentGain.connect(ctx.destination);
            }
            catch {
                if (workletNode) {
                    try {
                        workletNode.onprocessorerror = null;
                    }
                    catch { /* ignore */ }
                    try {
                        workletNode.port.postMessage({ cmd: 'dispose' });
                    }
                    catch { /* ignore */ }
                    try {
                        workletNode.disconnect();
                    }
                    catch { /* ignore */ }
                    try {
                        workletNode.port.close();
                    }
                    catch { /* ignore */ }
                }
                try {
                    silentGain?.disconnect();
                }
                catch { /* ignore */ }
                workletNode = null;
                silentGain = null;
            }
        }
        const timeBuf = new Float32Array(analyser.fftSize);
        const freqBuf = new Float32Array(analyser.frequencyBinCount);
        const frameMs = Math.ceil((1000 * analyser.fftSize) / ctx.sampleRate);
        // Wait briefly (up to ~600 ms) for Bluetooth HFP mic path to wake up before sampling.
        for (let w = 0; w < 6; w++) {
            await new Promise((r) => window.setTimeout(r, 100));
            analyser.getFloatTimeDomainData(timeBuf);
            let sq = 0;
            for (let i = 0; i < timeBuf.length; i++)
                sq += timeBuf[i] * timeBuf[i];
            if (Math.sqrt(sq / timeBuf.length) > 1e-5)
                break;
        }
        if (workletNode && !workletFailed) {
            try {
                workletNode.port.postMessage({ cmd: 'reset' });
            }
            catch {
                workletFailed = true;
            }
        }
        const frames = 8;
        let totalSamples = 0;
        let totalSum = 0;
        let totalRmsSq = 0;
        let totalClips = 0;
        let maxHumDb = -120;
        let maxWhistleDb = 0;
        let whistleHz = 0;
        const nyquist = ctx.sampleRate / 2;
        for (let frame = 0; frame < frames; frame++) {
            await new Promise((r) => window.setTimeout(r, frameMs));
            analyser.getFloatTimeDomainData(timeBuf);
            analyser.getFloatFrequencyData(freqBuf);
            for (let i = 0; i < timeBuf.length; i++) {
                const s = timeBuf[i];
                totalSamples++;
                totalSum += s;
                totalRmsSq += s * s;
                if (Math.abs(s) >= 0.99)
                    totalClips++;
            }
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
        const workletStats = workletNode && !workletFailed ? await flushWorklet(workletNode) : null;
        if (workletStats && workletStats.sampleCount > 0) {
            const avgRms = Math.sqrt(workletStats.sumSq / workletStats.sampleCount);
            return {
                micNoiseFloorDb: Math.max(-100, Math.min(0, 20 * Math.log10(Math.max(avgRms, 1e-5)))),
                micDcOffset: Math.abs(workletStats.sum / workletStats.sampleCount),
                micHumDb: maxHumDb,
                micClipCount: workletStats.clipCount,
                micWhistleDb: maxWhistleDb,
                micWhistleHz: whistleHz,
                micGlitchCount: workletStats.glitchCount,
                micCaptureMode: 'worklet'
            };
        }
        const safeCount = Math.max(1, totalSamples);
        const avgRms = Math.sqrt(totalRmsSq / safeCount);
        return {
            micNoiseFloorDb: Math.max(-100, Math.min(0, 20 * Math.log10(Math.max(avgRms, 1e-5)))),
            micDcOffset: Math.abs(totalSum / safeCount),
            micHumDb: maxHumDb,
            micClipCount: totalClips,
            micWhistleDb: maxWhistleDb,
            micWhistleHz: whistleHz,
            micGlitchCount: null,
            micCaptureMode: 'analyser'
        };
    }
    finally {
        if (workletNode) {
            try {
                workletNode.onprocessorerror = null;
            }
            catch { /* ignore */ }
            try {
                workletNode.port.postMessage({ cmd: 'dispose' });
            }
            catch { /* ignore */ }
            try {
                workletNode.disconnect();
            }
            catch { /* ignore */ }
            try {
                workletNode.port.close();
            }
            catch { /* ignore */ }
        }
        try {
            silentGain?.disconnect();
        }
        catch { /* ignore */ }
        try {
            src?.disconnect();
        }
        catch { /* ignore */ }
        try {
            analyser?.disconnect();
        }
        catch { /* ignore */ }
    }
}
// --- Audio Clock Drift / Jitter Probe ---
export async function measureClockJitter() {
    // Let the render thread start. Discard a transient spike unless it repeats.
    await new Promise((resolve) => window.setTimeout(resolve, 200));
    const first = await sampleClock();
    if (first === null || first <= 25)
        return first;
    const repeat = await sampleClock();
    return repeat;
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
