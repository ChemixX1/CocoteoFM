/**
 * AudioWorklet source for vinyl-style playback.
 *
 * Unlike AudioBufferSourceNode, this plays the loaded buffer at an
 * arbitrary *signed* rate with linear interpolation, so the platter can
 * drag the audio backward (scratching), hold it still (silence), and
 * release back to normal speed with a short motor-like ramp.
 */

let url: string | null = null

export function getVinylWorkletUrl(): string {
  if (!url) {
    url = URL.createObjectURL(new Blob([PROCESSOR_SOURCE], { type: "application/javascript" }))
  }
  return url
}

const PROCESSOR_SOURCE = /* js */ `
class VinylPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.channels = null;     // Float32Array per channel
    this.length = 0;          // frames in the buffer
    this.bufferRate = sampleRate;
    this.pos = 0;             // playhead in buffer frames (float)
    this.playing = false;
    this.scratching = false;
    this.pitchRate = 1;       // rate from the pitch fader
    this.scratchRate = 0;     // signed rate from the platter
    this.rate = 0;            // smoothed actual rate
    this.loop = null;         // { s, e } in buffer frames
    this.slipMode = false;
    this.ghost = 0;           // slip ghost playhead (buffer frames)
    this.endedSent = false;
    this.restPosted = false;
    this.postCounter = 0;
    this.handoffPending = false;
    this.handoffRefPos = 0;
    this.handoffRefFrame = -1;
    this.port.onmessage = (e) => this.onMessage(e.data);
  }

  // While slip is armed, the ghost keeps running at play speed through
  // scratches and loops; releasing the disturbance snaps back to it.
  slipEngaged() {
    return this.slipMode && this.playing && (this.scratching || this.loop);
  }

  slipRelease() {
    if (this.slipMode && this.playing) {
      this.pos = Math.max(0, Math.min(this.ghost, this.length - 1));
    }
  }

  onMessage(d) {
    switch (d.t) {
      case "load":
      case "clear":
        this.revision = d.revision;
        this.channels = d.channels ? d.channels.map((b) => new Float32Array(b)) : null;
        this.length = d.length ?? 0;
        this.bufferRate = d.rate ?? sampleRate;
        this.pos = 0;
        this.ghost = 0;
        this.playing = false;
        this.scratching = false;
        this.rate = 0;
        this.scratchRate = 0;
        this.loop = null;
        this.endedSent = false;
        this.restPosted = false;
        this.handoffPending = false;
        break;
      case "handoff":
        this.revision = d.revision;
        this.channels = d.channels ? d.channels.map((b) => new Float32Array(b)) : null;
        this.length = d.length ?? 0;
        this.bufferRate = d.rate ?? sampleRate;
        this.pitchRate = d.pitchRate ?? 1;
        this.rate = this.pitchRate;
        this.playing = true;
        this.scratching = false;
        this.scratchRate = 0;
        this.loop = null;
        this.slipMode = false;
        this.endedSent = false;
        this.restPosted = false;
        this.handoffRefPos = d.refPos ?? 0;
        this.handoffRefFrame = typeof d.refFrame === "number" ? d.refFrame : -1;
        this.handoffPending = true;
        break;
      case "play":
        this.playing = true;
        this.pitchRate = d.rate;
        this.endedSent = false;
        break;
      case "pause":
        this.playing = false;
        break;
      case "rate":
        this.pitchRate = d.rate;
        break;
      case "seek":
        this.pos = Math.max(0, Math.min(d.s * this.bufferRate, this.length - 1));
        this.endedSent = false;
        this.restPosted = false;
        break;
      case "scratchOn":
        this.scratching = true;
        this.scratchRate = 0;
        break;
      case "scratchRate":
        this.scratchRate = d.rate;
        break;
      case "scratchOff": {
        const wasEngaged = this.slipEngaged();
        this.scratching = false;
        if (wasEngaged && !this.slipEngaged()) this.slipRelease();
        this.endedSent = false;
        break;
      }
      case "loop": {
        const wasEngaged = this.slipEngaged();
        this.loop = d.loop
          ? { s: d.loop.start * this.bufferRate, e: d.loop.end * this.bufferRate }
          : null;
        if (wasEngaged && !this.slipEngaged()) this.slipRelease();
        break;
      }
      case "slip":
        this.slipMode = d.on;
        if (!d.on) this.ghost = this.pos;
        break;
      case "shift":
        // Atomic playhead nudge (seconds) for beat/bar phase alignment.
        this.pos = Math.max(0, Math.min(this.pos + d.s * this.bufferRate, this.length - 1));
        break;
    }
  }

  postPosition(force = false, framesAdvanced = 0) {
    if (force || ++this.postCounter >= 8) {
      this.postCounter = 0;
      const clampedPos = Math.max(0, Math.min(this.pos, this.length - 1));
      const s = clampedPos / this.bufferRate;
      // currentFrame + framesAdvanced stamps the exact audio-thread sample
      // matching this.pos so two decks align and hand off with zero phase offset.
      this.port.postMessage({
        t: "pos",
        revision: this.revision,
        s,
        rawPos: clampedPos,
        f: currentFrame + framesAdvanced,
      });
    }
  }

  process(inputs, outputs) {
    if (!this.channels || this.length === 0) return true;

    if (this.handoffPending) {
      this.handoffPending = false;
      if (this.handoffRefFrame >= 0) {
        const elapsedFrames = Math.max(0, currentFrame - this.handoffRefFrame);
        const stepPerFrame = (this.pitchRate * this.bufferRate) / sampleRate;
        this.pos = Math.max(
          0,
          Math.min(this.handoffRefPos + elapsedFrames * stepPerFrame, this.length - 1)
        );
      } else {
        this.pos = Math.max(0, Math.min(this.handoffRefPos, this.length - 1));
      }
      this.ghost = this.pos;
      this.postPosition(true, 0);
    }

    // Smooth the rate toward its target: snappy while scratching, a short
    // motor-style ramp for play/pause/release.
    const target = this.scratching ? this.scratchRate : this.playing ? this.pitchRate : 0;
    const k = this.scratching ? 0.55 : 0.18;
    this.rate += (target - this.rate) * k;
    if (target === 0 && Math.abs(this.rate) < 0.0005) this.rate = 0;

    const quantum = outputs[0][0].length;
    // The slip ghost runs at undisturbed play speed; otherwise it shadows
    // the real playhead so engaging slip is always seamless.
    if (this.slipEngaged()) {
      this.ghost += (this.pitchRate * this.bufferRate * quantum) / sampleRate;
      if (this.ghost > this.length - 1) this.ghost = this.length - 1;
    } else {
      this.ghost = this.pos;
    }

    if (this.rate === 0) {
      // Held still / stopped: silence (outputs are pre-zeroed). Avoid spamming postMessage while idle.
      if (!this.restPosted) {
        this.restPosted = true;
        this.postPosition(true);
      }
      return true;
    }
    this.restPosted = false;

    const out = outputs[0];
    const frames = out[0].length;
    const nch = out.length;
    const step = (this.rate * this.bufferRate) / sampleRate;

    for (let i = 0; i < frames; i++) {
      if (this.loop && step > 0 && this.pos >= this.loop.e) {
        this.pos = this.loop.s + (this.pos - this.loop.e);
      }
      if (this.pos < 0) this.pos = 0;
      if (this.pos > this.length - 1) this.pos = this.length - 1;
      const i0 = this.pos | 0;
      const i1 = i0 + 1 < this.length ? i0 + 1 : i0;
      const frac = this.pos - i0;
      for (let c = 0; c < nch; c++) {
        const data = this.channels[c < this.channels.length ? c : this.channels.length - 1];
        out[c][i] = data[i0] + (data[i1] - data[i0]) * frac;
      }
      this.pos += step;
    }

    if (
      !this.loop &&
      this.playing &&
      !this.scratching &&
      step > 0 &&
      this.pos >= this.length - 1 &&
      !this.endedSent
    ) {
      this.endedSent = true;
      this.playing = false;
      this.port.postMessage({ t: "ended", revision: this.revision });
    }

    this.postPosition(false, frames);
    return true;
  }
}

registerProcessor("vinyl-player", VinylPlayer);
`
