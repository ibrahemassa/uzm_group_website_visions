/* Anahtar · sound, made on the spot with WebAudio: the key's chirp, a polite horn, the electric motor's hum, tyres
 * on a slide, a soft bump and a chime at each stop. Nothing plays until the visitor has pressed something. */
export class Sound {
  constructor() {
    this.ctx = null;
    this.on = localStorage.getItem("anahtar-ses") !== "0";
  }
  /** Call from a user gesture. */
  init() {
    if (this.ctx) { if (this.ctx.state === "suspended") this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.master.gain.value = this.on ? 0.7 : 0;
    this.master.connect(c.destination);
    // motor: a low hum and an electric whine
    this.hum = c.createOscillator(); this.hum.type = "sawtooth"; this.hum.frequency.value = 60;
    this.humF = c.createBiquadFilter(); this.humF.type = "lowpass"; this.humF.frequency.value = 380;
    this.humG = c.createGain(); this.humG.gain.value = 0;
    this.hum.connect(this.humF).connect(this.humG).connect(this.master);
    this.whine = c.createOscillator(); this.whine.type = "sine"; this.whine.frequency.value = 300;
    this.whineG = c.createGain(); this.whineG.gain.value = 0;
    this.whine.connect(this.whineG).connect(this.master);
    // tyres: band-passed noise
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.skid = c.createBufferSource(); this.skid.buffer = buf; this.skid.loop = true;
    this.skidF = c.createBiquadFilter(); this.skidF.type = "bandpass"; this.skidF.frequency.value = 900; this.skidF.Q.value = 0.8;
    this.skidG = c.createGain(); this.skidG.gain.value = 0;
    this.skid.connect(this.skidF).connect(this.skidG).connect(this.master);
    this.hum.start(); this.whine.start(); this.skid.start();
  }
  setOn(v) {
    this.on = v;
    localStorage.setItem("anahtar-ses", v ? "1" : "0");
    if (this.master) this.master.gain.setTargetAtTime(v ? 0.7 : 0, this.ctx.currentTime, 0.05);
  }
  _tone(f, t0, dur, type = "sine", vol = 0.2, f2 = null) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    o.connect(g).connect(this.master); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  chirp() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.02;
    this._tone(1480, t, 0.09, "sine", 0.16, 1760);
    this._tone(1480, t + 0.16, 0.12, "sine", 0.16, 2093);
  }
  horn() {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + 0.01;
    for (const [s, len] of [[0, 0.16], [0.22, 0.26]]) {
      const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 1600;
      const g = c.createGain();
      g.gain.setValueAtTime(0, t + s); g.gain.linearRampToValueAtTime(0.09, t + s + 0.015); g.gain.setValueAtTime(0.09, t + s + len - 0.04); g.gain.linearRampToValueAtTime(0, t + s + len);
      f.connect(g).connect(this.master);
      for (const fr of [415, 523]) { const o = c.createOscillator(); o.type = "square"; o.frequency.value = fr; o.connect(f); o.start(t + s); o.stop(t + s + len + 0.02); }
    }
  }
  chime() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    this._tone(880, t, 1.2, "sine", 0.07);
    this._tone(1318.5, t + 0.08, 1.4, "sine", 0.05);
  }
  bump(k) {
    if (!this.ctx || k < 1) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; f.type = "lowpass"; f.frequency.value = 260;
    g.gain.setValueAtTime(Math.min(0.5, k * 0.05), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + 0.3);
  }
  /** per frame: speed m/s, throttle 0..1, slip m/s */
  drive(speed, throttle, slip) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.hum.frequency.setTargetAtTime(48 + speed * 5, t, 0.08);
    this.humG.gain.setTargetAtTime(Math.min(0.05, 0.006 + speed * 0.0012 + throttle * 0.012), t, 0.1);
    this.whine.frequency.setTargetAtTime(240 + speed * 46, t, 0.08);
    this.whineG.gain.setTargetAtTime(Math.min(0.018, speed * 0.0009 + throttle * 0.004), t, 0.1);
    this.skidG.gain.setTargetAtTime(Math.max(0, Math.min(0.08, (slip - 2.2) * 0.03)), t, 0.06);
  }
  quiet() { if (this.ctx) { const t = this.ctx.currentTime; this.humG.gain.setTargetAtTime(0, t, 0.1); this.whineG.gain.setTargetAtTime(0, t, 0.1); this.skidG.gain.setTargetAtTime(0, t, 0.05); } }
}
