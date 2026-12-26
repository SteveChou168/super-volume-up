'use strict';
const D = JSON.parse(document.getElementById('data').textContent);
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v)), mix = (a, b, k) => a + (b - a) * k;
const fill = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k]);
const root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)');
const LAST = D.steps.length - 1;
const S = { pos: 2, on: false, track: 'turn_it_up', bands: Array(10).fill(0), shelf: 0, knob: { bass: 0, treble: 0 } };

/* ---- sound: track, 10 bands, gain, limiter ---- */
// The tracks play 20 dB down, so that 1000% is the recording as it is and nothing here is louder than that.
const FLOOR = 0.1;
let ctx, bands, gain, tap, source, spectrum, wave, ask = 0;
const loaded = {};
function chain() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  bands = D.hz.map((f) => { const b = ctx.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = f; b.Q.value = 1.4; return b; });
  gain = ctx.createGain();
  const limit = ctx.createDynamicsCompressor(), out = ctx.createGain();
  limit.threshold.value = -3; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.15;
  out.gain.value = 0.8;
  tap = ctx.createAnalyser(); tap.fftSize = 2048; tap.smoothingTimeConstant = 0.72; tap.minDecibels = -90; tap.maxDecibels = -8;
  spectrum = new Uint8Array(tap.frequencyBinCount); wave = new Uint8Array(tap.fftSize);
  [...bands, gain, limit, out, ctx.destination].reduce((a, b) => { a.connect(b); return b; });
  // The picture follows the music itself, whatever the volume.
  bands[9].connect(tap);
  tune(true);
}
// The low shelf of the app's bass boost at full strength, in dB.
const SHELF = [9, 8, 5.5, 2.5, 0, 0, 0, 0, 0, 0];
function tune(now) {
  if (!ctx) return;
  const t = ctx.currentTime, set = (p, v) => (now ? p.setValueAtTime(v, t) : p.setTargetAtTime(v, t, 0.03));
  set(gain.gain, FLOOR * percent() / 100);
  bands.forEach((b, i) => set(b.gain, S.bands[i] + SHELF[i] * S.shelf));
}
async function play(track) {
  if (!ctx) chain();
  ctx.resume();
  const mine = ++ask;
  S.track = track; S.on = true; buttons();
  try {
    loaded[track] = loaded[track] || fetch(D.assets + 'sound/' + track + '.mp3').then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then((b) => ctx.decodeAudioData(b));
    const buffer = await loaded[track];
    if (mine !== ask || !S.on) return;
    if (source) source.stop();
    source = ctx.createBufferSource(); source.buffer = buffer; source.loop = true; source.connect(bands[0]); source.start();
    draw();
  } catch (e) { delete loaded[track]; if (mine === ask) stop(); }
}
function stop() { S.on = false; ask++; if (source) { source.stop(); source = null; } buttons(); }
function buttons() {
  $('#sound').innerHTML = D.sound[S.on ? 1 : 0].replace(/^♪ (.*)$/, '<i>♪</i> <span>$1</span>'); $('#sound').setAttribute('aria-pressed', S.on);
  $$('[data-track]').forEach((b) => b.setAttribute('aria-pressed', S.on && b.dataset.track === S.track));
}
$('#sound').onclick = () => (S.on ? stop() : play(S.track));
$$('[data-track]').forEach((b) => { b.onclick = () => (S.on && S.track === b.dataset.track ? stop() : play(b.dataset.track)); });
document.addEventListener('visibilitychange', () => { if (ctx && S.on) document.hidden ? ctx.suspend() : ctx.resume(); });

/* ---- the dial: everything on the page follows it ---- */
// The app's colour scale: safe, careful, risky.
const SCALE = [[0, [128, 146, 172]], [100, [45, 212, 191]], [200, [74, 222, 128]], [400, [245, 165, 36]], [1000, [245, 69, 92]]];
function percent() { const i = Math.min(LAST - 1, Math.floor(S.pos)), p = mix(D.steps[i], D.steps[i + 1], S.pos - i); return Math.round(p); }
function colour(p) { let i = 1; while (p > SCALE[i][0]) i++; const [a, b] = [SCALE[i - 1], SCALE[i]], k = (p - a[0]) / (b[0] - a[0]); return 'rgb(' + a[1].map((v, n) => Math.round(mix(v, b[1][n], k))).join(',') + ')'; }
function turn(pos) {
  S.pos = clamp(pos, 0, LAST);
  const p = percent(), k = S.pos / LAST, field = colour(p), db = p ? 20 * Math.log10(p / 100) : 0;
  root.style.setProperty('--field', field); root.style.setProperty('--k', k.toFixed(4)); root.style.setProperty('--w', Math.round(mix(100, 900, k)));
  $('meta[name=theme-color]').content = field;
  $('#arc').style.strokeDashoffset = 9 - S.pos; $('#arc').style.opacity = S.pos ? 1 : 0;
  $('#pct').textContent = p; $('#db').textContent = p ? (db < 0 ? '' : '+') + db.toFixed(1) + ' dB' : D.dial.off;
  const s = $('#speaker'); s.setAttribute('aria-valuenow', p); s.setAttribute('aria-valuetext', p ? p + '%' : D.dial.off);
  $$('.step').forEach((b, i) => b.classList.toggle('on', Math.abs(i - S.pos) < 0.02));
  const tip = p > 200 ? D.dial.loud : D.dial.calm; if ($('#tip').textContent !== tip) $('#tip').textContent = tip;
  tune();
}
let glide = 0;
function glideTo(pos) {
  cancelAnimationFrame(glide);
  if (still.matches) return turn(pos);
  const from = S.pos, t0 = performance.now();
  const go = (t) => { const k = clamp((t - t0) / 420, 0, 1); turn(mix(from, pos, 1 - (1 - k) ** 3)); if (k < 1) glide = requestAnimationFrame(go); };
  glide = requestAnimationFrame(go);
}
$$('.step').forEach((b) => { b.onclick = () => glideTo(+b.dataset.step); });
// Turning by hand: the change of angle around the centre counts, so grabbing it never makes it jump.
function spin(el, onTurn) {
  let last = null;
  const angle = (e) => { const r = el.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI; };
  el.addEventListener('pointerdown', (e) => { if (e.button) return; last = angle(e); el.setPointerCapture(e.pointerId); el.focus({ preventScroll: true }); e.preventDefault(); });
  el.addEventListener('pointermove', (e) => { if (last === null) return; const a = angle(e), d = ((a - last + 540) % 360) - 180; last = a; onTurn(d); });
  const end = () => { last = null; }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
function keys(el, step, min, max) {
  el.addEventListener('keydown', (e) => {
    const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (k) step(k); else if (e.key === 'Home') min(); else if (e.key === 'End') max(); else return;
    e.preventDefault();
  });
}
spin($('#speaker'), (d) => { cancelAnimationFrame(glide); turn(S.pos + d / 30); });
keys($('#speaker'), (k) => turn(k > 0 ? Math.floor(S.pos + 1.001) : Math.ceil(S.pos - 1.001)), () => glideTo(0), () => glideTo(LAST));
$$('[data-color]').forEach((b) => { b.onclick = () => { $$('.speaker img').forEach((i) => { i.src = D.assets + 'speaker/' + b.dataset.color + '.webp'; }); $$('[data-color]').forEach((o) => o.setAttribute('aria-pressed', o === b)); }; });

/* ---- equalizer ---- */
// How far each sound profile moves a band, as in the app (1 is 15 dB), and its bass boost.
const PROFILES = [
  [() => 0, 0],
  [(f) => (f < 200 ? -0.35 : f >= 1000 && f <= 4000 ? 0.55 : f > 8000 ? -0.15 : 0.15), 0],
  [(f) => (f < 150 ? 0.45 : f > 6000 ? 0.35 : f >= 800 && f <= 3000 ? -0.1 : 0), 0.2],
  [(f) => (f < 120 ? 0.7 : f < 400 ? 0.3 : 0), 0.6],
  [(f) => (f < 200 || f > 8000 ? 0.3 : 0.05), 0.3],
];
const cols = $$('.band');
function showBands() {
  cols.forEach((el, i) => { const v = Math.round(S.bands[i]); el.style.setProperty('--v', S.bands[i]); $('output', el).textContent = (v > 0 ? '+' : '') + v; $('input', el).value = v; });
  tune();
}
function showProfile(n) { $$('[data-profile]').forEach((b, i) => b.setAttribute('aria-pressed', i === n)); }
$$('[data-profile]').forEach((b, n) => { b.onclick = () => { release(); const [f, shelf] = PROFILES[n]; S.bands = D.hz.map((hz) => f(hz) * 15); S.shelf = shelf; showProfile(n); showBands(); }; });
function setBand(i, v) { release(); showProfile(-1); S.bands[i] = clamp(v, -15, 15); showBands(); }
cols.forEach((el, i) => {
  const led = $('.led', el), at = (e) => { const r = led.getBoundingClientRect(); setBand(i, Math.round(15 - 30 * (e.clientY - r.top) / r.height)); };
  el.addEventListener('pointerdown', (e) => { if (e.button) return; el.setPointerCapture(e.pointerId); at(e); });
  el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture(e.pointerId)) at(e); });
  $('input', el).addEventListener('input', (e) => setBand(i, +e.target.value));
});

/* ---- DJ MODE ---- */
// Each band listens to both knobs, crossfading between 500 Hz and 2 kHz, as in the app.
const high = D.hz.map((_, i) => { const x = clamp((i / 9 - 0.35) / 0.4, 0, 1); return x * x * (3 - 2 * x); });
function showKnobs() { $$('.knob').forEach((el) => { const v = Math.round(S.knob[el.dataset.knob]), s = $('[role=slider]', el); el.style.setProperty('--r', v * 1.35 + 'deg'); s.setAttribute('aria-valuenow', v); $('b', el).textContent = (v > 0 ? '+' : '') + v; }); }
function setKnob(name, v) { S.knob[name] = clamp(v, -100, 100); S.shelf = 0; S.bands = high.map((h) => (S.knob.bass * (1 - h) + S.knob.treble * h) * 0.15); showProfile(-1); showKnobs(); showBands(); }
// Something else took over the curve: the knobs go back to the middle instead of lying about it.
function release() { if (auto) setAuto(false); S.knob.bass = S.knob.treble = 0; showKnobs(); }
$$('.knob').forEach((el) => {
  const name = el.dataset.knob, s = $('[role=slider]', el), hand = (v) => { if (auto) setAuto(false); setKnob(name, v); };
  spin(s, (d) => hand(S.knob[name] + d / 1.35));
  keys(s, (k) => hand(S.knob[name] + k * 5), () => hand(-100), () => hand(100));
});
let auto = 0, moves;
function setAuto(on) {
  clearInterval(auto); auto = 0; $('#auto').setAttribute('aria-pressed', on);
  if (!on) return;
  if (!S.on) play(S.track);
  moves = { bass: [0, 0, 0, 0], treble: [0, 0, 0, 0] };
  auto = setInterval(() => {
    const t = performance.now(), next = {};
    for (const n of ['bass', 'treble']) {
      let m = moves[n];
      // from, to, start, length: glide somewhere, sometimes rest, sometimes flick.
      if (t > m[2] + m[3]) { const r = Math.random(), rest = r < 0.18; m = moves[n] = [S.knob[n], rest ? S.knob[n] : n === 'treble' && Math.random() < 0.5 ? -moves.bass[1] : (Math.random() * 2 - 1) * 80, t, r > 0.85 ? 260 : 700 + Math.random() * 1500]; }
      const k = clamp((t - m[2]) / m[3], 0, 1); next[n] = mix(m[0], m[1], k * k * (3 - 2 * k));
    }
    S.knob.bass = next.bass; setKnob('treble', next.treble);
  }, 33);
}
$('#auto').onclick = () => { const on = !auto; setAuto(on); if (!on) { setKnob('bass', 0); setKnob('treble', 0); } };

/* ---- what moves with the music ---- */
const canvas = $('#rings'), pen = canvas.getContext('2d'), rings = [];
let level = 0, slow = 0, beatAt = 0, running = false;
function draw() { if (!running) { running = true; requestAnimationFrame(frame); } }
function frame(now) {
  tap.getByteFrequencyData(spectrum);
  const bin = ctx.sampleRate / tap.fftSize, at = (lo, hi) => { let m = 0; for (let i = Math.max(1, Math.floor(lo / bin)); i <= hi / bin && i < spectrum.length; i++) m = Math.max(m, spectrum[i]); return S.on ? m / 255 : 0; };
  const kick = at(40, 120), loud = percent() ? 0.35 + 0.65 * S.pos / LAST : 0;
  slow += (kick - slow) * 0.06; level += (Math.max(0, kick - slow * 0.75) * 1.6 - level) * 0.45;
  if (!still.matches) $('#speaker').style.setProperty('--hit', (level * loud).toFixed(3));
  if (seen.eq) cols.forEach((el, i) => el.style.setProperty('--l', at(D.hz[i] / 1.41, D.hz[i] * 1.41).toFixed(3)));
  if (seen.dj) {
    // Never more than three rings a second, whatever the song does.
    const beat = (kick > slow * 1.05 && kick > 0.3 && now - beatAt > 340) || now - beatAt > 1100;
    if (S.on && !still.matches && beat) { rings.push(now); beatAt = now; }
    const w = canvas.width = canvas.clientWidth, h = canvas.height = canvas.clientHeight; pen.strokeStyle = '#0b0e13';
    while (rings.length && now - rings[0] > 1800) rings.shift();
    for (const t of rings) { const k = (now - t) / 1800; pen.globalAlpha = 0.3 * (1 - k); pen.lineWidth = 3 + 26 * (1 - k); pen.beginPath(); pen.arc(w / 2, h * 0.58, 60 + k * Math.hypot(w, h) * 0.6, 0, 7); pen.stroke(); }
  }
  if (S.on || level > 0.01 || rings.length) requestAnimationFrame(frame);
  else { running = false; cols.forEach((el) => el.style.setProperty('--l', 0)); $('#speaker').style.setProperty('--hit', 0); }
}
const seen = {};
new IntersectionObserver((es) => es.forEach((e) => { seen[e.target.id] = e.isIntersecting; })).observe($('#eq'));
new IntersectionObserver((es) => es.forEach((e) => { seen[e.target.id] = e.isIntersecting; })).observe($('#dj'));

/* ---- headphone list ---- */
let list, names;
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim();
function curve([name, g]) {
  $('#curvename').textContent = fill(D.ear.curve, { n: name });
  const x = (i) => 44 + i * 59, y = (v) => 150 - clamp(v, -15, 15) * 8.6;
  const p = g.map((v, i) => [x(i), y(v)]);
  let d = 'M' + p[0];
  for (let i = 0; i < 9; i++) { const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], e = p[Math.min(9, i + 2)]; d += 'C' + [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]].map((n) => n.toFixed(1)).join(' '); }
  $('#curve').innerHTML = '<path d="' + d + 'V150H44Z" fill="#1560ff" opacity=".18"/><path d="M44 150H575" stroke="#0b0e13" stroke-width="2"/><path d="' + d + '" fill="none" stroke="#1560ff" stroke-width="5" stroke-linecap="round"/>' +
    p.map(([a, b], i) => '<circle cx="' + a + '" cy="' + b + '" r="6" fill="#0b0e13"/><text x="' + a + '" y="' + (g[i] < 0 ? b + 25 : b - 13) + '" text-anchor="middle" font-weight="700">' + (g[i] > 0 ? '+' : '') + g[i] + '</text><text x="' + a + '" y="332" text-anchor="middle">' + (D.hz[i] < 1000 ? D.hz[i] : D.hz[i] / 1000 + 'K') + '</text>').join('') +
    '<text x="0" y="28" font-weight="700">' + D.ear.up + '</text><text x="0" y="296" font-weight="700">' + D.ear.down + '</text>';
}
function pick(b, row) { $$('#models button').forEach((o) => o.setAttribute('aria-pressed', o === b)); curve(row); }
const need = () => (list = list || fetch(D.assets + 'headphones.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((rows) => { names = rows.map((r) => ' ' + plain(r[0])); return rows; }).catch((e) => { list = null; throw e; }));
$$('#models button').forEach((b) => { b.onclick = async () => { try { const rows = await need(); pick(b, rows.find((r) => r[0] === b.textContent)); } catch (e) { $('#found').textContent = D.ear.fail; } }; });
const MANY = 8;
$('#model').addEventListener('focus', () => need().catch(() => {}));
$('#model').addEventListener('input', async (e) => {
  let rows; try { rows = await need(); } catch (err) { $('#found').textContent = D.ear.fail; return; }
  if (e.target.value !== $('#model').value) return;
  const q = plain($('#model').value), words = q.split(' ').filter(Boolean), tight = q.replaceAll(' ', '');
  if (!q) { $('#found').textContent = ''; return; }
  const hits = rows.filter((_, i) => words.every((w) => names[i].includes(w)) || (tight.length > 2 && names[i].replaceAll(' ', '').includes(tight))).sort((a, b) => a[0].length - b[0].length);
  $('#found').textContent = hits.length ? fill(D.ear.count, { n: hits.length }) + (hits.length > MANY ? D.comma + fill(D.ear.first, { m: MANY }) : '') : D.ear.none;
  if (!hits.length) return;
  $('#models').replaceChildren(...hits.slice(0, MANY).map((row) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = row[0]; b.onclick = () => pick(b, row); return b; }));
  pick($('#models button'), hits[0]);
});

/* ---- page ---- */
const folds = [...document.querySelectorAll('.menu, .langs')];
document.addEventListener('click', (e) => folds.forEach((d) => { if (d.open && (!d.contains(e.target) || e.target.closest('a'))) d.open = false; }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') folds.forEach((d) => { d.open = false; }); });
new IntersectionObserver(([e]) => $('.dock').classList.toggle('on', !e.isIntersecting && e.boundingClientRect.top < 0)).observe($('#take'));
buttons(); showKnobs(); curve(D.first); turn(2);
