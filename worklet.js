// Audio thread: engine and adapter driver live in one WebAssembly instance right next to the output.
class TwinghiniProcessor extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const nop = () => 0, inst = new WebAssembly.Instance(new WebAssembly.Module(o.processorOptions.wasm), { wasi_snapshot_preview1: { fd_close: nop, fd_seek: nop, fd_write: nop } });
    const x = this.x = inst.exports; if (x._initialize) x._initialize();
    this.warm(); this.e = x.tw_create(sampleRate); this.o = x.tw_obd_create();
    this.L = x.malloc(4096); this.R = x.malloc(4096); this.st = x.malloc(64); this.os = x.malloc(256); this.b = x.malloc(1024); this.n = 0;
    this.port.onmessage = (m) => this.msg(m.data);
    const cars = []; for (let i = 0; i < x.tw_car_count(); i++) cars.push({ id: this.str(x.tw_car_id(i)), name: this.str(x.tw_car_name(i)), info: this.str(x.tw_car_info(i)), idle: x.tw_car_idle(i), red: x.tw_car_redline(i) });
    this.port.postMessage({ t: 'cars', cars });
  }
  // Browsers interpret fresh WebAssembly slowly. Run it hot before the first real sound: a missed
  // deadline on the iPhone is not only a glitch, it adds permanent delay (see bridge.js, anchor).
  warm() {
    const x = this.x, e = x.tw_create(sampleRate), L = x.malloc(4096), R = x.malloc(4096), t0 = Date.now(); let t = t0, n = 0;
    x.tw_event(e, 0);
    do { t = Date.now(); for (let i = 0; i < 200; i++, n++) { if (n % 150 === 0) x.tw_set_car(e, (n / 150) % x.tw_car_count()); if (n % 40 === 0) x.tw_input(e, 5, n % 80 ? 1 : 0, 0); x.tw_render(e, L, R, 128); } }
    while (Date.now() - t0 < 300 || (Date.now() - t > 100 && Date.now() - t0 < 1500));
    x.tw_destroy(e); x.free(L); x.free(R);
    this.g = 1; this.dip = 0; this.last = 0; this.base = 3; this.late = 0; this.stalls = 0;
  }
  // Wall clock gap between two calls. Much longer than usual means the output ran dry.
  watch() {
    const now = Date.now(), d = now - this.last; if (d <= 0) return; if (this.last && d < 3000) { if (d > this.base * 1.6 + 7) { this.late += d - this.base; this.stalls++; } this.base += Math.max(-.05, Math.min(.05, d - this.base)); } this.last = now;
  }
  str(p) { const m = new Uint8Array(this.x.memory.buffer); let e = p; while (m[e]) e++; return this.utf8(m.subarray(p, e)); }
  utf8(b) { let s = ''; for (let i = 0; i < b.length;) { const c = b[i++]; if (c < 128) s += String.fromCharCode(c); else if (c < 224) s += String.fromCharCode((c & 31) << 6 | b[i++] & 63); else s += String.fromCharCode((c & 15) << 12 | (b[i++] & 63) << 6 | b[i++] & 63); } return s; }
  msg(m) {
    const x = this.x, e = this.e;
    if (m.t === 'param') x.tw_set_param(e, m.p, m.v);
    else if (m.t === 'car') x.tw_set_car(e, m.i);
    else if (m.t === 'event') x.tw_event(e, m.v);
    else if (m.t === 'pedal') x.tw_input(e, 5, m.v, 0);
    else if (m.t === 'link') { if (m.v) x.tw_obd_connected(this.o, currentTime); else x.tw_obd_disconnected(this.o); }
    else if (m.t === 'sniff') x.tw_obd_allow_sniff(this.o, m.v ? 1 : 0);
    else if (m.t === 'stall') { const t = Date.now(); while (Date.now() - t < 80); }   // for the test
    else if (m.t === 'dip') { this.dip = m.v; if (!m.v) this.late = this.last = 0; }
    else if (m.t === 'rx') { new Uint8Array(x.memory.buffer).set(m.d.subarray(0, 1024), this.b); x.tw_obd_feed(this.o, this.b, Math.min(1024, m.d.length), currentTime); x.tw_obd_pump(this.o, e, currentTime); this.tx(); }
  }
  tx() { const n = this.x.tw_obd_next(this.o, this.b, 64, currentTime); if (n) this.port.postMessage({ t: 'tx', d: new Uint8Array(this.x.memory.buffer).slice(this.b, this.b + n) }); }
  process(_, out) {
    const c = out[0], n = c[0].length, x = this.x; this.watch();
    x.tw_render(this.e, this.L, this.R, n);
    let f = this.f; if (!f || f.buffer !== x.memory.buffer) f = this.f = new Float32Array(x.memory.buffer);   // reused: garbage collection stalls audio
    if (this.dip || this.g < 1) { const to = this.dip ? 0 : 1, l = this.L >> 2, r = this.R >> 2; for (let i = 0; i < n; i++) { this.g += Math.max(-.004, Math.min(.004, to - this.g)); f[l + i] *= this.g; f[r + i] *= this.g; } }
    c[0].set(f.subarray(this.L >> 2, (this.L >> 2) + n)); if (c[1]) c[1].set(f.subarray(this.R >> 2, (this.R >> 2) + n));
    this.tx();
    if (++this.n % 8 === 0) {
      x.tw_state(this.e, this.st); x.tw_obd_status(this.o, this.os);
      const d = new DataView(x.memory.buffer), F = (p, i) => d.getFloat32(p + i * 4, true), I = (p, i) => d.getInt32(p + i * 4, true), s = this.st, o = this.os;
      this.port.postMessage({ t: 'state', s: { rpm: F(s, 0), v: F(s, 1), load: F(s, 2), speed: F(s, 3), peak: F(s, 5), run: I(s, 6), car: I(s, 7), lim: I(s, 8), pops: I(s, 9), age: F(s, 10), demo: I(s, 11), gear: I(s, 12), late: this.late, stalls: this.stalls, block: this.base,
        obd: { phase: I(o, 0), proto: I(o, 1), sniff: I(o, 2), batch: I(o, 3), rate: F(o, 4), rtt: F(o, 5), adapter: this.str(o + 36), msg: this.str(o + 84) } } });
    }
    return true;
  }
}
registerProcessor('twinghini', TwinghiniProcessor);
