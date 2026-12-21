// Same-origin AudioWorkletProcessor for zero-drop sample-accurate mic metrics (CSP script-src 'self' safe).
class MicCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = false;
    this.alive = true;
    this.resetStats();

    this.port.onmessage = (event) => {
      const cmd = event.data?.cmd;
      if (cmd === 'reset') {
        this.resetStats();
        this.active = true;
      } else if (cmd === 'flush') {
        this.active = false;
        this.port.postMessage({
          type: 'stats',
          sampleCount: this.sampleCount,
          sum: this.sum,
          sumSq: this.sumSq,
          clipCount: this.clipCount,
          glitchCount: this.glitchCount
        });
      } else if (cmd === 'dispose') {
        this.active = false;
        this.alive = false;
      }
    };
  }

  resetStats() {
    this.sampleCount = 0;
    this.sum = 0;
    this.sumSq = 0;
    this.clipCount = 0;
    this.glitchCount = 0;
    this.prev1 = [];
    this.prev2 = [];
    this.histLen = [];
  }

  process(inputs) {
    if (!this.alive) return false;
    if (!this.active) return true;
    const channels = inputs[0];
    if (!channels || channels.length === 0) return true;

    for (let ch = 0; ch < channels.length; ch++) {
      const channel = channels[ch];
      if (!channel) continue;
      let hist = this.histLen[ch] ?? 0;
      let p1 = this.prev1[ch] ?? 0;
      let p2 = this.prev2[ch] ?? 0;

      for (let i = 0; i < channel.length; i++) {
        const s = channel[i];
        if (!Number.isFinite(s)) {
          hist = 0;
          continue;
        }
        if (ch === 0) {
          this.sampleCount++;
          this.sum += s;
          this.sumSq += s * s;
        }
        if (Math.abs(s) >= 0.99) this.clipCount++;
        // Second-difference impulse detector: ignores normal voice/low-frequency slopes while catching clicks & dropouts.
        if (hist >= 2 && Math.abs(s - 2 * p1 + p2) >= 0.75) this.glitchCount++;
        p2 = p1;
        p1 = s;
        hist = hist < 2 ? hist + 1 : 2;
      }

      this.prev1[ch] = p1;
      this.prev2[ch] = p2;
      this.histLen[ch] = hist;
    }
    return true;
  }
}

registerProcessor('mic-capture', MicCaptureProcessor);
