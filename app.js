(() => {
  const $ = (q) => document.querySelector(q), B = window.Bridge, NS = 'http://www.w3.org/2000/svg';
  const store = { get: (k, d) => { try { const v = localStorage.getItem('tw.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('tw.' + k, JSON.stringify(v)); } catch {} } };
  let cars = [], car = store.get('car', 0), on = false, S = { rpm: 0, v: 0, load: 0, run: 0, lim: 0, pops: 0, demo: 1, obd: { phase: 0 } }, pedal = 0, lastPops = 0, fire = 0, vShown = 0, lid = 1, t0 = 0, devices = {}, dirty = 0;

  // ---- tachometer ------------------------------------------------------------
  const A0 = 150, A1 = 390, C = [200, 186], RAD = 160;
  const pt = (a, r) => [C[0] + r * Math.cos(a * Math.PI / 180), C[1] + r * Math.sin(a * Math.PI / 180)];
  const arc = (a, b, r) => { const p = pt(a, r), q = pt(b, r); return `M${p} A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${q}`; };
  const el = (n, a, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p.appendChild(e); return e; };
  let needle, max = 9000;
  function dial() {
    const g = $('#dial'), c = cars[car]; g.textContent = ''; if (!c) return;
    el('circle', { cx: C[0], cy: C[1], r: 186, class: 'disc' }, g);
    const step = c.red > 14000 ? 2000 : c.red > 3000 ? 1000 : c.red > 1500 ? 500 : 100; max = Math.ceil((c.red * 1.04) / step) * step;
    const at = (r) => A0 + (A1 - A0) * r / max;
    el('path', { d: arc(A0, A1, RAD), fill: 'none', stroke: 'var(--line)', 'stroke-width': 18, 'stroke-linecap': 'round' }, g);
    needle = el('path', { d: arc(A0, A1, RAD), fill: 'none', stroke: 'var(--ink)', 'stroke-width': 18, 'stroke-linecap': 'round', pathLength: 1000, 'stroke-dasharray': '0 2000' }, g);
    el('path', { d: arc(at(c.red), A1, RAD + 15), fill: 'none', stroke: 'var(--hot)', 'stroke-width': 6, 'stroke-linecap': 'round' }, g);
    for (let r = 0; r <= max; r += step) { const [x, y] = pt(at(r), RAD - 23), hot = r >= c.red; const t = el('text', { x, y: y + 5, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 800, style: hot ? 'fill:var(--hot)' : '' }, g); t.textContent = c.red > 3000 ? r / 1000 : r / 100; }
  }

  // ---- cars ------------------------------------------------------------------
  B.onCars = (c) => { cars = c; if (car >= c.length) car = 0; const box = $('#cars'); box.textContent = ''; c.forEach((x, i) => { const b = document.createElement('button'); b.textContent = x.name; b.onclick = () => pick(i, true); box.appendChild(b); }); pick(car, false); };
  function pick(i, user) {
    car = i; store.set('car', i); B.car(i); dial(); $('#info').textContent = cars[i].info;
    [...$('#cars').children].forEach((b, k) => b.setAttribute('aria-pressed', k === i)); const b = $('#cars').children[i], box = $('#cars'); box.scrollTo({ left: b.offsetLeft - box.offsetLeft - 18, behavior: user ? 'smooth' : 'auto' });
  }

  // ---- engine key, demo pedal --------------------------------------------------
  $('#key').onclick = async () => { on = !on; key(); if (on) { try { await B.wake(); } catch (e) { warn('Audio startet nicht: ' + e.message); } sync(); B.start(); } else B.stop(); };
  const key = () => { $('#key').dataset.run = on ? 1 : 0; $('#key').innerHTML = on ? 'Motor<br>aus' : 'Motor<br>an'; };
  const live = () => S.obd.phase === 3;
  const P = $('#pedal'), setPedal = (v) => { pedal = v; if (!live()) B.pedal(v); P.setAttribute('aria-valuenow', Math.round(v * 100)); };
  const fromY = (e) => { const r = P.getBoundingClientRect(); return Math.max(.12, Math.min(1, 1.08 - (e.clientY - r.top) / r.height)); };
  let touch = 0;   // how long the browser sat on the tap
  P.addEventListener('pointerdown', (e) => { const w = performance.now() - e.timeStamp; if (w >= 0 && w < 1000) touch = w; P.setPointerCapture(e.pointerId); if (!on) $('#key').click(); setPedal(fromY(e)); });
  P.addEventListener('pointermove', (e) => { if (P.hasPointerCapture(e.pointerId)) setPedal(fromY(e)); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) P.addEventListener(n, () => setPedal(0));
  addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'ArrowUp') && !e.repeat && document.activeElement === P) { e.preventDefault(); if (!on) $('#key').click(); setPedal(1); } }); addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'ArrowUp') setPedal(0); });
  const gears = [...$('#gear').children]; const setDrive = (d) => { gears.forEach((b) => b.setAttribute('aria-pressed', b.dataset.d == d)); B.param(9, d); store.set('drive', d); };
  gears.forEach((b) => b.onclick = () => setDrive(+b.dataset.d));

  // ---- settings ----------------------------------------------------------------
  const pct = (v) => Math.round(v * 100) + ' %', SL = [
    { p: 0, n: 'Lautstärke', min: 0, max: 1.5, st: .05, d: 1, f: pct }, { p: 1, n: 'Fehlzündungen', min: 0, max: 2, st: .05, d: 1, f: pct }, { p: 2, n: 'Drehfreude', min: 0, max: 1, st: .05, d: .55, f: pct },
    { p: 3, n: 'Bass', min: -12, max: 12, st: 1, d: 0, f: (v) => (v > 0 ? '+' : '') + v + ' dB' }, { p: 4, n: 'Ansauggeräusch', min: 0, max: 2, st: .05, d: 1, f: pct },
    { p: 5, n: 'Leerlauf vom Twingo', min: 500, max: 1100, st: 10, d: 750, f: (v) => v + ' /min' }, { p: 6, n: 'Höchstdrehzahl vom Twingo', min: 4000, max: 7500, st: 100, d: 6000, f: (v) => v + ' /min' }];
  const box = $('#sliders');
  SL.forEach((s) => { s.v = store.get('p' + s.p, s.d); const l = document.createElement('label'); l.className = 'sl'; l.innerHTML = `<span>${s.n}</span><output></output><input type="range" min="${s.min}" max="${s.max}" step="${s.st}">`; box.appendChild(l); const i = l.querySelector('input'), o = l.querySelector('output');
    s.show = () => { i.value = s.v; o.textContent = s.f(s.v); }; s.show(); i.oninput = () => { s.v = +i.value; o.textContent = s.f(s.v); store.set('p' + s.p, s.v); B.param(s.p, s.v); }; });
  $('#reset').onclick = () => SL.forEach((s) => { s.v = s.d; s.show(); store.set('p' + s.p, s.v); B.param(s.p, s.v); });
  $('#sniff').checked = store.get('sniff', true); $('#sniff').onchange = (e) => { store.set('sniff', e.target.checked); B.sniff(e.target.checked); };
  function sync() { SL.forEach((s) => B.param(s.p, s.v)); B.sniff($('#sniff').checked); setDrive(store.get('drive', 0)); B.car(car); if (!live()) B.pedal(0); }

  // ---- connection ----------------------------------------------------------------
  const dl = $('#dlgLink'), ds = $('#dlgSet'); $('#link').onclick = () => dl.showModal(); $('#gearBtn').onclick = () => ds.showModal();
  for (const d of [dl, ds]) d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
  if (!B.native) $('#wifi').hidden = $('#wifiHint').hidden = true;
  const noBt = () => { $('#nobt').hidden = false; $('#scan').hidden = true; $('#linkMsg').textContent = 'Safari darf kein Bluetooth. Für die Live-Daten aus dem Twingo öffnest du diese Seite im Gratis-Browser Bluefy.'; };
  if (!B.native && !navigator.bluetooth) noBt();
  $('#copy').onclick = async () => { const u = location.origin + location.pathname; try { await navigator.clipboard.writeText(u); $('#copy').textContent = 'Kopiert, jetzt in Bluefy einfügen'; } catch { $('#copy').textContent = u; } };
  $('#scan').onclick = () => { $('#linkMsg').textContent = 'Suche läuft …'; B.scan(); }; $('#wifi').onclick = () => { $('#linkMsg').textContent = 'Verbinde mit 192.168.0.10 …'; B.wifi('192.168.0.10'); }; $('#cut').onclick = () => B.disconnect();
  B.onDevices = (d) => { if (d.nobt) noBt(); if (d.error) $('#linkMsg').textContent = d.error; if (d.list) { const h = $('#devs'); h.textContent = ''; d.list.forEach((x) => { const b = document.createElement('button'); b.className = 'dev'; const n = document.createElement('span'), s = document.createElement('small'); n.textContent = x.name; s.textContent = x.likely ? 'OBD-Adapter' : 'Gerät'; b.append(n, s); b.onclick = () => { $('#linkMsg').textContent = 'Verbinde mit ' + x.name + ' …'; B.connect(x.id); }; h.appendChild(b); }); } if (d.connected) { $('#devs').textContent = ''; $('#linkMsg').textContent = 'Verbunden mit ' + d.connected; } };
  const warn = (m) => { $('#warn').textContent = m || ''; $('#warn').classList.toggle('show', !!m); };
  B.onAudio = (a) => { devices.audio = a; warn(a.wireless ? `Ton läuft über Bluetooth (${a.route}) und kommt dadurch zu spät. Nimm AUX oder USB.` : a.warn); };
  const PROTO = { 6: 'CAN 11 Bit, 500 k', 7: 'CAN 29 Bit, 500 k', 8: 'CAN 11 Bit, 250 k', 3: 'ISO 9141', 4: 'KWP2000', 5: 'KWP2000 schnell' };
  function status() { // four times a second is plenty for text
    const o = S.obd, p = $('#link'), t = p.lastElementChild; p.className = 'pill' + (o.phase === 3 ? ' on' : o.phase === 4 ? ' err' : o.phase ? ' busy' : '');
    t.textContent = o.phase === 3 ? (o.sniff ? 'Turbo-Modus' : 'Live') : o.phase === 4 ? 'Fehler' : o.phase ? 'Verbinde …' : 'Verbinden';
    document.body.classList.toggle('live', live()); $('#cut').hidden = !o.phase; if (o.phase) $('#linkMsg').textContent = o.msg;
    if (live()) { $('#lrpm').textContent = Math.round(S.rpm / 10) * 10 + ' /min'; $('#lsrc').textContent = o.sniff ? 'Mitgehört' : 'Abgefragt'; $('#lrate').textContent = Math.round(o.rate) + ' ×/s'; }
    const f = $('#facts'), rows = o.phase ? [['Adapter', o.adapter || '…'], ['Protokoll', PROTO[o.proto] || '…'], ['Frische Werte', o.rate ? o.rate.toFixed(0) + ' pro Sekunde' : '…'], ['Antwortzeit', o.sniff ? 'entfällt, wird mitgehört' : o.rtt ? o.rtt.toFixed(0) + ' ms' : '…']] : [];
    if (devices.audio) rows.push(['Tonausgabe', `${devices.audio.route}, ${Math.round(devices.audio.ms)} ms`]); if (S.block) rows.push(['Finger bis App', Math.round(touch) + ' ms'], ['Tonblock', S.block.toFixed(0) + ' ms'], ['Aussetzer', `${S.stalls}, ${S.fixed}× bereinigt`]);
    if (dl.open) { f.textContent = ''; rows.forEach(([a, b]) => { const d = document.createElement('dt'), e = document.createElement('dd'); d.textContent = a; e.textContent = b; f.append(d, e); }); }
  }
  setInterval(status, 250);
  B.onState = (s) => { S = s; };

  // ---- the face --------------------------------------------------------------------
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, F = $('#pedal .fill'), bar = $('#live .bar i'), nodes = { car: $('#car'), ll: $('#ll'), lr: $('#lr'), pl: $('#pl'), pr: $('#pr'), mouth: $('#mouth'), fire: $('#fire'), rpm: $('#rpm') };
  function frame(t) {
    const dt = Math.min(.05, (t - t0) / 1000 || .016); t0 = t; const run = S.run === 2, L = run ? S.load : 0, c = cars[car] || { idle: 900, red: 9000 };
    vShown += (S.v - vShown) * Math.min(1, dt * 40); const x = Math.min(1, vShown / max), rn = Math.min(1, vShown / c.red);
    if (needle) { needle.setAttribute('stroke-dasharray', `${x * 1000} 2000`); needle.setAttribute('stroke', S.lim ? 'var(--hot)' : 'var(--ink)'); needle.setAttribute('visibility', x < .004 ? 'hidden' : 'visible'); }
    const step = c.red > 3000 ? 10 : 5; nodes.rpm.textContent = S.run ? Math.round(vShown / step) * step : 0;
    // asleep when off, relaxed at idle, angry on throttle
    lid += ((S.run === 0 ? 1 : S.run === 1 ? .5 : .12 + .22 * L) - lid) * Math.min(1, dt * (S.run ? 14 : 5));
    const ang = 17 * L, dy = lid * 160; nodes.ll.setAttribute('transform', `rotate(${ang} 190 500) translate(0 ${dy})`); nodes.lr.setAttribute('transform', `rotate(${-ang} 834 500) translate(0 ${dy})`);
    const px = 16 * L, py = 14 * L; nodes.pl.setAttribute('transform', `translate(${px} ${py})`); nodes.pr.setAttribute('transform', `translate(${-px} ${py})`);
    const amp = calm || !S.run ? 0 : (3 + 13 * L) * (.45 + .55 * rn) + (S.run === 1 ? 5 : 0), r = () => Math.random() * 2 - 1;
    nodes.car.setAttribute('transform', `translate(${r() * amp} ${r() * amp - 20 * L}) rotate(${r() * amp * .05} 512 800)`);
    nodes.mouth.setAttribute('transform', `translate(512 744) scale(${1 + .04 * L} ${1 + .55 * L}) translate(-512 -744)`);
    if (S.pops !== lastPops) { fire = Math.min(1.25, fire + .75 * Math.min(2, Math.abs(S.pops - lastPops))); lastPops = S.pops; } fire *= Math.exp(-dt * 11);
    nodes.fire.setAttribute('opacity', fire > .05 ? 1 : 0); nodes.fire.setAttribute('transform', `translate(512 730) scale(${.7 + .5 * fire} ${.15 + 1.25 * fire}) translate(-512 -730)`);
    F.style.transform = `scaleY(${pedal})`; P.classList.toggle('down', pedal > .22); bar.style.transform = `scaleX(${S.load})`;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  if (!B.native && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});   // works without reception
  if (B.native) sync(); B.boot(); window.__tw = { set: (s) => { S = Object.assign({}, S, s); }, status };
  if (B.native) { const st = B.onState; B.onState = (s) => { st(s); const r = s.run > 0; if (r !== on && ++dirty > 12) { on = r; key(); dirty = 0; } else if (r === on) dirty = 0; }; }
})();
