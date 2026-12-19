class IAMasterCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    // Recorded messages use 128 ms blocks; the voice conversation uses 32 ms frames for speech detection.
    this.buffer = new Float32Array(options.processorOptions.frame ?? 2048);
    this.offset = 0;
    this.count = 0;
    this.limit = options.processorOptions.maxSamples ?? Infinity;
    this.stopped = false;
    this.port.onmessage = ({ data }) => { if (data === 'stop') this.finish(); };
  }
  flush() {
    if (!this.offset) return;
    const samples = this.buffer.slice(0, this.offset);
    let peak = 0;
    for (const value of samples) peak = Math.max(peak, Math.abs(value));
    this.port.postMessage({ type: 'samples', samples, peak }, [samples.buffer]);
    this.offset = 0;
  }
  finish() {
    if (this.stopped) return;
    this.stopped = true;
    this.flush();
    this.port.postMessage({ type: 'stopped' });
  }
  process(inputs) {
    if (this.stopped) return false;
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (const value of input) {
      if (this.count >= this.limit) { this.finish(); return false; }
      this.buffer[this.offset++] = value;
      this.count++;
      if (this.offset === this.buffer.length) this.flush();
    }
    return true;
  }
}
registerProcessor('iamaster-capture', IAMasterCapture);
