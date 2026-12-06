(function () {
'use strict';
const D = window.__FX__;
const DAY = 864e5, BASES = ['USD', 'EUR'];
const C = D.countries;
const byIso = Object.fromEntries(C.map(c => [c.iso, c]));
const ALL = C.flatMap(c => BASES.map(b => c.iso + '_' + b));
const T0 = Float64Array.from(D.days, d => d * DAY);
const N0 = T0.length;
const RAW = Object.fromEntries(ALL.map(id => [id, Float64Array.from(D.series[id])]));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmtDate = d3.utcFormat('%d %b %Y'), fmtMonth = d3.utcFormat('%b %Y');
const xFmt = d => d3.utcFormat(d.getUTCMonth() === 0 ? '%Y' : "%b '%y")(d);
const events = D.events.map((e, i) => Object.assign({}, e, { n: i + 1, t: Date.parse(e.d + 'T00:00:00Z') }));

const LD = (D.leaders || []).map(l => Object.assign({}, l, { t0: Date.parse(l.start + 'T00:00:00Z'), t1: l.end ? Date.parse(l.end + 'T00:00:00Z') : Infinity }));
LD.forEach(l => { if (l.photo) new Image().src = 'img/leaders/' + l.photo; });
const leadersOf = iso => LD.filter(l => l.iso === iso);
const leaderAt = (iso, t) => { let r = null; for (const l of leadersOf(iso)) if (l.t0 <= t) r = l; return r; };
const LANE_H = 48;
const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, kids = []) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'text' ? n.textContent = v : n.setAttribute(k, v);
  kids.forEach(c => n.append(c)); return n;
};
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ccolor = iso => cssVar('--k' + (C.findIndex(c => c.iso === iso) % 6));
const parts = id => { const [iso, base] = id.split('_'); return { iso, base, c: byIso[iso] }; };
const sgn = (v, d = 1) => (v >= 0 ? '+' : '−') + d3.format('.' + d + 'f')(Math.abs(v)) + '%';
const fmtRate = v => d3.format(v >= 1000 ? ',.0f' : v >= 100 ? '.2f' : '.3f')(v);

/* ---------- daily volatility (90-day, annualised) ---------- */
function rollVol(a) {
  const out = new Float64Array(N0).fill(NaN), r2 = new Float64Array(N0), dd = new Float64Array(N0);
  for (let i = 1; i < N0; i++) { const r = Math.log(a[i] / a[i - 1]); r2[i] = r * r; dd[i] = (T0[i] - T0[i - 1]) / DAY; }
  let lo = 1, sr = 0, sd = 0;
  for (let i = 1; i < N0; i++) {
    sr += r2[i]; sd += dd[i];
    while (lo < i && T0[lo] <= T0[i] - 90 * DAY) { sr -= r2[lo]; sd -= dd[lo]; lo++; }
    if (T0[i] - T0[0] >= 60 * DAY) out[i] = Math.sqrt(sr / sd * 365) * 100;
  }
  return out;
}
const VOL = Object.fromEntries(ALL.map(id => [id, rollVol(RAW[id])]));

/* ---------- views: daily / weekly / monthly / quarterly / yearly ---------- */
const FREQ = { D: 'Daily', W: 'Weekly', M: 'Monthly', Q: 'Quarterly', Y: 'Yearly' };
const AGG = { avg: 'Average', end: 'End of period' };
const keyFn = {
  W: t => d3.utcMonday.floor(new Date(t)).getTime(),
  M: t => { const d = new Date(t); return d.getUTCFullYear() * 12 + d.getUTCMonth(); },
  Q: t => { const d = new Date(t); return d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3); },
  Y: t => new Date(t).getUTCFullYear(),
};
const viewCache = new Map();
function getView(freq, agg) {
  const ck = freq + agg; if (viewCache.has(ck)) return viewCache.get(ck);
  let v;
  if (freq === 'D') v = { key: ck, t: T0, n: N0, raw: RAW, vol: VOL };
  else {
    const kf = keyFn[freq], groups = []; let k0 = null, s = 0;
    for (let i = 0; i < N0; i++) { const k = kf(T0[i]); if (k !== k0) { if (k0 !== null) groups.push([s, i - 1]); s = i; k0 = k; } }
    groups.push([s, N0 - 1]);
    const n = groups.length, t = new Float64Array(n);
    groups.forEach(([, e], g) => t[g] = T0[e]);
    const collapse = a => {
      const o = new Float64Array(n).fill(NaN);
      groups.forEach(([a0, e], g) => {
        if (agg === 'end') { for (let i = e; i >= a0; i--) if (isFinite(a[i])) { o[g] = a[i]; break; } }
        else { let sum = 0, c = 0; for (let i = a0; i <= e; i++) if (isFinite(a[i])) { sum += a[i]; c++; } if (c) o[g] = sum / c; }
      });
      return o;
    };
    v = { key: ck, t, n, raw: Object.fromEntries(ALL.map(id => [id, collapse(RAW[id])])), vol: Object.fromEntries(ALL.map(id => [id, collapse(VOL[id])])) };
  }
  viewCache.set(ck, v); return v;
}
const bis = d3.bisector(d => d).right;
const idxAt = (t, view) => Math.max(0, Math.min(view.n - 1, bis(view.t, t) - 1));

/* ---------- measures ---------- */
const MEAS = {
  idx: { label: 'Strength index', unit: 'currency value, start of period = 100 (below 100 = weaker)', logOk: true,
    axis: d3.format('.0f'), fmt: v => d3.format('.1f')(v) },
  cum: { label: 'Change since start', unit: '% change in currency value since start of period (negative = weaker)', zero: true,
    axis: v => d3.format('+.0f')(v) + '%', fmt: v => sgn(v) },
  rate: { label: 'Exchange rate', unit: 'local currency per 1 USD / 1 EUR (higher = weaker)', logOk: true,
    axis: d => d3.format(d >= 1000 ? ',.0f' : d >= 10 ? '.0f' : '.1f')(d), fmt: fmtRate },
  yoy: { label: 'Year on year', unit: '% change in currency value over 12 months', zero: true,
    axis: v => d3.format('+.0f')(v) + '%', fmt: v => sgn(v) },
  vol: { label: 'Volatility', unit: 'realised volatility, 90 days, annualised (%)', floor0: true,
    axis: v => v + '%', fmt: v => d3.format('.1f')(v) + '%' },
  dd: { label: 'Drawdown', unit: '% below strongest level since start of period', zero: true,
    axis: v => d3.format('.0f')(v) + '%', fmt: v => sgn(v) },
};

/* ---------- state ---------- */
const state = {
  active: new Set([(C.find(c => c.name === 'Kenya') || C[0]).iso]),
  base: 'both', measures: ['idx'], leaders: true, freq: 'W', agg: 'avg', log: false,
  range: [T0[0], T0[N0 - 1]], tab: 'trend', ph: null, playing: false, dur: 9000,
  annot: true, hover: null, raceAll: true, mapBase: 'USD', heatIso: null, heatBase: 'USD',
};
state.heatIso = [...state.active][0];
const view = () => getView(state.freq, state.agg);
const bases = () => state.base === 'both' ? BASES : [state.base];
const activeIds = () => C.filter(c => state.active.has(c.iso)).flatMap(c => bases().map(b => c.iso + '_' + b));

function firstIdx(v, x0, a) { let i = Math.max(0, bis(v.t, x0 - 1)); while (i < v.n && !isFinite(a[i])) i++; return Math.min(i, v.n - 1); }
function valuesFor(v, id, measure, x0) {
  const a = v.raw[id], n = v.n, out = new Float64Array(n).fill(NaN);
  if (measure === 'rate') return Float64Array.from(a);
  if (measure === 'vol') return Float64Array.from(v.vol[id]);
  const i0 = firstIdx(v, x0, a), a0 = a[i0];
  if (measure === 'idx') for (let i = i0; i < n; i++) out[i] = 100 * a0 / a[i];
  else if (measure === 'cum') for (let i = i0; i < n; i++) out[i] = (a0 / a[i] - 1) * 100;
  else if (measure === 'dd') { let mx = -Infinity; for (let i = i0; i < n; i++) { const val = 1 / a[i]; mx = Math.max(mx, val); out[i] = (val / mx - 1) * 100; } }
  else if (measure === 'yoy') {
    let j = 0;
    for (let i = 0; i < n; i++) {
      while (j + 1 < n && v.t[j + 1] <= v.t[i] - 365.25 * DAY) j++;
      if (v.t[i] - v.t[0] >= 365.25 * DAY && v.t[j] <= v.t[i] - 365.25 * DAY) out[i] = (a[j] / a[i] - 1) * 100;
    }
  }
  return out;
}

/* ---------- tweened frame (one sub-frame per selected measure) ---------- */
const NaNs = n => new Float64Array(n).fill(NaN);
const logOn = mk => state.log && !!MEAS[mk].logOk;
function targetFrame() {
  const v = view(), [x0, x1] = state.range;
  const f = { n: v.n, key: v.key, x0, x1, alpha: {}, ms: {} };
  const act = new Set(activeIds());
  for (const id of ALL) f.alpha[id] = act.has(id) ? 1 : 0;
  for (const mk of state.measures) {
    const m = MEAS[mk], sub = { vals: {}, log: logOn(mk) };
    let lo = Infinity, hi = -Infinity;
    for (const id of ALL) {
      sub.vals[id] = act.has(id) ? valuesFor(v, id, mk, x0) : NaNs(v.n);
      if (act.has(id)) for (let i = 0; i < v.n; i++) {
        const val = sub.vals[id][i];
        if (v.t[i] >= x0 && v.t[i] <= x1 && isFinite(val)) { lo = Math.min(lo, val); hi = Math.max(hi, val); }
      }
    }
    if (!isFinite(lo)) { lo = 0; hi = 1; }
    if (m.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    if (sub.log) { sub.y0 = lo / 1.08; sub.y1 = hi * 1.08; }
    else { const pad = (hi - lo) * 0.08 || 1; sub.y0 = m.floor0 ? 0 : lo - pad; sub.y1 = hi + pad; }
    f.ms[mk] = sub;
  }
  return f;
}
let cur = null, tween = null;
function tweenTo(tg, dur = 700) {
  if (!cur || reduced || cur.n !== tg.n || cur.key !== tg.key) { tween && tween.stop(); cur = tg; redraw(); return; }
  const from = { x0: cur.x0, x1: cur.x1, alpha: { ...cur.alpha }, ms: cur.ms };
  tween && tween.stop();
  const t0 = performance.now();
  tween = d3.timer(() => {
    const p = Math.min(1, (performance.now() - t0) / dur), e = d3.easeCubicInOut(p), L = (a, b) => a + (b - a) * e;
    const f = { n: tg.n, key: tg.key, x0: L(from.x0, tg.x0), x1: L(from.x1, tg.x1), alpha: {}, ms: {} };
    for (const k of ALL) f.alpha[k] = L(from.alpha[k], tg.alpha[k]);
    for (const mk of state.measures) {
      const A = from.ms[mk], B = tg.ms[mk];
      if (!B) { tween.stop(); cur = targetFrame(); redraw(); return; }
      if (!A) { f.ms[mk] = B; continue; }
      const sub = { log: B.log, y0: L(A.y0, B.y0), y1: L(A.y1, B.y1), vals: {} };
      for (const k of ALL) {
        const a = A.vals[k], b = B.vals[k], o = NaNs(tg.n);
        for (let i = 0; i < tg.n; i++) o[i] = isFinite(a[i]) && isFinite(b[i]) ? a[i] + (b[i] - a[i]) * e : b[i];
        sub.vals[k] = o;
      }
      f.ms[mk] = sub;
    }
    cur = f; redraw(); if (p >= 1) tween.stop();
  });
}
const refresh = dur => tweenTo(targetFrame(), dur);

/* ---------- helpers ---------- */
function valAt(arr, t, v) {
  const i = idxAt(t, v), a = arr[i];
  if (i === v.n - 1 || t <= v.t[i]) return a;
  const b = arr[i + 1];
  return isFinite(a) && isFinite(b) ? a + (b - a) * (t - v.t[i]) / (v.t[i + 1] - v.t[i]) : a;
}
const headT = () => Math.min(state.ph ?? state.range[1], state.range[1]);
const focusIdx = () => state.hover ?? idxAt(headT(), view());
const tip = $('#tip');
function showTip(html, ev) {
  tip.innerHTML = html; tip.classList.add('on');
  const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
  let x = ev.clientX + pad, y = ev.clientY + pad;
  if (x + w > innerWidth - 8) x = ev.clientX - w - pad;
  if (y + h > innerHeight - 8) y = ev.clientY - h - pad;
  tip.style.left = Math.max(8, x) + 'px'; tip.style.top = Math.max(8, y) + 'px';
}
const hideTip = () => tip.classList.remove('on');
const visibleEvents = () => events.filter(e => e.t >= state.range[0] && e.t <= state.range[1] && (!e.scope || e.scope.some(s => state.active.has(s))));
/* cumulative change in currency value (%) from range start to time t, using the current view */
function cumAt(id, t) {
  const v = view(), a = v.raw[id], i0 = firstIdx(v, state.range[0], a);
  return (a[i0] / valAt(a, t, v) - 1) * 100;
}

/* ---------- KPI cards ---------- */
function renderKpis() {
  const box = $('#kpis'); box.replaceChildren();
  const v = view(), i = Math.min(focusIdx(), v.n - 1), t = v.t[i];
  const suffix = state.hover != null ? ' (hover)' : state.ph != null ? ' (playing)' : '';
  box.append(el('p', { class: 'asof', text: 'As of ' + fmtDate(new Date(t)) + suffix + ' · change since ' + fmtMonth(new Date(state.range[0])) + ' (▲ currency stronger, ▼ weaker)' }));
  C.filter(c => state.active.has(c.iso)).forEach(c => {
    const card = el('div', { class: 'kpi' }); card.style.setProperty('--c', ccolor(c.iso));
    card.append(el('div', { class: 'n', text: c.name + ' · ' + c.code }));
    bases().forEach(b => {
      const id = c.iso + '_' + b, a = v.raw[id], ch = (a[firstIdx(v, state.range[0], a)] / a[i] - 1) * 100;
      const row = el('div', { class: 'rw' });
      row.innerHTML = `<span><i class="sw ${b === 'EUR' ? 'eur' : ''}"></i>1 ${b} = <b>${fmtRate(a[i])}</b></span><span class="${ch >= 0 ? 'up' : 'down'}">${ch >= 0 ? '▲' : '▼'} ${d3.format('.1f')(Math.abs(ch))}%</span>`;
      card.append(row);
    });
    box.append(card);
  });
}

/* ---------- controls ---------- */
function seg(box, items, get, set, dis) {
  box.replaceChildren();
  items.forEach(([v, l]) => {
    const b = el('button', { text: l, 'data-v': v, 'aria-pressed': get() === v });
    b.onclick = () => { set(v); syncControls(); };
    box.append(b);
  });
}
function dropdown(box, id, groups, get, set) {
  box.replaceChildren();
  const sel = el('select', { id: 'sel-' + box.id });
  groups.forEach(([label, items]) => {
    const parent = label ? el('optgroup', { label }) : sel;
    items.forEach(([v, l]) => parent.append(el('option', { value: v, text: l })));
    if (label) sel.append(parent);
  });
  sel.value = get(); sel.onchange = () => { set(sel.value); syncControls(); };
  box.append(sel);
}
const PRESETS = [['all', 'All'], ['20', '20Y'], ['10', '10Y'], ['5', '5Y'], ['3', '3Y'], ['1', '1Y'], ['ytd', 'YTD']];
const EPISODES = [['2008-06-01', '2009-12-31', 'Global crisis'], ['2020-01-01', '2020-12-31', 'COVID-19'], ['2022-01-01', '2023-12-31', 'Dollar surge'], ['2023-06-01', '2024-12-31', '2023–24 swing']];
const endT = T0[N0 - 1];
function presetRange(p) {
  if (p === 'all') return [T0[0], endT];
  if (p === 'ytd') return [Date.UTC(new Date(endT).getUTCFullYear(), 0, 1), endT];
  return [Math.max(T0[0], d3.utcYear.offset(new Date(endT), -+p).getTime()), endT];
}
function buildControls() {
  const chips = $('#chips');
  C.forEach(c => {
    const b = el('button', { class: 'chip', 'data-k': c.iso, title: c.name + ' (' + c.code + ')' }, [el('i'), document.createTextNode(c.name + ' · ' + c.code)]);
    b.style.setProperty('--c', ccolor(c.iso));
    b.onclick = () => {
      if (state.active.has(c.iso)) { if (state.active.size > 1) state.active.delete(c.iso); } else state.active.add(c.iso);
      if (state.measures.includes('rate') && state.active.size > 1) state.log = true;
      syncControls(); if (state.tab === 'trend') buildStage(); refresh(500); renderKpis(); renderEvents();
    };
    chips.append(b);
  });
  seg($('#bases'), [['USD', 'US dollar'], ['EUR', 'Euro'], ['both', 'Both']], () => state.base, v => { state.base = v; refresh(500); renderKpis(); });
  buildMeasurePicker();
  dropdown($('#period'), 'p', [['Presets', PRESETS], ['Episodes', EPISODES.map(e => ['e' + e[0], e[2]])], ['', [['custom', 'Custom range']]]],
    () => periodValue(), v => { if (v === 'custom') return; if (v[0] === 'e') { const e = EPISODES.find(q => 'e' + q[0] === v); setRange([Date.parse(e[0]), Date.parse(e[1])]); } else setRange(presetRange(v)); });
  dropdown($('#freqs'), 'f', [[null, Object.entries(FREQ)]], () => state.freq, v => { state.freq = v; refresh(); renderKpis(); if (state.tab === 'data') buildStage(); });
  seg($('#aggs'), Object.entries(AGG), () => state.agg, v => { state.agg = v; refresh(); renderKpis(); });
  $('#log').onchange = e => { state.log = e.target.checked; refresh(600); };
  $('#theme').onclick = () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('fx-theme', document.documentElement.dataset.theme); } catch (e) {}
    buildControlsColors(); renderKpis(); redraw(); drawOverview();
  };
  $('#reset').onclick = () => {
    state.active = new Set([(C.find(c => c.name === 'Kenya') || C[0]).iso]); state.base = 'both'; state.measures = ['idx']; state.freq = 'W'; state.agg = 'avg';
    state.log = false; state.range = [T0[0], endT]; state.ph = null; if (state.tab === 'trend') buildStage(); applyMeasures(); moveBrush(); renderKpis(); renderEvents();
  };
  $('#annot').onchange = e => { state.annot = e.target.checked; redraw(); };
  $('#leaders').onchange = e => { state.leaders = e.target.checked; buildStage(); redraw(); renderScorecard(); };
  $('#speed').onchange = e => { state.dur = +e.target.value; };
  $('#play').onclick = () => state.playing ? pause() : play(false);
  $('#restart').onclick = () => play(true);
  $('#scrub').oninput = e => {
    pause(); const p = +e.target.value / 1000, [x0, x1] = state.range;
    state.ph = p >= 1 ? null : x0 + (x1 - x0) * p; renderKpis(); redraw();
  };
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
}
function periodValue() {
  const [a, b] = state.range;
  const p = PRESETS.find(q => { const r = presetRange(q[0]); return r[0] === a && r[1] === b; }); if (p) return p[0];
  const e = EPISODES.find(q => Date.parse(q[0]) === a && Date.parse(q[1]) === b); return e ? 'e' + e[0] : 'custom';
}
/* multi-select measure picker (checkbox list in a dropdown) */
function buildMeasurePicker() {
  const box = $('#measures'); box.replaceChildren();
  const btn = el('button', { type: 'button', class: 'msel', id: 'sel-measures', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' });
  const pop = el('div', { class: 'mpop', role: 'listbox', 'aria-multiselectable': 'true', hidden: '' });
  Object.entries(MEAS).forEach(([k, m]) => {
    const cb = el('input', { type: 'checkbox', value: k });
    const row = el('label', { class: 'mrow' }, [cb, el('span', { text: m.label })]);
    cb.onchange = () => {
      const on = cb.checked;
      if (on && !state.measures.includes(k)) state.measures = Object.keys(MEAS).filter(q => q === k || state.measures.includes(q));
      if (!on) { if (state.measures.length === 1) { cb.checked = true; return; } state.measures = state.measures.filter(q => q !== k); }
      if (on && k === 'rate' && state.active.size > 1) state.log = true;
      applyMeasures();
    };
    pop.append(row);
  });
  const foot = el('div', { class: 'mfoot' });
  const all = el('button', { type: 'button', class: 'ghost', text: 'Select all' }), one = el('button', { type: 'button', class: 'ghost', text: 'Index only' });
  all.onclick = () => { state.measures = Object.keys(MEAS); applyMeasures(); };
  one.onclick = () => { state.measures = ['idx']; applyMeasures(); };
  foot.append(all, one); pop.append(foot);
  btn.onclick = () => { const open = pop.hidden; pop.hidden = !open; btn.setAttribute('aria-expanded', open); };
  document.addEventListener('click', e => { if (!box.contains(e.target)) { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
  box.append(btn, pop);
}
function syncMeasurePicker() {
  const btn = $('#sel-measures'); if (!btn) return;
  const names = state.measures.map(k => MEAS[k].label);
  btn.textContent = names.length === 1 ? names[0] : names[0] + ' + ' + (names.length - 1) + ' more';
  btn.title = names.join(', ');
  document.querySelectorAll('#measures input').forEach(cb => cb.checked = state.measures.includes(cb.value));
}
function applyMeasures() {
  tween && tween.stop();
  if (!state.measures.some(k => MEAS[k].logOk)) state.log = false;
  syncControls();
  if (state.tab === 'trend') { cur = null; buildStage(); }
  cur = targetFrame(); redraw(); renderKpis(); renderEvents();
  if (state.tab === 'data') buildStage();
}
function buildControlsColors() { document.querySelectorAll('.chip').forEach(b => b.style.setProperty('--c', ccolor(b.dataset.k))); }
function syncControls() {
  document.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', state.active.has(b.dataset.k)));
  const mark = (sel, fn) => document.querySelectorAll(sel + ' button').forEach(b => b.setAttribute('aria-pressed', fn(b.dataset.v)));
  mark('#bases', v => v === state.base); mark('#aggs', v => v === state.agg);
  const setSel = (id, v) => { const x = document.querySelector('#' + id + ' select'); if (x) x.value = v; };
  syncMeasurePicker(); setSel('freqs', state.freq); setSel('period', periodValue());
  document.querySelectorAll('#aggs button').forEach(b => b.disabled = state.freq === 'D');
  const lg = $('#log'), okLog = state.measures.some(k => MEAS[k].logOk); lg.checked = state.log && okLog; lg.disabled = !okLog;
}
function setRange(r, fromBrush) {
  state.range = r;
  if (state.ph != null) state.ph = Math.max(r[0], Math.min(state.ph, r[1]));
  syncControls(); if (!fromBrush) moveBrush();
  refresh(fromBrush ? 120 : 700); renderEvents(); renderKpis();
  if (state.tab === 'data') buildStage();
}

/* ---------- playback ---------- */
let timer = null;
function play(fromStart) {
  if (state.tab === 'data') return;
  const [x0, x1] = state.range;
  if (fromStart || state.ph == null || state.ph >= x1) state.ph = x0;
  state.playing = true; syncPlay(); timer && timer.stop();
  let last = performance.now();
  timer = d3.timer(() => {
    const now = performance.now(), dt = Math.min(100, now - last); last = now;
    state.ph += (state.range[1] - state.range[0]) * dt / state.dur;
    if (state.ph >= state.range[1]) { state.ph = null; state.playing = false; timer.stop(); syncPlay(); }
    renderKpis(); redraw();
  });
}
function pause() { state.playing = false; timer && timer.stop(); syncPlay(); }
function syncPlay() {
  $('#play').textContent = state.playing ? '❚❚ Pause' : (state.ph == null ? '▶ Replay' : '▶ Resume');
  syncScrub();
}
function syncScrub() { const [x0, x1] = state.range; $('#scrub').value = state.ph == null ? 1000 : Math.round((state.ph - x0) / (x1 - x0) * 1000); }

/* ---------- tabs ---------- */
function setTab(t) {
  pause(); state.tab = t; state.hover = null; hideTip();
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
  const opts = $('#tabopts'); opts.replaceChildren();
  const isData = t === 'data';
  $('.play').style.display = isData ? 'none' : ''; $('#overview').style.display = isData ? 'none' : '';
  $('#annot').closest('label').style.display = t === 'trend' ? '' : 'none';
  $('#leaders').closest('label').style.display = t === 'trend' && LD.length ? '' : 'none';
  if (t === 'race') opts.append(segOpt('Countries', [[true, 'All countries'], [false, 'Selected only']], () => state.raceAll, v => { state.raceAll = v; }));
  if (t === 'map') opts.append(segOpt('Against', [['USD', 'US dollar'], ['EUR', 'Euro']], () => state.mapBase, v => { state.mapBase = v; }));
  if (t === 'heat') {
    opts.append(selOpt('Country', C.map(c => [c.iso, c.name]), () => state.heatIso, v => { state.heatIso = v; }));
    opts.append(segOpt('Against', [['USD', 'US dollar'], ['EUR', 'Euro']], () => state.heatBase, v => { state.heatBase = v; }));
  }
  buildStage(); drawOverview(); moveBrush(); renderEvents(); renderScorecard();
  if (!isData) play(true); else redraw();
  syncPlay();
}
function segOpt(label, opts, get, set) {
  const wrap = el('div', { class: 'group' }, [el('span', { class: 'lbl', text: label })]), s = el('div', { class: 'seg' });
  opts.forEach(([v, l]) => {
    const b = el('button', { text: l, 'aria-pressed': get() === v });
    b.onclick = () => { set(v); s.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); redraw(); };
    s.append(b);
  });
  wrap.append(s); return wrap;
}
function selOpt(label, opts, get, set) {
  const sel = el('select'); opts.forEach(([v, l]) => sel.append(el('option', { value: v, text: l })));
  sel.value = get(); sel.onchange = () => { set(sel.value); redraw(); };
  return el('div', { class: 'group' }, [el('span', { class: 'lbl', text: label }), sel]);
}

/* ---------- stage dispatch ---------- */
let S = null;
function buildStage() {
  const stage = $('#stage'); stage.replaceChildren(); S = null;
  ({ trend: buildTrend, race: buildRace, map: buildMap, heat: buildHeat, data: buildTable })[state.tab](stage);
}
function redraw() {
  if (!S || !cur) return;
  const stage = $('#stage');
  if (state.tab !== 'data' && Math.abs(Math.max(300, stage.clientWidth) - S.w) > 2) buildStage();
  if (state.tab === 'trend') renderScorecard();
  ({ trend: drawTrend, race: drawRace, map: drawMap, heat: drawHeat, data: () => {} })[state.tab]();
  syncScrub();
}
new ResizeObserver(() => { if (cur && S) { buildStage(); redraw(); drawOverview(); moveBrush(); } }).observe($('#stage'));

function svgBase(stage, hRatio, hMin, hMax, margin) {
  const w = Math.max(300, stage.clientWidth), h = Math.max(hMin, Math.min(hMax, w * hRatio));
  stage.style.minHeight = h + 'px';
  const svg = d3.select(stage).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('role', 'img');
  const iw = w - margin.l - margin.r, ih = h - margin.t - margin.b;
  return { svg, g: svg.append('g').attr('transform', `translate(${margin.l},${margin.t})`), w, h, iw, ih, margin };
}

/* ---------- TREND (one stacked panel per selected measure) ---------- */
function buildTrend(stage) {
  const narrow = stage.clientWidth < 640, k = state.measures.length;
  const margin = { t: 44, r: narrow ? 16 : 128, b: 34, l: 56 };
  stage.append(el('div', { class: 'lgd' }));
  const w = Math.max(300, stage.clientWidth);
  const ih = k === 1 ? Math.max(320, Math.min(500, w * 0.48)) - margin.t - margin.b : Math.max(150, Math.min(210, w * 0.2));
  const laneCs = state.leaders ? C.filter(c => state.active.has(c.iso) && leadersOf(c.iso).length) : [];
  const topExtra = laneCs.length ? laneCs.length * LANE_H + 6 : 0;
  const panelH = ih + margin.t + margin.b, H = topExtra + panelH * k;
  stage.style.minHeight = H + 'px';
  const svg = d3.select(stage).append('svg').attr('viewBox', `0 0 ${w} ${H}`).attr('role', 'img').attr('aria-label', 'Line charts of exchange-rate trends');
  const iw = w - margin.l - margin.r, uid = Math.random().toString(36).slice(2, 7);
  S = { svg, w, h: H, iw, ih, margin, narrow, panelH, uid, panels: [], laneCs, topExtra };
  const defs = svg.append('defs');
  [15, 17].forEach(r => defs.append('clipPath').attr('id', `cp${r}${uid}`).append('circle').attr('r', r));
  S.laneG = svg.append('g').attr('transform', `translate(${margin.l},2)`);
  state.measures.forEach((mk, pi) => {
    const g = svg.append('g').attr('transform', `translate(${margin.l},${topExtra + pi * panelH + margin.t})`), id = `clip${uid}${pi}`;
    g.append('clipPath').attr('id', id).append('rect').attr('x', -4).attr('y', -6).attr('width', iw + 8).attr('height', ih + 12);
    const P = { mk, pi, g,
      grid: g.append('g').attr('class', 'grid'),
      xax: g.append('g').attr('class', 'axis').attr('transform', `translate(0,${ih})`),
      yax: g.append('g').attr('class', 'axis'),
      ann: g.append('g').attr('clip-path', `url(#${id})`), lines: g.append('g').attr('clip-path', `url(#${id})`),
      heads: g.append('g'), labels: g.append('g'), evg: g.append('g'), hov: g.append('g').style('display', 'none'),
      ylab: g.append('text').attr('x', -margin.l + 4).attr('y', -28).style('font-weight', 600),
      wm: g.append('text').attr('class', 'datewm').attr('x', iw - 6).attr('y', ih - 14) };
    P.hov.append('line').attr('class', 'hl').attr('y1', 0).attr('y2', ih).attr('stroke', cssVar('--muted')).attr('stroke-dasharray', '3 3');
    g.append('rect').attr('width', iw).attr('height', ih).attr('fill', 'transparent').style('cursor', 'crosshair')
      .on('pointermove', ev => {
        const v = view(), t = S.x.invert(d3.pointer(ev, g.node())[0]).getTime(); let i = idxAt(t, v);
        if (i < v.n - 1 && t - v.t[i] > v.t[i + 1] - t) i++;
        if (v.t[i] < state.range[0] || v.t[i] > state.range[1]) return;
        state.hover = i; if (!state.playing) drawTrend(); renderKpis(); trendTip(ev, i);
      }).on('pointerleave', () => { state.hover = null; hideTip(); S.panels.forEach(q => q.hov.style('display', 'none')); renderKpis(); });
    S.panels.push(P);
  });
}
function trendTip(ev, i) {
  const v = view();
  let h = `<div class="h">${fmtDate(new Date(v.t[i]))}</div>`;
  state.measures.forEach(mk => {
    const m = MEAS[mk];
    if (state.measures.length > 1) h += `<div class="nt" style="margin:5px 0 2px;opacity:.7">${m.label}</div>`;
    activeIds().forEach(id => {
      const { c, base } = parts(id), val = cur.ms[mk].vals[id][i];
      h += `<div class="r"><span><i style="background:${ccolor(c.iso)}"></i>${c.code}/${base}</span><span>${isFinite(val) ? m.fmt(val) : 'n/a'}${mk !== 'rate' && state.measures.length === 1 ? ' · ' + fmtRate(v.raw[id][i]) : ''}</span></div>`;
    });
  });
  showTip(h, ev);
}

/* ---------- leaders: portraits, term dividers, term averages ---------- */
function portrait(parent, l, cx, cy, r, col, opacity = 1) {
  const g = parent.append('g').attr('transform', `translate(${cx},${cy})`).attr('opacity', opacity);
  g.append('circle').attr('r', r + 2).attr('fill', cssVar('--card')).attr('stroke', col).attr('stroke-width', 2.5);
  if (l.photo) g.append('image').attr('href', 'img/leaders/' + l.photo).attr('x', -r).attr('y', -r).attr('width', 2 * r).attr('height', 2 * r)
    .attr('preserveAspectRatio', 'xMidYMid slice').attr('clip-path', `url(#cp${r}${S.uid})`);
  else g.append('text').attr('text-anchor', 'middle').attr('dy', '.35em').style('fill', col).style('font-weight', 700).text(l.name[0]);
  g.append('title').text(l.name);
  return g;
}
function avgIn(arr, v, a, b) {
  let sum = 0, c = 0; const i0 = Math.max(0, bis(v.t, a - 1)), i1 = idxAt(b, v);
  for (let i = i0; i <= i1; i++) { if (v.t[i] < a || v.t[i] > b) continue; if (isFinite(arr[i])) { sum += arr[i]; c++; } }
  return c ? sum / c : NaN;
}
const termDone = (l, head) => l.t1 !== Infinity ? l.t1 <= head : state.ph == null;
function termTip(l, f, head, c) {
  const v = view(), a = Math.max(l.t0, f.x0), z = Math.min(l.t1, f.x1, head);
  let h = `<div class="h">${l.name}</div><div class="nt" style="margin:0 0 4px;opacity:.75">${c.name} · ${fmtMonth(new Date(Math.max(l.t0, T0[0])))} – ${l.t1 === Infinity ? 'present' : fmtMonth(new Date(l.t1))}</div>`;
  if (!termDone(l, head)) return h + '<div class="nt">Term in progress. Averages appear when it ends.</div>';
  state.measures.forEach(mk => {
    if (state.measures.length > 1) h += `<div class="nt" style="margin:5px 0 2px;opacity:.7">${MEAS[mk].label}</div>`;
    bases().forEach(b => { const id = c.iso + '_' + b, av = avgIn(f.ms[mk].vals[id], v, a, z);
      h += `<div class="r"><span><i style="background:${ccolor(c.iso)}"></i>Avg ${c.code}/${b}</span><span>${isFinite(av) ? MEAS[mk].fmt(av) : 'n/a'}</span></div>`; });
  });
  return h;
}
function drawLanes(x, f, head, playing) {
  const b = S; if (!b.laneG) return;
  b.laneG.selectAll('*').remove();
  const span = f.x1 - f.x0;
  b.laneCs.forEach((c, li) => {
    const y0 = li * LANE_H, col = ccolor(c.iso);
    b.laneG.append('text').attr('x', -b.margin.l + 4).attr('y', y0 + 28).style('fill', col).style('font-weight', 700).style('font-size', '11.5px').text(c.code);
    leadersOf(c.iso).forEach(l => {
      const a = Math.max(l.t0, f.x0), z = Math.min(l.t1, head, f.x1); if (z <= a) return;
      const xa = x(a), w = x(z) - xa, done = termDone(l, head);
      const g = b.laneG.append('g').style('cursor', 'help');
      g.append('rect').attr('x', xa).attr('y', y0 + 3).attr('width', w).attr('height', LANE_H - 10).attr('rx', 9).attr('fill', col).attr('opacity', .12);
      g.append('rect').attr('x', xa).attr('y', y0 + 3).attr('width', w).attr('height', LANE_H - 10).attr('rx', 9).attr('fill', 'none').attr('stroke', col).attr('opacity', .45);
      if (done && w >= 44) {
        const k = playing && l.t1 !== Infinity ? Math.max(0, Math.min(1, (head - l.t1) / (0.03 * span))) : 1, e = d3.easeCubicOut(k);
        portrait(g, l, xa + 24, y0 + LANE_H / 2 - 2 - (1 - e) * 10, 15, col, e);
        const room = Math.floor((w - 50) / 6.4);
        if (room >= 4) {
          g.append('text').attr('x', xa + 46).attr('y', y0 + 22).style('fill', cssVar('--ink')).style('font-weight', 700).style('font-size', '12px').attr('opacity', e).text(l.short.length > room ? l.short.slice(0, room - 1) + '…' : l.short);
          const yrs = fmtMonth(new Date(Math.max(l.t0, T0[0]))).slice(-4) + '–' + (l.t1 === Infinity ? 'now' : fmtMonth(new Date(l.t1)).slice(-4));
          if (room >= 9) g.append('text').attr('x', xa + 46).attr('y', y0 + 35).style('font-size', '10.5px').attr('opacity', e).text(yrs);
        }
      }
      if (l.t1 !== Infinity && l.t1 <= head && l.t1 > f.x0 && l.t1 < f.x1)
        b.laneG.append('line').attr('x1', x(l.t1)).attr('x2', x(l.t1)).attr('y1', y0 + 1).attr('y2', y0 + LANE_H - 5).attr('stroke', col).attr('stroke-width', 2);
      g.on('pointermove', ev => showTip(termTip(l, f, head, c), ev)).on('pointerleave', hideTip);
    });
  });
}
function drawTermAverages(P, sub, m, x, y, f, head, v) {
  C.filter(c => state.active.has(c.iso)).forEach(c => leadersOf(c.iso).forEach(l => {
    if (!termDone(l, head)) return;
    const a = Math.max(l.t0, f.x0), z = Math.min(l.t1, f.x1);
    if (z <= a || (l.t1 !== Infinity && (l.t1 <= f.x0))) return;
    const xa = x(a), xz = x(z), col = ccolor(c.iso);
    if (l.t1 !== Infinity && l.t1 > f.x0 && l.t1 < f.x1) P.ann.append('line').attr('x1', xz).attr('x2', xz).attr('y1', 0).attr('y2', S.ih).attr('stroke', col).attr('stroke-width', 1.6).attr('opacity', .7);
    const items = [];
    bases().forEach(b => {
      const id = c.iso + '_' + b, av = avgIn(sub.vals[id], v, a, z);
      if (!isFinite(av)) return;
      const yy = y(av);
      P.labels.append('line').attr('x1', xa).attr('x2', xz).attr('y1', yy).attr('y2', yy).attr('stroke', col).attr('stroke-width', 2).attr('stroke-dasharray', '1 4').attr('stroke-linecap', 'round');
      items.push({ yy, text: 'Ø ' + m.fmt(av) });
    });
    if (xz - xa < 54) return;
    items.sort((p, q) => p.yy - q.yy);
    for (let i = 1; i < items.length; i++) if (items[i].yy - items[i - 1].yy < 13) items[i].yy = items[i - 1].yy + 13;
    items.forEach(it => P.labels.append('text').attr('x', (xa + xz) / 2).attr('y', it.yy - 5).attr('text-anchor', 'middle')
      .style('fill', col).style('font-weight', 700).style('font-size', '11px').style('paint-order', 'stroke').style('stroke', cssVar('--card')).style('stroke-width', '3px').text(it.text));
  }));
}
function renderScorecard() {
  const box = $('#scorecard'); if (!box) return;
  if (state.tab !== 'trend' || !LD.length || !state.leaders) { box.replaceChildren(); box._key = ''; return; }
  const head = headT(), rows = [];
  C.filter(c => state.active.has(c.iso)).forEach(c => leadersOf(c.iso).forEach(l => {
    const lo = Math.max(l.t0, state.range[0], T0[0]), hi = Math.min(l.t1, state.range[1], endT);
    if (hi <= lo || !termDone(l, head)) return;
    rows.push({ c, l, lo, hi });
  }));
  const key = rows.map(r => r.l.name).join('|') + '|' + state.base + '|' + state.range.join();
  if (box._key === key) return; box._key = key;
  box.replaceChildren();
  if (!rows.length) return;
  const bs = bases(), tr = el('tr');
  ['Leader', 'Term (within period)'].forEach(h => tr.append(el('th', { text: h })));
  bs.forEach(b => { tr.append(el('th', { text: 'Avg 1 ' + b })); tr.append(el('th', { text: 'Value change vs ' + b })); });
  tr.append(el('th', { text: 'Avg volatility' }));
  const tb = el('tbody');
  rows.forEach(({ c, l, lo, hi }) => {
    const i0 = Math.max(0, bis(T0, lo - 1)), i1 = idxAt(hi, { t: T0, n: N0 }), row = el('tr');
    const first = el('td'); first.style.setProperty('--c', ccolor(c.iso));
    first.innerHTML = (l.photo ? `<img src="img/leaders/${l.photo}" alt="">` : '') + `<b>${l.name}</b> <small>${c.code}</small>`;
    row.append(first, el('td', { text: fmtMonth(new Date(lo)) + ' – ' + (l.t1 === Infinity || l.t1 > endT ? 'present' : fmtMonth(new Date(l.t1))) }));
    bs.forEach(b => {
      const a = RAW[c.iso + '_' + b]; let sum = 0, cnt = 0; for (let i = i0; i <= i1; i++) { sum += a[i]; cnt++; }
      const ch = (a[i0] / a[i1] - 1) * 100;
      row.append(el('td', { text: fmtRate(sum / cnt) }));
      const td = el('td', { class: ch >= 0 ? 'up' : 'down', text: (ch >= 0 ? '▲ ' : '▼ ') + d3.format('.1f')(Math.abs(ch)) + '%' }); row.append(td);
    });
    const vv = VOL[c.iso + '_' + bs[0]]; let vs = 0, vc = 0; for (let i = i0; i <= i1; i++) if (isFinite(vv[i])) { vs += vv[i]; vc++; }
    row.append(el('td', { text: vc ? d3.format('.1f')(vs / vc) + '%' : '–' }));
    tb.append(row);
  });
  box.append(el('h3', { text: "Leaders' scorecard" }), el('div', { class: 'tablewrap' }, [el('table', {}, [el('thead', {}, [tr]), tb])]),
    el('p', { class: 'note', text: 'Completed terms only, clipped to the selected period. Value change = how much the currency gained (▲) or lost (▼) against the dollar or euro between the start and end of the term. Volatility is the average 90-day annualised figure.' }));
}
function drawTrend() {
  const f = cur, v = view();
  if (f.n !== v.n || !S.panels) return;
  const b = S, x = d3.scaleUtc().domain([f.x0, f.x1]).range([0, b.iw]);
  S.x = x;
  const lg = $('.lgd');
  if (lg) lg.innerHTML = state.base === 'both' ? '<span><i></i>vs US dollar</span><span><i class="d"></i>vs euro</span>' : '<span>Showing ' + (state.base === 'USD' ? 'US dollar' : 'euro') + ' pairs</span>';
  const head = headT(), playing = state.ph != null;
  drawLanes(x, f, head, playing);
  S.panels.forEach(P => {
    const sub = f.ms[P.mk]; if (!sub) return;
    const m = MEAS[P.mk], mi = state.measures.length > 1;
    const y = (sub.log ? d3.scaleLog() : d3.scaleLinear()).domain([sub.y0, sub.y1]).range([b.ih, 0]);
    const yt = sub.log ? y.ticks().filter(t => /^[125]/.test(String(+t.toPrecision(1)))) : y.ticks(mi ? 4 : 6);
    P.grid.call(d3.axisLeft(y).tickValues(yt).tickSize(-b.iw).tickFormat(''));
    P.yax.call(d3.axisLeft(y).tickValues(yt).tickFormat(m.axis).tickSize(0).tickPadding(8));
    P.xax.call(d3.axisBottom(x).ticks(Math.max(3, b.iw / 90)).tickFormat(xFmt).tickSizeOuter(0));
    P.ylab.text((mi ? m.label + ': ' : '') + m.unit + (sub.log ? ' · log scale' : ''));
    P.ann.selectAll('*').remove(); P.evg.selectAll('*').remove();
    if (m.zero) P.ann.append('line').attr('x1', 0).attr('x2', b.iw).attr('y1', y(0)).attr('y2', y(0)).attr('stroke', cssVar('--muted'));
    if (P.mk === 'idx') P.ann.append('line').attr('x1', 0).attr('x2', b.iw).attr('y1', y(100)).attr('y2', y(100)).attr('stroke', cssVar('--muted')).attr('stroke-dasharray', '2 4');
    if (state.annot) visibleEvents().filter(e => !playing || e.t <= head).forEach(e => {
      const xe = x(e.t); if (xe < -2 || xe > b.iw + 2) return;
      P.ann.append('line').attr('x1', xe).attr('x2', xe).attr('y1', 0).attr('y2', b.ih).attr('stroke', cssVar('--muted')).attr('stroke-dasharray', '4 4').attr('opacity', .8);
      if (P.pi === 0) {
        const g = P.evg.append('g').attr('class', 'evt').attr('transform', `translate(${xe},-11)`);
        g.append('circle').attr('r', 8); g.append('text').attr('dy', '.35em').text(e.n);
        g.append('title').text(e.label + ': ' + e.text);
      }
    });
    P.lines.selectAll('*').remove(); P.heads.selectAll('*').remove(); P.labels.selectAll('*').remove();
    const line = d3.line().defined(d => isFinite(d[1])).x(d => x(d[0])).y(d => y(d[1]));
    const lo = Math.max(0, idxAt(f.x0, v) - 2), hi = idxAt(head, v), stride = Math.max(1, Math.ceil((hi - lo + 1) / (b.iw * 1.3)));
    const lab = [], shown = new Set();
    for (const id of ALL) {
      const a = f.alpha[id]; if (a < 0.02) continue;
      const { c, base } = parts(id), arr = sub.vals[id], col = ccolor(c.iso), pts = [];
      for (let s = lo; s <= hi; s += stride) {
        const e = Math.min(hi, s + stride - 1);
        if (stride === 1) { pts.push([v.t[s], arr[s]]); continue; }
        let mn = -1, mx = -1;
        for (let i = s; i <= e; i++) if (isFinite(arr[i])) { if (mn < 0 || arr[i] < arr[mn]) mn = i; if (mx < 0 || arr[i] > arr[mx]) mx = i; }
        if (mn < 0) { pts.push([v.t[s], NaN]); continue; }
        (mn <= mx ? [mn, mx] : [mx, mn]).forEach((i, k, q) => { if (k === 0 || i !== q[0]) pts.push([v.t[i], arr[i]]); });
      }
      const hv = valAt(arr, head, v);
      if (playing && pts.length && head > pts[pts.length - 1][0]) pts.push([head, hv]);
      P.lines.append('path').attr('class', 'line').attr('stroke', col).attr('opacity', a).attr('d', line(pts)).attr('stroke-dasharray', base === 'EUR' ? '7 5' : null);
      if (isFinite(hv) && head >= f.x0 && head <= f.x1) {
        const cx = x(head), cy = y(hv);
        if (playing && !reduced) P.heads.append('circle').attr('class', 'pulse').attr('cx', cx).attr('cy', cy).attr('r', 5).attr('fill', col).attr('opacity', a * .5);
        const ld = state.leaders && !shown.has(c.iso) ? leaderAt(c.iso, head) : null;
        if (ld) { shown.add(c.iso); portrait(P.heads, ld, cx, cy, 15, col, a); }
        else P.heads.append('circle').attr('cx', cx).attr('cy', cy).attr('r', 4.5).attr('fill', col).attr('stroke', cssVar('--card')).attr('stroke-width', 2).attr('opacity', a);
        lab.push({ y: cy, cx: cx + (state.leaders && LD.length ? 14 : 0), col, a, text: c.code + '/' + base + '  ' + m.fmt(hv) });
      }
    }
    if (state.leaders) drawTermAverages(P, sub, m, x, y, f, head, v);
    if (!b.narrow) {
      lab.sort((p, q) => p.y - q.y);
      for (let i = 1; i < lab.length; i++) if (lab[i].y - lab[i - 1].y < 14) lab[i].y = lab[i - 1].y + 14;
      lab.forEach(l => P.labels.append('text').attr('x', Math.min(l.cx + 9, b.iw + (state.leaders && LD.length ? 24 : 6))).attr('y', l.y + 4).style('fill', l.col).style('font-weight', 600).style('font-size', '12px').attr('opacity', l.a).text(l.text));
    }
    P.wm.text(fmtMonth(new Date(head))).style('display', playing && P.pi === 0 ? '' : 'none');
    if (state.hover != null && !playing) {
      const i = Math.min(state.hover, v.n - 1), hx = x(v.t[i]);
      P.hov.style('display', null).select('.hl').attr('x1', hx).attr('x2', hx);
      P.hov.selectAll('circle').remove();
      activeIds().forEach(id => { const val = sub.vals[id][i]; if (isFinite(val)) P.hov.append('circle').attr('cx', hx).attr('cy', y(val)).attr('r', 4).attr('fill', ccolor(parts(id).iso)).attr('stroke', cssVar('--card')).attr('stroke-width', 1.5); });
    } else P.hov.style('display', 'none');
  });
}
function renderEvents() {
  const ol = $('#events'); ol.replaceChildren();
  if (state.tab !== 'trend') return;
  visibleEvents().forEach(e => {
    const s = el('span'); s.innerHTML = `<strong>${e.label}</strong> (${fmtMonth(new Date(e.t))}). ${e.text}`;
    ol.append(el('li', {}, [el('span', { class: 'badge', text: e.n }), s]));
  });
}

/* ---------- RACE ---------- */
function raceIds() {
  const cs = state.raceAll ? C : C.filter(c => state.active.has(c.iso));
  return cs.flatMap(c => bases().map(b => c.iso + '_' + b));
}
function buildRace(stage) {
  const margin = { t: 14, r: 70, b: 30, l: 150 };
  const ids = raceIds(), rh = 34;
  const b = svgBase(stage, 0.1, ids.length * rh + 60, 520, margin); b.rh = rh;
  b.svg.attr('aria-label', 'Ranking of currencies by change since start of period');
  S = Object.assign(b, { pos: {}, axis: b.g.append('g').attr('class', 'axis').attr('transform', `translate(0,${b.ih})`),
    zero: b.g.append('line').attr('y1', 0).attr('y2', b.ih).attr('stroke', cssVar('--muted')),
    bars: b.g.append('g'), wm: b.g.append('text').attr('class', 'datewm').attr('x', b.iw).attr('y', b.ih - 8) });
}
function drawRace() {
  const b = S, v = view(), head = headT(), playing = state.ph != null, ids = raceIds();
  const vals = ids.map(id => ({ id, v: cumAt(id, head) })).sort((p, q) => q.v - p.v);
  let lo = 0, hi = 0;
  ids.forEach(id => { const a = v.raw[id], i0 = firstIdx(v, state.range[0], a);
    for (let i = i0; i < v.n; i++) if (v.t[i] <= state.range[1]) { const c = (a[i0] / a[i] - 1) * 100; lo = Math.min(lo, c); hi = Math.max(hi, c); } });
  const x = d3.scaleLinear().domain([lo * 1.08, hi * 1.08 || 1]).range([0, b.iw]);
  const rh = Math.min(b.rh, b.ih / ids.length);
  b.zero.attr('x1', x(0)).attr('x2', x(0));
  b.axis.call(d3.axisBottom(x).ticks(6).tickFormat(d => d3.format('+.0f')(d) + '%').tickSizeOuter(0));
  const sel = b.bars.selectAll('g.row').data(vals, d => d.id);
  const ent = sel.enter().append('g').attr('class', 'row');
  ent.append('rect').attr('rx', 4); ent.append('text').attr('class', 'nm').attr('x', -10).attr('text-anchor', 'end').style('font-size', '12.5px').style('fill', cssVar('--ink'));
  ent.append('text').attr('class', 'vl').style('font-size', '12.5px').style('font-weight', 600).style('fill', cssVar('--ink'));
  sel.exit().remove();
  b.bars.selectAll('g.row').data(vals, d => d.id).each(function (d, i) {
    const { c, base } = parts(d.id), g = d3.select(this);
    const ty = i * rh, p = b.pos[d.id] ?? ty; b.pos[d.id] = p + (ty - p) * (reduced ? 1 : 0.22);
    g.attr('transform', `translate(0,${b.pos[d.id]})`);
    const x0 = Math.min(x(0), x(d.v)), w = Math.abs(x(d.v) - x(0));
    g.select('rect').attr('x', x0).attr('y', 4).attr('height', rh - 8).attr('width', w).attr('fill', ccolor(c.iso)).attr('opacity', base === 'EUR' ? .55 : .95);
    g.select('.nm').attr('y', rh / 2 + 4).text(c.name + ' vs ' + base);
    g.select('.vl').attr('y', rh / 2 + 4).attr('x', d.v >= 0 ? x(d.v) + 6 : x(d.v) - 6).attr('text-anchor', d.v >= 0 ? 'start' : 'end').text(sgn(d.v));
  });
  b.wm.text(fmtMonth(new Date(head))).style('display', playing ? '' : 'none');
}

/* ---------- MAP ---------- */
function buildMap(stage) {
  const margin = { t: 6, r: 6, b: 6, l: 6 };
  const b = svgBase(stage, 0.62, 360, 560, margin);
  b.svg.attr('aria-label', 'Map of East Africa with bubbles showing currency change');
  const placed = C.filter(c => c.lon != null);
  const geo = { type: 'MultiPoint', coordinates: placed.flatMap(c => [[c.lon - 5, c.lat - 4.5], [c.lon + 5, c.lat + 4.5]]) };
  const proj = d3.geoEquirectangular().fitExtent([[10, 10], [b.iw - 10, b.ih - 10]], geo);
  const path = d3.geoPath(proj);
  const cid = 'mc' + Math.random().toString(36).slice(2, 6);
  b.g.append('clipPath').attr('id', cid).append('rect').attr('width', b.iw).attr('height', b.ih);
  const back = b.g.append('g').attr('clip-path', `url(#${cid})`);
  back.append('path').attr('d', path(d3.geoGraticule().step([2, 2])())).attr('fill', 'none').attr('stroke', cssVar('--grid')).attr('stroke-width', 1);
  if (D.geo) back.append('g').selectAll('path').data(D.geo.features || [D.geo]).join('path').attr('d', path).attr('fill', cssVar('--grid')).attr('stroke', cssVar('--muted')).attr('stroke-width', .8).attr('opacity', .8);
  else b.g.append('text').attr('x', 12).attr('y', b.ih - 8).text('Bubbles sit at country centres; no borders are drawn (add data/boundaries.geojson to show them).');
  S = Object.assign(b, { proj, placed, bub: b.g.append('g'), wm: b.g.append('text').attr('class', 'datewm').attr('x', b.iw - 6).attr('y', 54) });
}
function drawMap() {
  const b = S, head = headT(), playing = state.ph != null, base = state.mapBase;
  const vals = b.placed.map(c => ({ c, v: cumAt(c.iso + '_' + base, head) }));
  const v = view(); let lim = 1;
  b.placed.forEach(c => { const a = v.raw[c.iso + '_' + base], i0 = firstIdx(v, state.range[0], a);
    for (let i = i0; i < v.n; i++) if (v.t[i] <= state.range[1]) lim = Math.max(lim, Math.abs((a[i0] / a[i] - 1) * 100)); });
  const r = d3.scaleSqrt().domain([0, lim]).range([16, Math.min(70, b.iw / 7)]);
  const col = d3.scaleDiverging(t => d3.interpolateRdBu(t)).domain([-lim, 0, lim]).clamp(true);
  b.bub.selectAll('*').remove();
  vals.forEach(({ c, v: val }) => {
    const [px, py] = b.proj([c.lon, c.lat]), on = state.active.has(c.iso), rad = r(Math.abs(val));
    const g = b.bub.append('g').attr('opacity', on ? 1 : .55);
    g.append('circle').attr('cx', px).attr('cy', py).attr('r', rad).attr('fill', col(val)).attr('fill-opacity', .85).attr('stroke', cssVar('--ink')).attr('stroke-width', on ? 2 : 1);
    g.append('text').attr('x', px).attr('y', py + 4).attr('text-anchor', 'middle').style('font-weight', 700).style('font-size', '13px')
      .style('fill', d3.hcl(col(val)).l > 62 ? '#1d2320' : '#fff').text(sgn(val, 0));
    g.append('text').attr('x', px).attr('y', py + rad + 16).attr('text-anchor', 'middle').style('fill', cssVar('--ink')).style('font-size', '13px').style('font-weight', 600).text(c.name + ' · ' + c.code);
    g.on('pointermove', ev => showTip(`<div class="h">${c.name} (${c.code}) vs ${base}</div><div class="r"><span>Change since ${fmtMonth(new Date(state.range[0]))}</span><span>${sgn(val)}</span></div><div class="r"><span>Rate</span><span>${fmtRate(valAt(v.raw[c.iso + '_' + base], head, v))}</span></div>`, ev)).on('pointerleave', hideTip);
  });
  const lw = Math.min(240, b.iw - 20), lg = b.bub.append('g').attr('transform', `translate(12,12)`);
  const gid = 'mg' + (S.gid = S.gid || Math.random().toString(36).slice(2, 6));
  const grad = lg.append('defs').append('linearGradient').attr('id', gid);
  d3.range(0, 1.01, .1).forEach(t => grad.append('stop').attr('offset', t * 100 + '%').attr('stop-color', col(-lim + t * 2 * lim)));
  lg.append('rect').attr('width', lw).attr('height', 9).attr('rx', 3).attr('fill', `url(#${gid})`);
  lg.append('text').attr('y', 24).text(sgn(-lim, 0) + ' (weaker)');
  lg.append('text').attr('x', lw).attr('y', 24).attr('text-anchor', 'end').text('(stronger) ' + sgn(lim, 0));
  lg.append('text').attr('y', 40).text('Change in currency value vs ' + base + ' since ' + fmtMonth(new Date(state.range[0])));
  b.wm.text(fmtMonth(new Date(head))).style('display', playing ? '' : 'none');
}

/* ---------- HEATMAP (monthly change) ---------- */
function buildHeat(stage) {
  const margin = { t: 30, r: 16, b: 56, l: 48 };
  const b = svgBase(stage, 0.52, 340, 560, margin);
  b.svg.attr('aria-label', 'Heatmap of monthly change by year and month');
  S = Object.assign(b, { cells: b.g.append('g'), axes: b.g.append('g'), leg: b.g.append('g').attr('transform', `translate(0,${b.ih + 22})`) });
}
function drawHeat() {
  const b = S, id = state.heatIso + '_' + state.heatBase, head = headT();
  const mv = getView('M', 'end'), a = mv.raw[id];
  const chg = new Map();
  for (let i = 1; i < mv.n; i++) { const d = new Date(mv.t[i]); chg.set(d.getUTCFullYear() + '-' + d.getUTCMonth(), { v: (a[i - 1] / a[i] - 1) * 100, t: mv.t[i] }); }
  const y0 = new Date(T0[0]).getUTCFullYear(), y1 = new Date(endT).getUTCFullYear(), years = d3.range(y0, y1 + 1);
  const cw = b.iw / 12, ch = b.ih / years.length;
  const lim = d3.quantile([...chg.values()].map(d => Math.abs(d.v)).sort(d3.ascending), 0.97) || 3;
  const colr = d3.scaleDiverging(t => d3.interpolateRdBu(t)).domain([-lim, 0, lim]).clamp(true);
  b.cells.selectAll('*').remove(); b.axes.selectAll('*').remove(); b.leg.selectAll('*').remove();
  d3.range(12).forEach(i => b.axes.append('text').attr('x', i * cw + cw / 2).attr('y', -10).attr('text-anchor', 'middle').text(d3.utcFormat('%b')(Date.UTC(2020, i, 1))));
  years.forEach((yr, j) => b.axes.append('text').attr('x', -8).attr('y', j * ch + ch / 2 + 4).attr('text-anchor', 'end').text(yr));
  years.forEach((yr, j) => d3.range(12).forEach(i => {
    const d = chg.get(yr + '-' + i); if (!d) return;
    const reveal = d.t <= head, inR = d.t >= state.range[0] && d.t <= state.range[1];
    const g = b.cells.append('g').attr('opacity', !reveal ? 0 : inR ? 1 : .25);
    const rect = g.append('rect').attr('x', i * cw + 1).attr('y', j * ch + 1).attr('width', cw - 2).attr('height', ch - 2).attr('rx', 3).attr('fill', colr(d.v));
    if (cw > 44 && ch > 15) g.append('text').attr('x', i * cw + cw / 2).attr('y', j * ch + ch / 2 + 4).attr('text-anchor', 'middle').style('fill', d3.hcl(colr(d.v)).l > 60 ? '#1d2320' : '#fff').style('font-size', '10.5px').text(d3.format('+.1f')(d.v));
    rect.on('pointermove', ev => showTip(`<div class="h">${fmtMonth(new Date(d.t))} · ${byIso[state.heatIso].code}/${state.heatBase}</div><div class="r"><span>Month change in currency value</span><span>${sgn(d.v, 2)}</span></div>`, ev)).on('pointerleave', hideTip);
  }));
  const gid = 'hg' + (S.gid = S.gid || Math.random().toString(36).slice(2, 6)), lg = b.leg.append('defs').append('linearGradient').attr('id', gid);
  d3.range(0, 1.01, .1).forEach(t => lg.append('stop').attr('offset', t * 100 + '%').attr('stop-color', colr(-lim + t * 2 * lim)));
  const lw = Math.min(260, b.iw);
  b.leg.append('rect').attr('width', lw).attr('height', 9).attr('rx', 3).attr('fill', `url(#${gid})`);
  b.leg.append('text').attr('y', 24).text(d3.format('+.1f')(-lim) + '% (weaker)');
  b.leg.append('text').attr('x', lw).attr('y', 24).attr('text-anchor', 'end').text('(stronger) ' + d3.format('+.1f')(lim) + '%');
}

/* ---------- TABLE ---------- */
function buildTable(stage) {
  S = { w: 0 };
  const v = view(), ids = activeIds(), [x0, x1] = state.range;
  const cols = state.measures.flatMap(mk => ids.map(id => ({ mk, id, m: MEAS[mk], vals: valuesFor(v, id, mk, x0) })));
  const idx = []; for (let i = 0; i < v.n; i++) if (v.t[i] >= x0 && v.t[i] <= x1) idx.push(i);
  const shown = idx.slice(-400).reverse();
  const bar = el('div', { class: 'tabopts' });
  const dl = el('button', { class: 'ghost', text: '⬇ Download daily CSV (selected countries, this period)' });
  dl.onclick = () => {
    const cols = C.filter(c => state.active.has(c.iso)).flatMap(c => BASES.map(b => c.iso + '_' + b));
    const lines = [['date', ...cols.map(id => { const { c, base } = parts(id); return `${c.code}_per_${base}`; }), 'EURUSD_implied'].join(',')];
    for (let i = 0; i < N0; i++) if (T0[i] >= x0 && T0[i] <= x1) lines.push([new Date(T0[i]).toISOString().slice(0, 10), ...cols.map(id => RAW[id][i]), D.eurusd[i]].join(','));
    el('a', { href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })), download: 'ea_fx_selection.csv' }).click();
  };
  bar.append(dl, el('span', { class: 'lbl', text: `${FREQ[state.freq]}${state.freq === 'D' ? '' : ', ' + AGG[state.agg].toLowerCase()} · ${state.measures.map(k => MEAS[k].label).join(', ')} · showing latest ${shown.length} of ${idx.length} rows` }));
  const t = el('table'), tr = el('tr', {}, [el('th', { text: 'Date' })]);
  cols.forEach(({ id, mk }) => { const { c, base } = parts(id); tr.append(el('th', { text: c.code + '/' + base + (state.measures.length > 1 ? ' · ' + MEAS[mk].label : '') })); });
  t.append(el('thead', {}, [tr]));
  const tb = el('tbody');
  shown.forEach(i => {
    const row = el('tr', {}, [el('td', { text: fmtDate(new Date(v.t[i])) })]);
    cols.forEach(({ m, vals }) => row.append(el('td', { text: isFinite(vals[i]) ? m.fmt(vals[i]) : '–' })));
    tb.append(row);
  });
  t.append(tb); stage.append(bar, el('div', { class: 'tablewrap' }, [t]));
}

/* ---------- overview brush ---------- */
let brush = null, ovx = null, ovg = null;
function drawOverview() {
  const box = $('#overview'); box.replaceChildren();
  if (state.tab === 'data') return;
  const w = Math.max(300, $('#stage').clientWidth), h = 64, ml = 56, mr = state.tab === 'trend' && w >= 640 ? 128 : 16;
  const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${w} ${h}`);
  ovx = d3.scaleUtc().domain([T0[0], endT]).range([ml, w - mr]);
  const id = [...state.active][0] + '_USD', a = RAW[id], lg = Array.from(a, Math.log);
  const y = d3.scaleLinear().domain(d3.extent(lg)).range([h - 20, 6]);
  const ptsLine = d3.line().x((_, i) => ovx(T0[i])).y(d => y(d));
  svg.append('path').attr('d', d3.area().x((_, i) => ovx(T0[i])).y0(h - 20).y1(d => y(d))(lg)).attr('fill', cssVar('--muted')).attr('opacity', .2);
  svg.append('path').attr('d', ptsLine(lg)).attr('fill', 'none').attr('stroke', cssVar('--muted')).attr('stroke-width', 1);
  svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${h - 20})`).call(d3.axisBottom(ovx).ticks(w / 90).tickSizeOuter(0));
  brush = d3.brushX().extent([[ml, 0], [w - mr, h - 20]]).on('brush end', ev => {
    if (!ev.sourceEvent) return;
    if (!ev.selection) { moveBrush(); return; }
    const r = ev.selection.map(ovx.invert).map(d => d.getTime());
    if (r[1] - r[0] < 60 * DAY) return;
    state.range = r; if (state.ph != null) state.ph = Math.max(r[0], Math.min(state.ph, r[1]));
    syncControls(); refresh(100); if (ev.type === 'end') { renderEvents(); renderKpis(); }
  });
  ovg = svg.append('g').call(brush);
  ovg.select('.selection').attr('fill', cssVar('--accent')).attr('fill-opacity', .2).attr('stroke', cssVar('--accent'));
  moveBrush();
}
function moveBrush() { if (ovg && ovx) ovg.call(brush.move, state.range.map(ovx)); }

/* ---------- about ---------- */
function buildAbout() {
  const box = $('#about'), add = (h, items) => {
    box.append(el('h3', { text: h })); const dl = el('dl');
    items.forEach(([k, t]) => { dl.append(el('dt', { text: k })); dl.append(el('dd', { text: t })); }); box.append(dl);
  };
  add('How to read it', [
    ['Rates', 'Each rate is local currency per 1 US dollar or 1 euro, so a rising rate means the local currency is weakening.'],
    ['Strength index', 'Currency value = 1 / rate, rebased to 100 at the start of the chosen period. Below 100 means weaker than at the start. This makes currencies of very different size comparable.'],
    ['Volatility', 'Realised volatility over the previous 90 calendar days, annualised.'],
    ['Frequency', 'Weekly and above use the average of daily rates (or the last rate of the period). Daily is the supplied series.'],
  ]);
  add('Data checks', [
    ['Coverage', D.notes.join('. ') + '.'],
    ['Spikes', D.spikes.length ? D.spikes.map(s => `${s.country}: ${s.n} single-day moves above 5% (${s.reversed} reverse within a month). Largest: ${s.largest}`).join('  ·  ') + '. These look like feed noise and are left as supplied; weekly or monthly views smooth them.' : 'None above 5%.'],
    ['EUR/USD', 'The euro rates equal the dollar rates times one common EUR/USD series, so the euro view adds the dollar-euro cross movement, not an independent source.'],
    ['Add a country', 'Add sheets named <Country>_USD and <Country>_EUR to data/Dollar_rates_EA.xlsx (and its map position in build.py), then rebuild.'],
  ]);
}

/* ---------- boot ---------- */
buildControls(); buildAbout(); syncControls();
cur = targetFrame(); renderKpis();
setTab('trend');
window.__fx = { state, setTab, setRange, play, pause, refresh };
})();
