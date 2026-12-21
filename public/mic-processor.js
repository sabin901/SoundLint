// Same-origin AudioWorkletProcessor for zero-drop sample-accurate mic metrics (CSP script-src 'self' safe).
class MicCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.active = Boolean(options?.processorOptions?.active);
    this.alive = true;
    this.resetStats();

    this.port.onmessage = (event) => {
      const cmd = event.data?.cmd;
      if (cmd === 'reset') {
        this.resetStats();
        this.active = true;
      } else if (cmd === 'flush') {
        this.active = false;
        this.port.postMessage(this.buildStats());
      } else if (cmd === 'dispose') {
        this.active = false;
        this.alive = false;
      }
    };
  }

  resetStats() {
    this.channels = [];
  }

  ensureChannel(ch) {
    if (!this.channels[ch]) {
      this.channels[ch] = {
        sampleCount: 0,
        sum: 0,
        sumSq: 0,
        clipCount: 0,
        glitchCount: 0,
        prev1: 0,
        prev2: 0,
        hist: 0
      };
    }
    return this.channels[ch];
  }

  buildStats() {
    // Report the worst single channel so stereo mics don't double-count clips/glitches or dilute one-sided faults.
    let bestRms = -1;
    let selected = null;
    let maxClips = 0;
    let maxGlitches = 0;
    for (const c of this.channels) {
      if (!c || c.sampleCount === 0) continue;
      const rms = Math.sqrt(c.sumSq / c.sampleCount);
      if (rms > bestRms) {
        bestRms = rms;
        selected = c;
      }
      if (c.clipCount > maxClips) maxClips = c.clipCount;
      if (c.glitchCount > maxGlitches) maxGlitches = c.glitchCount;
    }
    if (!selected) {
      return { type: 'stats', sampleCount: 0, sum: 0, sumSq: 0, clipCount: 0, glitchCount: 0 };
    }
    return {
      type: 'stats',
      sampleCount: selected.sampleCount,
      sum: selected.sum,
      sumSq: selected.sumSq,
      clipCount: maxClips,
      glitchCount: maxGlitches
    };
  }

  process(inputs) {
    if (!this.alive) return false;
    if (!this.active) return true;
    const channels = inputs[0];
    if (!channels || channels.length === 0) return true;

    for (let ch = 0; ch < channels.length; ch++) {
      const channel = channels[ch];
      if (!channel) continue;
      const st = this.ensureChannel(ch);

      for (let i = 0; i < channel.length; i++) {
        const s = channel[i];
        if (!Number.isFinite(s)) {
          st.hist = 0;
          continue;
        }
        st.sampleCount++;
        st.sum += s;
        st.sumSq += s * s;
        if (Math.abs(s) >= 0.99) st.clipCount++;
        // Second-difference impulse detector: ignores normal low-frequency slopes while catching clicks & dropouts.
        if (st.hist >= 2 && Math.abs(s - 2 * st.prev1 + st.prev2) >= 0.75) st.glitchCount++;
        st.prev2 = st.prev1;
        st.prev1 = s;
        st.hist = st.hist < 2 ? st.hist + 1 : 2;
      }
    }
    return true;
  }
}

registerProcessor('mic-capture', MicCaptureProcessor);
