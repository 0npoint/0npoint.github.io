// One interface, two homes. Inside the iPhone app every call goes to the native audio engine and
// CoreBluetooth. In a browser the same C++ engine runs as WebAssembly and uses Web Bluetooth.
(() => {
  const native = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.tw;
  const B = window.Bridge = { native: !!native, onState() {}, onCars() {}, onDevices() {}, onAudio() {} };
  if (native) {
    const send = (m) => native.postMessage(m);
    Object.assign(B, {
      boot: () => send({ t: 'boot' }), wake: async () => {}, start: () => send({ t: 'event', v: 0 }), stop: () => send({ t: 'event', v: 1 }),
      car: (i) => send({ t: 'car', i }), param: (p, v) => send({ t: 'param', p, v }), pedal: (v) => send({ t: 'pedal', v }), sniff: (v) => send({ t: 'sniff', v: v ? 1 : 0 }),
      scan: () => send({ t: 'scan' }), connect: (id) => send({ t: 'connect', id }), wifi: (host) => send({ t: 'wifi', host }), disconnect: () => send({ t: 'disconnect' }),
    });
    window.twState = (s) => B.onState(s); window.twCars = (c) => B.onCars(c); window.twDevices = (d) => B.onDevices(d); window.twAudio = (a) => B.onAudio(a);
    return;
  }
  let ctx, node, queue = [], wr, dev;
  const post = (m) => node ? node.port.postMessage(m) : queue.push(m);
  const SERVICES = ['000018f0-0000-1000-8000-00805f9b34fb', '0000fff0-0000-1000-8000-00805f9b34fb', '0000ffe0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2'];
  let chain = Promise.resolve();
  const write = (d) => { const c = wr; if (c) chain = chain.then(() => c.properties.writeWithoutResponse ? c.writeValueWithoutResponse(d) : c.writeValue(d)).catch(() => {}); };
  let bytes; const wasmBytes = () => bytes || (bytes = loadBytes()); const loadBytes = async () => { if (window.TW_WASM) { const s = atob(window.TW_WASM), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer; } return (await fetch('engine.wasm')).arrayBuffer(); };
  const workletUrl = () => window.TW_WORKLET ? 'data:text/javascript,' + encodeURIComponent(window.TW_WORKLET) : 'worklet.js';
  let booting, lock;
  const awake = async () => { try { if (!lock || lock.released) lock = await navigator.wakeLock.request('screen'); } catch {} };   // no wake lock: the screen may dim
  const kick = () => { if (ctx && ctx.state !== 'running') ctx.resume(); };   // iOS pauses audio after calls, Siri and app switches
  for (const n of ['pointerup', 'touchend', 'click']) document.addEventListener(n, kick, true);
  const wake = () => { if (navigator.audioSession) navigator.audioSession.type = 'playback';   // ignore the mute switch
    const p = prepare(); kick(); awake(); return p; };
  // WebKit bug: when its audio process runs dry once, the web process renders the missing time anyway
  // and everything after that stays late for good (RemoteAudioDestination: m_startFrame waits while
  // the frame counter runs on). A new output starts at zero again. Changing the channel count opens
  // one without needing a tap; going through mono gives the old one time to go away.
  const webkit = 'GestureEvent' in window || /[?&]anker/.test(location.search), wait = (ms) => new Promise((r) => setTimeout(r, ms)); let fixing = false, fixed = 0, lastFix = 0;
  const anchor = async () => {
    if (!webkit || fixing || !node || ctx.state !== 'running') return; fixing = true;
    try { for (const n of [1, 2]) { post({ t: 'dip', v: 1 }); await wait(14); ctx.destination.channelCount = n; await wait(30); post({ t: 'dip', v: 0 }); await wait(110); } fixed++; } catch {}
    lastFix = performance.now(); fixing = false;
  };
  const tidy = (s) => { s.fixed = fixed; if (webkit && !fixing && performance.now() - lastFix > 4000 && (s.late > 60 || (s.late > 10 && s.load < .05))) anchor(); };
  // Runs at page load already, so the first tap only has to unpause.
  const prepare = () => booting || (booting = (async () => {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 0 });
    const wasm = await wasmBytes(); await ctx.audioWorklet.addModule(workletUrl());
    node = new AudioWorkletNode(ctx, 'twinghini', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { wasm } });
    node.port.onmessage = ({ data: m }) => { if (m.t === 'state') { tidy(m.s); B.onState(m.s); } else if (m.t === 'tx') write(m.d); };
    node.connect(ctx.destination); queue.splice(0).forEach((m) => node.port.postMessage(m));
    // The real delay is only known while sound is running and changes with the output, so keep looking.
    const lat = () => (ctx.outputLatency || ctx.baseLatency || 0.02), look = () => { if (ctx.state === 'running') { const l = lat(); B.onAudio({ route: 'Browser', ms: l * 1000, wireless: false, warn: l > 0.09 ? `Dein Ton kommt ${Math.round(l * 1000)} ms zu spät, das klingt nach Bluetooth. Nimm AUX oder USB.` : '' }); post({ t: 'param', p: 7, v: l }); } };
    setInterval(look, 1500); ctx.onstatechange = () => setTimeout(look, 300);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { kick(); awake(); } });
  })().catch((e) => { booting = null; throw e; }));
  Object.assign(B, {
    boot: async () => { // car list without audio, works before the first tap
      const nop = () => 0, i = await WebAssembly.instantiate(await wasmBytes(), { wasi_snapshot_preview1: { fd_close: nop, fd_seek: nop, fd_write: nop } }), x = i.instance.exports; if (x._initialize) x._initialize();
      const str = (p) => { const m = new Uint8Array(x.memory.buffer); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); };
      B.onCars([...Array(x.tw_car_count()).keys()].map((k) => ({ id: str(x.tw_car_id(k)), name: str(x.tw_car_name(k)), info: str(x.tw_car_info(k)), idle: x.tw_car_idle(k), red: x.tw_car_redline(k) })));
      prepare().catch(() => {});
    },
    wake, start: () => { post({ t: 'event', v: 0 }); setTimeout(anchor, 40); }, stop: () => post({ t: 'event', v: 1 }), car: (i) => post({ t: 'car', i }), param: (p, v) => post({ t: 'param', p, v }),
    pedal: (v) => post({ t: 'pedal', v }), sniff: (v) => post({ t: 'sniff', v }), wifi() {},
    scan: async () => {
      if (!navigator.bluetooth) return B.onDevices({ nobt: true });
      try {
        const audio = wake();   // must start inside the tap, iOS keeps it silent otherwise
        audio.catch(() => {}); dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES }); await audio;
        const g = await dev.gatt.connect(); let ok;
        for (const u of SERVICES) { let s; try { s = await g.getPrimaryService(u); } catch { continue; }
          const cs = await s.getCharacteristics(), n = cs.find((c) => c.properties.notify || c.properties.indicate), w = cs.find((c) => c.properties.writeWithoutResponse) || cs.find((c) => c.properties.write);
          if (n && w) { await n.startNotifications(); n.addEventListener('characteristicvaluechanged', (e) => post({ t: 'rx', d: new Uint8Array(e.target.value.buffer.slice(0)) })); wr = w; ok = true; break; } }
        if (!ok) throw new Error('Das ist kein OBD-Adapter.');
        dev.addEventListener('gattserverdisconnected', () => { wr = null; post({ t: 'link', v: false }); }); post({ t: 'link', v: true }); B.onDevices({ connected: dev.name });
      } catch (e) { B.onDevices({ error: e.name === 'NotFoundError' ? 'Kein Adapter ausgewählt.' : e.message }); }
    },
    connect() {}, disconnect: () => { if (dev && dev.gatt.connected) dev.gatt.disconnect(); wr = null; post({ t: 'link', v: false }); },
  });
})();
