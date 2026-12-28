/* STREAM X — shared client core: API, formatting, icons, UI, audio, procedural art, player. */
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
export const DAY = 86400000;

export const fmtP = p => { const n = Math.abs(p | 0); return (p < 0 ? '−' : '') + '₹' + Math.floor(n / 100).toLocaleString('en-IN') + '.' + String(n % 100).padStart(2, '0'); };
export const fmtPT = p => { const r = Math.floor(p / 100), c = p % 100; return '₹' + r.toLocaleString('en-IN') + (c ? '.' + String(c).padStart(2, '0') : ''); };
export const fmtDur = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
export const fmtViews = n => n >= 100000 ? (n / 100000).toFixed(1).replace(/\.0$/, '') + 'L' : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : String(n);
export const fmtDate = ts => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtTime = ts => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/am|pm/i, m => m.toUpperCase());
export const fmtDateTime = ts => fmtDate(ts) + ', ' + fmtTime(ts);
export const dayLabel = ts => {
  const k = new Date(ts).toLocaleDateString('en-CA');
  if (k === new Date().toLocaleDateString('en-CA')) return 'Today';
  if (k === new Date(Date.now() - DAY).toLocaleDateString('en-CA')) return 'Yesterday';
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
export const ago = ts => { const d = Math.max(0, Date.now() - ts); return d < 45000 ? 'just now' : d < 3600000 ? Math.round(d / 60000) + 'm ago' : d < DAY ? Math.round(d / 3600000) + 'h ago' : Math.round(d / DAY) + 'd ago'; };
export const shuffle = a => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
export const debounce = (fn, ms = 220) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const isTyping = () => { const a = document.activeElement; return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); };
export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

/* ---------- API ---------- */
export const State = { user: null, csrf: null, wallet: null };

export class ApiError extends Error {
  constructor(status, code, message, fields) { super(message); this.status = status; this.code = code; this.fields = fields; }
}

export async function api(path, { method = 'GET', body, headers = {}, raw = false } = {}) {
  const res = await fetch('/api' + path, {
    method, credentials: 'include',
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(State.csrf && method !== 'GET' ? { 'x-csrf-token': State.csrf } : {}),
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (raw) return res;
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const e = data?.error || {};
    throw new ApiError(res.status, e.code || 'ERROR', e.message || 'Request failed.', e.fields);
  }
  return data;
}

export async function refreshSession() {
  const data = await api('/auth/me');
  State.user = data.user; State.csrf = data.csrf || null; State.wallet = data.wallet || null;
  return data;
}

/* ---------- icons ---------- */
const PATHS = {
  play: '<path d="M8 5.4v13.2c0 .8.9 1.3 1.6.9l10.4-6.6c.7-.4.7-1.4 0-1.8L9.6 4.5c-.7-.4-1.6.1-1.6.9Z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6.5" y="5" width="3.6" height="14" rx="1.1" fill="currentColor" stroke="none"/><rect x="13.9" y="5" width="3.6" height="14" rx="1.1" fill="currentColor" stroke="none"/>',
  tv: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M10 8.2l4.6 2.3-4.6 2.3z" fill="currentColor" stroke="none"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2"/><path d="M3 7v11a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2Z"/><circle cx="16.5" cy="13.5" r="1" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="M4 12.5l5 5L20 6.5"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 5-5.5"/>',
  chevR: '<path d="M9 6l6 6-6 6"/>', arrowL: '<path d="M19 12H5M11 18l-6-6 6-6"/>', arrowUR: '<path d="M7 17 17 7M8 7h9v9"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.2-3.2"/>',
  shield: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/><path d="M9 11.5l2 2 4-4.5"/>',
  sliders: '<path d="M3 5h3.5M13.5 5H21M3 12h9M17.5 12H21M3 19h5.5M14.5 19H21"/><circle cx="11" cy="5" r="2.4"/><circle cx="15" cy="12" r="2.4"/><circle cx="12" cy="19" r="2.4"/>',
  film: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4"/>',
  mega: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="M13.5 6.5l4 4"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  alert: '<path d="M12 3 2 20h20L12 3Z"/><path d="M12 9.5v4.5M12 17.4v.2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8v.2"/>',
  vol: '<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  volX: '<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
  sort: '<path d="M8 4v16m-4-4 4 4 4-4M16 20V4m-4 4 4-4 4 4"/>',
  rupee: '<path d="M7 3h10M7 7h10"/><path d="M7 3h3c3.5 0 5 1.5 5 4s-1.5 4-5 4H7l8 10"/>',
  spark: '<path d="M12 3l1.8 4.6 4.7 1.4-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4Z"/><path d="M19 15l.9 2.3L22 18l-2.1.7L19 21l-.9-2.3L16 18l2.1-.7Z"/>',
  flame: '<path d="M12 3c1.2 3.2-3 4.8-3 8.5a3.9 3.9 0 0 0 7.8.4C16.8 8.5 13.6 6.8 12 3Z"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  chart: '<path d="M5 20v-6M11 20V8M17 20V10"/><path d="M3 20h18"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 8v4l3 2"/>',
  zap: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  gamepad: '<rect x="2" y="6" width="20" height="11" rx="5.5"/><path d="M6.5 11.5h4M8.5 9.5v4"/><path d="M15 10v.2M17.5 12.5v.2"/>',
  dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>',
  food: '<path d="M8 3v18M5 3v5a3 3 0 0 0 6 0V3"/><path d="M17 21v-8c-2.2-1-2.2-8 0-10v18"/>',
  leaf: '<path d="M6 21c0-9 4-15 14-16-1 10-7 14-14 16Z"/><path d="M6 21c2-6 5-9 9-11"/>',
  atom: '<circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><ellipse cx="12" cy="12" rx="9" ry="3.8"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(120 12 12)"/>',
  moon: '<path d="M21 13A8.5 8.5 0 1 1 11 3a7 7 0 0 0 10 10Z"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
  users: '<circle cx="9" cy="8" r="3.4"/><path d="M2.5 20c0-3.4 2.9-5.6 6.5-5.6s6.5 2.2 6.5 5.6"/><path d="M16.5 5.6a3.4 3.4 0 0 1 0 6.6M18 14.6c2.2.6 3.5 2.2 3.5 4.4"/>',
  up: '<path d="M12 19V5m-6 6 6-6 6 6"/>', down: '<path d="M12 5v14m-6-6 6 6 6-6"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9.5V13M9 2h6M12 2v3"/>',
  coins: '<circle cx="9" cy="9" r="6"/><path d="M14.8 6.2a6 6 0 1 1-8.6 8.6"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-6h6v6"/>',
  send: '<path d="M22 2 11 13"/><path d="M22 2l-7 20-4-9-9-4Z"/>',
  note: '<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v5h5M8.5 13h7M8.5 17h5"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10.5 18.5h3"/>',
  desktop: '<rect x="2" y="4" width="20" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.5 1.5"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.5-1.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m5 18 5-5 3 3 3-3 3 3"/>'
};
export const IC = (name, size = 18, cls = '') =>
  `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || PATHS.info}</svg>`;

export const CAT_ICON = { Nature: 'leaf', Tech: 'zap', Music: 'music', Travel: 'globe', Gaming: 'gamepad', Fitness: 'dumbbell', Food: 'food', Science: 'atom' };
export const CATEGORIES = Object.keys(CAT_ICON);
export const THEMES = [['aurora', 'Aurora / night sky'], ['waves', 'Ocean waves'], ['city', 'Neon city'], ['pulse', 'Music pulse'], ['grid', 'Synthwave grid'], ['nebula', 'Deep space nebula'], ['forest', 'Misty forest'], ['orbit', 'Planet orbit']];
export const COUNTRIES = [['IN', 'India'], ['BR', 'Brazil'], ['NG', 'Nigeria'], ['ID', 'Indonesia'], ['GB', 'United Kingdom'], ['DE', 'Germany'], ['PH', 'Philippines'], ['FR', 'France'], ['KE', 'Kenya'], ['AR', 'Argentina'], ['US', 'United States']];
export const countryName = c => (COUNTRIES.find(x => x[0] === c) || ['', c || 'Unknown'])[1];

export const AVATARS = [
  { name: 'Emerald', a: '#00C853', b: '#065F2E', g: 'zap' }, { name: 'Ocean', a: '#38B6FF', b: '#1E3A8A', g: 'globe' },
  { name: 'Sunset', a: '#FFB020', b: '#B45309', g: 'flame' }, { name: 'Crimson', a: '#FF4D5E', b: '#7F1D1D', g: 'spark' },
  { name: 'Violet', a: '#8B5CF6', b: '#4C1D95', g: 'moon' }, { name: 'Magenta', a: '#FF4D9E', b: '#831843', g: 'music' },
  { name: 'Slate', a: '#9AA39D', b: '#374151', g: 'shield' }, { name: 'Gold', a: '#F5D90A', b: '#854D0E', g: 'coins' }
];
export function avatarSVG(idx, size) {
  const a = AVATARS[idx] || AVATARS[0];
  const g = { zap: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/>', flame: '<path d="M12 3c1.2 3.2-3 4.8-3 8.5a3.9 3.9 0 0 0 7.8.4C16.8 8.5 13.6 6.8 12 3Z"/>', spark: '<path d="M12 3l1.8 4.6 4.7 1.4-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4Z"/>', moon: '<path d="M21 13A8.5 8.5 0 1 1 11 3a7 7 0 0 0 10 10Z"/>', music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>', shield: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/>', coins: '<circle cx="9" cy="9" r="6"/><path d="M14.8 6.2a6 6 0 1 1-8.6 8.6"/>' };
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="av${idx}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a.a}"/><stop offset="1" stop-color="${a.b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#av${idx})"/><g transform="translate(14 14) scale(1.5)" fill="none" stroke="rgba(255,255,255,.92)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${g[a.g]}</g></svg>`;
}

/* ---------- audio ---------- */
export const Sound = (() => {
  let ctx = null, master = null, enabled = true;
  const ensure = () => {
    if (!enabled) return null;
    try {
      if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ctx = new AC(); master = ctx.createGain(); master.gain.value = .5; master.connect(ctx.destination); }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch { return null; }
  };
  const tone = (f, dur, type = 'sine', peak = .06, delay = 0) => {
    const c = ensure(); if (!c) return;
    try {
      const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .05);
    } catch {}
  };
  return {
    setEnabled(v) { enabled = !!v; }, unlock: ensure,
    click: () => tone(1700, .05, 'triangle', .03), tick: () => tone(1250, .06, 'square', .035),
    success: () => { tone(523.25, .14); tone(659.25, .14, 'sine', .06, .09); tone(783.99, .22, 'sine', .07, .18); },
    coin: () => { tone(987, .09, 'square', .045); tone(1318, .18, 'square', .05, .08); },
    error: () => tone(220, .18, 'sawtooth', .04), alert: () => { tone(392, .13, 'triangle', .05); tone(294, .2, 'triangle', .05, .12); }
  };
})();

/* ---------- procedural art ---------- */
export const Scenes = (() => {
  const cache = new Map(), thumbs = new Map();
  const grad = (ctx, x0, y0, x1, y1, stops) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
  const stars = (rnd, n) => Array.from({ length: n }, () => ({ x: rnd(), y: rnd() * .8, s: .4 + rnd() * 1.4, p: rnd() * 6.28, v: .5 + rnd() * 2 }));
  const drawStars = (ctx, w, h, st, t) => st.forEach(s => { ctx.fillStyle = `rgba(255,255,255,${(.35 + .65 * (.5 + .5 * Math.sin(t * s.v + s.p))).toFixed(3)})`; ctx.fillRect(s.x * w, s.y * h, s.s, s.s); });
  const makers = {
    aurora(r) { const st = stars(r, 80), pk = Array.from({ length: 14 }, (_, i) => ({ x: i / 13, y: .78 + r() * .14 })); return (c, w, h, t) => { c.fillStyle = grad(c, 0, 0, 0, h, [[0, '#020409'], [.6, '#061224'], [1, '#0A1E30']]); c.fillRect(0, 0, w, h); drawStars(c, w, h, st, t); c.globalCompositeOperation = 'lighter'; const cols = ['rgba(46,232,123,', 'rgba(56,182,255,', 'rgba(139,92,246,']; for (let b = 0; b < 3; b++) { const base = h * (.3 + b * .13); c.beginPath(); for (let i = 0; i <= 24; i++) { const x = i / 24 * w, y = base + Math.sin(i * .5 + t * (.5 + b * .2) + b * 2) * h * .09; i ? c.lineTo(x, y) : c.moveTo(x, y); } for (let i = 24; i >= 0; i--) c.lineTo(i / 24 * w, base + Math.sin(i * .5 + t * (.5 + b * .2) + b * 2) * h * .09 + h * .18); c.closePath(); c.fillStyle = grad(c, 0, base - h * .1, 0, base + h * .25, [[0, cols[b] + '0)'], [.4, cols[b] + '.22)'], [1, cols[b] + '0)']]); c.fill(); } c.globalCompositeOperation = 'source-over'; c.fillStyle = '#020608'; c.beginPath(); c.moveTo(0, h); pk.forEach(p => c.lineTo(p.x * w, p.y * h)); c.lineTo(w, h); c.fill(); }; },
    waves(r) { const sp = Array.from({ length: 24 }, () => ({ x: r(), p: r() * 6.28, v: .6 + r() })); return (c, w, h, t) => { c.fillStyle = grad(c, 0, 0, 0, h, [[0, '#071527'], [.45, '#0B2C3C'], [1, '#06222C']]); c.fillRect(0, 0, w, h); const mg = c.createRadialGradient(w * .76, h * .2, 4, w * .76, h * .2, h * .4); mg.addColorStop(0, 'rgba(255,244,214,.85)'); mg.addColorStop(1, 'rgba(255,232,180,0)'); c.fillStyle = mg; c.fillRect(0, 0, w, h); c.fillStyle = '#F4E9C8'; c.beginPath(); c.arc(w * .76, h * .2, h * .045, 0, 7); c.fill(); ['#0A3540', '#0D4552', '#116070', '#158090'].forEach((col, l) => { const base = h * (.46 + l * .13); c.beginPath(); c.moveTo(0, h); for (let i = 0; i <= 30; i++) c.lineTo(i / 30 * w, base + Math.sin(i * .42 + t * (.7 + l * .25) + l * 1.7) * h * (.02 + l * .012)); c.lineTo(w, h); c.fillStyle = col; c.fill(); }); sp.forEach(s => { c.fillStyle = `rgba(220,250,240,${(.2 + .4 * Math.abs(Math.sin(t * s.v * 2 + s.p))).toFixed(2)})`; c.fillRect(s.x * w, h * (.5 + .45 * (s.p / 6.28)), 1.6, 1.6); }); }; },
    city(r) { const bl = Array.from({ length: 16 }, (_, i) => ({ x: i / 16, w: .03 + r() * .045, h: .2 + r() * .42, s: r() * 100 })); return (c, w, h, t) => { c.fillStyle = grad(c, 0, 0, 0, h, [[0, '#0A0618'], [.55, '#151038'], [.8, '#3A1E4E'], [1, '#0B0714']]); c.fillRect(0, 0, w, h); bl.forEach(b => { const bx = b.x * w, bw = b.w * w, bh = b.h * h, by = h * .86 - bh; c.fillStyle = '#0B0916'; c.fillRect(bx, by, bw, bh); const wr = mulberry32(Math.floor(b.s * 1000)); for (let y = 0; y < Math.floor(bh / 9); y++) for (let x = 0; x < Math.floor(bw / 7); x++) { if (wr() > .42) continue; c.fillStyle = `rgba(255,196,110,${(.4 + .3 * Math.abs(Math.sin(t * 2 + x * y))).toFixed(2)})`; c.fillRect(bx + 3 + x * 7, by + 4 + y * 9, 3, 4); } }); c.fillStyle = '#050308'; c.fillRect(0, h * .86, w, h * .14); for (let i = 0; i < 5; i++) { const px = ((t * (.12 + i * .03) + i * .23) % 1.2 - .1) * w; c.fillStyle = i % 2 ? 'rgba(255,220,160,.85)' : 'rgba(255,110,110,.85)'; c.fillRect(px, h * (.9 + i * .018), 40, 2); } }; },
    pulse(r) { const bars = Array.from({ length: 44 }, () => ({ a: .15 + r() * .5, f: .6 + r() * 2.4, p: r() * 6.28 })); return (c, w, h, t) => { c.fillStyle = grad(c, 0, 0, 0, h, [[0, '#07090C'], [1, '#0B1210']]); c.fillRect(0, 0, w, h); const bw = w / bars.length; bars.forEach((b, i) => { const bh = (b.a * (.45 + .55 * Math.abs(Math.sin(t * b.f + b.p)))) * h * .8; c.fillStyle = `hsla(${140 + i / bars.length * 80},80%,55%,.85)`; c.beginPath(); c.roundRect(i * bw + bw * .2, h * .5 - bh / 2, bw * .6, bh, 3); c.fill(); }); c.save(); c.translate(w * .5, h * .5); c.rotate(t * .9); c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, h * .11, 0, 7); c.stroke(); c.fillStyle = '#2EE87B'; c.beginPath(); c.arc(h * .075, 0, 3, 0, 7); c.fill(); c.restore(); }; },
    grid(r) { const st = stars(r, 45); return (c, w, h, t) => { const hz = h * .55; c.fillStyle = grad(c, 0, 0, 0, hz, [[0, '#0B0416'], [1, '#2B0F3E']]); c.fillRect(0, 0, w, hz); drawStars(c, w, hz * 1.6, st, t); const sr = h * .3; c.save(); c.beginPath(); c.rect(0, 0, w, hz); c.clip(); c.fillStyle = grad(c, 0, hz - sr, 0, hz, [[0, '#FFB020'], [1, '#FF4D9E']]); c.beginPath(); c.arc(w * .5, hz, sr, 0, 7); c.fill(); c.fillStyle = '#0B0416'; for (let i = 0; i < 6; i++) c.fillRect(w * .5 - sr, hz - sr * .5 + i * sr * .14 + ((t * 8) % (sr * .14)), sr * 2, 3 + i * .7); c.restore(); c.fillStyle = '#07030E'; c.fillRect(0, hz, w, h - hz); c.strokeStyle = 'rgba(255,77,158,.55)'; for (let k = -8; k <= 8; k++) { c.beginPath(); c.moveTo(w * .5 + k * w * .045, hz); c.lineTo(w * .5 + k * w * .24, h); c.stroke(); } const f = (t * .5) % 1; for (let i = 0; i < 11; i++) { const p = (i + f) / 11, y = hz + (h - hz) * Math.pow(p, 2.1); c.strokeStyle = `rgba(46,232,123,${(.1 + p * .5).toFixed(2)})`; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); } }; },
    nebula(r) { const st = stars(r, 70), blobs = [['255,77,158', .28, .34], ['56,182,255', .7, .5], ['46,232,123', .48, .66], ['139,92,246', .82, .24]]; return (c, w, h, t) => { c.fillStyle = '#04050C'; c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'lighter'; blobs.forEach(([col, bx, by], i) => { const x = (bx + .06 * Math.sin(t * .2 + i)) * w, y = (by + .05 * Math.cos(t * .17 + i)) * h, g = c.createRadialGradient(x, y, 4, x, y, h * .5); g.addColorStop(0, `rgba(${col},.32)`); g.addColorStop(1, `rgba(${col},0)`); c.fillStyle = g; c.fillRect(0, 0, w, h); }); c.globalCompositeOperation = 'source-over'; drawStars(c, w, h, st, t); }; },
    forest(r) { const fl = Array.from({ length: 20 }, () => ({ x: r(), y: .3 + r() * .55, p: r() * 6.28, v: .4 + r() * 1.2 })); const layers = ['#04150C', '#07230F', '#0B3317', '#124A22'].map((col, i) => ({ col, base: .5 + i * .13, pts: Array.from({ length: 12 }, (_, j) => ({ x: j / 11, y: r() * .09 })) })); return (c, w, h, t) => { c.fillStyle = grad(c, 0, 0, 0, h, [[0, '#0E2416'], [1, '#051007']]); c.fillRect(0, 0, w, h); layers.forEach((L, li) => { const sway = Math.sin(t * .25 + li) * w * .006 * (li + 1); c.fillStyle = L.col; c.beginPath(); c.moveTo(-20, h); L.pts.forEach(p => c.lineTo(p.x * w + sway, (L.base + p.y) * h)); c.lineTo(w + 20, h); c.fill(); }); fl.forEach(f => { const x = (f.x + .03 * Math.sin(t * f.v + f.p)) * w, y = (f.y + .03 * Math.cos(t * f.v * .8 + f.p)) * h, a = .25 + .75 * (.5 + .5 * Math.sin(t * 2 * f.v + f.p)), g = c.createRadialGradient(x, y, 0, x, y, 8); g.addColorStop(0, `rgba(217,249,157,${(a * .9).toFixed(2)})`); g.addColorStop(1, 'rgba(217,249,157,0)'); c.fillStyle = g; c.beginPath(); c.arc(x, y, 8, 0, 7); c.fill(); }); }; },
    orbit(r) { const st = stars(r, 100); return (c, w, h, t) => { c.fillStyle = grad(c, 0, 0, w, h, [[0, '#03040A'], [1, '#0A1020']]); c.fillRect(0, 0, w, h); drawStars(c, w, h, st, t); const px = w * .62, py = h * .52, pr = h * .24, pg = c.createRadialGradient(px - pr * .4, py - pr * .4, pr * .1, px, py, pr); pg.addColorStop(0, '#2FA98C'); pg.addColorStop(1, '#06281F'); c.fillStyle = pg; c.beginPath(); c.arc(px, py, pr, 0, 7); c.fill(); c.save(); c.translate(px, py); c.rotate(-.35); c.strokeStyle = 'rgba(180,230,210,.55)'; c.lineWidth = 3.5; c.beginPath(); c.ellipse(0, 0, pr * 1.7, pr * .42, 0, 0, 7); c.stroke(); c.restore(); for (let m = 0; m < 2; m++) { const a = t * (.5 - m * .2) + m * 2.4, rr = pr * (2.1 + m * .7); c.fillStyle = m ? '#FFB020' : '#D8E6E0'; c.beginPath(); c.arc(px + Math.cos(a) * rr, py + Math.sin(a) * rr * .36, m ? 4 : 5.5, 0, 7); c.fill(); } }; },
    ad(r, hue, pattern, letter) { const dots = Array.from({ length: 18 }, () => ({ x: r(), y: r(), r: 2 + r() * 5 })); return (c, w, h, t) => { c.fillStyle = grad(c, 0, 0, w, h, [[0, `hsl(${hue},65%,9%)`], [.55, `hsl(${hue},72%,17%)`], [1, `hsl(${(hue + 35) % 360},70%,13%)`]]); c.fillRect(0, 0, w, h); c.save(); c.globalAlpha = .1; c.fillStyle = c.strokeStyle = '#fff'; if (pattern === 'stripes') { for (let i = -4; i < 14; i++) { c.save(); c.translate(i * w * .1 + ((t * 12) % (w * .1)), 0); c.rotate(.5); c.fillRect(0, -h, w * .03, h * 3); c.restore(); } } else if (pattern === 'dots') dots.forEach(d => { c.beginPath(); c.arc(d.x * w, d.y * h, d.r, 0, 7); c.fill(); }); else for (let l = 0; l < 4; l++) { c.lineWidth = 2; c.beginPath(); for (let i = 0; i <= 30; i++) { const x = i / 30 * w, y = h * (.2 + l * .2) + Math.sin(i * .4 + t + l * 2) * h * .04; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); } c.restore(); const cx = w * .5, cy = h * .44 + Math.sin(t * 1.4) * h * .015, R = h * .26; c.fillStyle = `hsl(${hue},80%,52%)`; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill(); c.fillStyle = 'rgba(255,255,255,.94)'; c.beginPath(); c.arc(cx, cy, R * .84, 0, 7); c.fill(); c.fillStyle = `hsl(${hue},75%,26%)`; c.font = `900 ${Math.round(R * 1.05)}px Inter, system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(letter, cx, cy + R * .05); }; }
  };
  function make(theme, seed, extra = {}) {
    const key = `${theme}|${seed}|${extra.hue ?? ''}|${extra.pattern ?? ''}|${extra.letter ?? ''}`;
    if (cache.has(key)) return cache.get(key);
    const rnd = mulberry32(typeof seed === 'number' ? seed : hashStr(String(seed)));
    const draw = theme === 'ad' ? makers.ad(rnd, extra.hue ?? 150, extra.pattern ?? 'waves', extra.letter ?? 'A') : (makers[theme] || makers.aurora)(rnd);
    cache.set(key, draw); return draw;
  }
  function thumb(theme, seed, w = 400, h = 225, t = 7.3, extra = {}) {
    const key = `${theme}|${seed}|${w}|${h}|${extra.hue ?? ''}|${extra.pattern ?? ''}|${extra.letter ?? ''}`;
    if (thumbs.has(key)) return thumbs.get(key);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    try { make(theme, seed, extra)(c.getContext('2d'), w, h, t); } catch {}
    const url = c.toDataURL('image/jpeg', .82); thumbs.set(key, url); return url;
  }
  return { make, thumb };
})();

/* ---------- UI: toasts, modals, confirms ---------- */
export const UI = (() => {
  const layers = []; let lastFocus = null;
  const root = () => $('#layerRoot');
  function toast(kind, title, sub) {
    const box = $('#toasts'); if (!box) return;
    while (box.children.length >= 4) box.firstChild.remove();
    const el = document.createElement('div'); el.className = 'toast ' + kind;
    el.innerHTML = `${IC({ success: 'checkCircle', info: 'info', warn: 'alert', error: 'alert' }[kind] || 'info', 17)}<div class="toast-body">${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</div><button class="toast-x" aria-label="Dismiss">${IC('x', 13)}</button>`;
    box.appendChild(el);
    const kill = () => { el.classList.add('out'); setTimeout(() => el.remove(), 230); };
    const timer = setTimeout(kill, 4200);
    el.querySelector('.toast-x').onclick = () => { clearTimeout(timer); kill(); };
  }
  const lock = () => document.body.classList.add('locked');
  const unlock = () => { if (!layers.length) document.body.classList.remove('locked'); };
  function trap(e, box) {
    const f = $$('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])', box).filter(x => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function modal({ html, size = 'md', drawer = false, beforeClose = null, cleanup = null, label = 'Dialog' }) {
    closeModal(true); lastFocus = document.activeElement;
    const layer = document.createElement('div'); layer.className = 'layer' + (drawer ? ' drawer-layer' : '');
    layer.innerHTML = `<div class="scrim"></div><div class="dialog size-${size}" role="dialog" aria-modal="true" aria-label="${esc(label)}">${html}</div>`;
    root().appendChild(layer); lock();
    const entry = { el: layer, kind: 'modal', beforeClose, cleanup, dialog: layer.querySelector('.dialog') };
    layers.push(entry);
    layer.querySelector('.scrim').onclick = () => requestClose();
    setTimeout(() => (entry.dialog.querySelector('input,select,textarea,button') || entry.dialog).focus(), 60);
    return entry.dialog;
  }
  function setCleanup(fn) { const e = [...layers].reverse().find(l => l.kind === 'modal'); if (e) e.cleanup = fn; }
  function closeModal(silent = false) {
    const i = layers.findIndex(l => l.kind === 'modal'); if (i < 0) return;
    const [e] = layers.splice(i, 1);
    try { e.cleanup?.(); } catch {}
    e.el.remove(); unlock();
    if (!silent) { if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); document.dispatchEvent(new CustomEvent('sx:modal-closed')); }
  }
  function requestClose() { const e = layers.find(l => l.kind === 'modal'); if (!e) return; if (e.beforeClose && e.beforeClose() === false) return; closeModal(); }
  function confirm({ title, message, confirmLabel = 'Confirm', danger = false, icon = 'alert' }) {
    return new Promise(resolve => {
      const layer = document.createElement('div'); layer.className = 'layer confirm-layer';
      layer.innerHTML = `<div class="scrim"></div><div class="confirm-box" role="alertdialog" aria-modal="true" aria-label="${esc(title)}"><div class="confirm-title" style="${danger ? 'color:#FF8A94' : ''}">${IC(icon, 19)} ${esc(title)}</div><div class="confirm-msg">${message}</div><div class="confirm-actions"><button class="btn btn-ghost btn-sm" data-c="no">Cancel</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'} btn-sm" data-c="yes">${esc(confirmLabel)}</button></div></div>`;
      root().appendChild(layer); lock();
      const entry = { el: layer, kind: 'confirm', resolve, dialog: layer.querySelector('.confirm-box') };
      layers.push(entry);
      const done = v => { const i = layers.indexOf(entry); if (i >= 0) layers.splice(i, 1); layer.remove(); unlock(); resolve(v); };
      layer.querySelector('[data-c=no]').onclick = () => done(false);
      layer.querySelector('[data-c=yes]').onclick = () => done(true);
      layer.querySelector('.scrim').onclick = () => done(false);
      setTimeout(() => layer.querySelector('[data-c=no]').focus(), 50);
    });
  }
  document.addEventListener('keydown', e => {
    if (!layers.length) return;
    const top = layers[layers.length - 1];
    if (e.key === 'Escape') { e.preventDefault(); if (top.kind === 'confirm') { layers.pop(); top.el.remove(); unlock(); top.resolve(false); } else requestClose(); }
    else if (e.key === 'Tab') trap(e, top.dialog);
  });
  return { toast, modal, closeModal, requestClose, confirm, setCleanup, hasLayer: () => layers.length > 0 };
})();

/* ---------- shared renderers ---------- */
export const TX_LABEL = { video: 'Video Reward', ad: 'Advertisement Reward', bonus: 'Bonus Reward', withdrawal: 'UPI Withdrawal', reversal: 'Reward Reversal' };
export const TX_STATUS = { pending: 'Pending', completed: 'Completed', processing: 'Processing', failed: 'Failed', reversed: 'Reversed' };
export const TX_ICON = { video: 'play', ad: 'tv', bonus: 'gift', withdrawal: 'arrowUR', reversal: 'ban' };
const isCredit = t => ['video', 'ad', 'bonus'].includes(t.type);

export function txCard(t) {
  const credit = isCredit(t);
  const cd = t.status === 'pending' && t.releaseAt ? `<span class="cd-chip" data-cd="${t.releaseAt}">…</span>` : '';
  const ctx = t.meta?.title ? 'Video: ' + t.meta.title : t.meta?.upiId ? 'UPI: ' + t.meta.upiId : t.meta?.reason ? t.meta.reason : '';
  return `<button class="transaction-card" data-tx="${esc(t.id)}">
    <span class="transaction-details">
      <span class="transaction-title">${esc(TX_LABEL[t.type] || t.type)}</span>
      <span class="transaction-description">${esc(t.description)}</span>
      ${ctx ? `<span class="transaction-context">${esc(ctx)}</span>` : ''}
      <span class="transaction-id mono">Transaction ID: ${esc(t.id)}</span>
      <span class="transaction-date">${fmtDateTime(t.createdAt)}</span>
      <span class="transaction-status"><span class="chip st-${t.status}">${TX_STATUS[t.status] || t.status}</span>${cd}</span>
    </span>
    <span class="transaction-amount ${credit && t.status !== 'reversed' ? 'pos' : 'neg'}">${credit ? '+' : '−'}${fmtP(t.amount)}</span>
  </button>`;
}

export function txList(list) {
  if (!list.length) return `<div class="card"><div class="empty"><div class="empty-ic">${IC('history', 24)}</div><h4>No transactions yet</h4><p>Watch a video or an ad to create your first reward transaction.</p></div></div>`;
  let html = '', last = '', group = [];
  const flush = () => { if (group.length) { html += `<div class="rowlist">${group.join('')}</div>`; group = []; } };
  for (const t of list) { const d = dayLabel(t.createdAt); if (d !== last) { flush(); html += `<div class="tx-day">${esc(d)}</div>`; last = d; } group.push(txCard(t)); }
  flush(); return html;
}

export function videoCard(v) {
  const isNew = Date.now() - v.createdAt < 2 * DAY;
  const img = v.posterUrl || Scenes.thumb(v.theme, v.seed);
  return `<button class="vcard" data-video="${esc(v.id)}" aria-label="Watch ${esc(v.title)}">
    <span class="vthumb"><img src="${img}" alt="" loading="lazy">
      <span class="rew">${fmtP(v.reward)}</span><span class="hd-badge">HD</span>
      ${isNew ? '<span class="newflag chip chip-blue">NEW</span>' : ''}
      <span class="playhint"><span>${IC('play', 20)}</span></span>
      <span class="dur">${fmtDur(v.duration)}</span></span>
    <span class="vt">${esc(v.title)}</span>
    <span class="vm">${IC(CAT_ICON[v.category] || 'film', 12)} ${esc(v.category)} <span>·</span> ${fmtViews(v.views)} views</span>
  </button>`;
}

export function adCreative(a) {
  const gen = Scenes.thumb('ad', hashStr(a.id), 400, 225, 2.5, { hue: a.hue, pattern: a.pattern, letter: a.advertiser.charAt(0).toUpperCase() });
  if (a.creativeType === 'image' && a.creativeUrl) return `<img src="${esc(a.creativeUrl)}" alt="${esc(a.advertiser)}" loading="lazy" data-fallback="${gen}">`;
  if (a.creativeType === 'video' && a.creativeUrl) return `<video src="${esc(a.creativeUrl)}" poster="${gen}" muted loop playsinline preload="metadata" data-fallback="${gen}"></video>`;
  return `<img src="${gen}" alt="${esc(a.advertiser)}" loading="lazy">`;
}

export function sponsorCard(a) {
  let host = ''; try { host = a.destinationUrl ? new URL(a.destinationUrl).hostname : ''; } catch {}
  const inner = `<span class="sp-media">${adCreative(a)}<span class="sp-tag chip chip-amber" style="font-size:9px;padding:2px 7px">Sponsored</span></span>
    <span class="sp-body"><span class="sp-name">${esc(a.advertiser)}</span><span class="sp-tagline">${esc(a.tagline)}</span>
    ${host ? `<span class="sp-visit">${IC('arrowUR', 13)} Visit ${esc(host)}</span>` : ''}</span>`;
  return a.destinationUrl
    ? `<a class="sponsor-card" href="${esc(a.destinationUrl)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
    : `<div class="sponsor-card">${inner}</div>`;
}

export function bindMediaFallbacks(root) {
  $$('img[data-fallback]', root).forEach(i => i.addEventListener('error', () => { i.src = i.dataset.fallback; i.removeAttribute('data-fallback'); }, { once: true }));
  $$('video[data-fallback]', root).forEach(v => v.addEventListener('error', () => { const i = document.createElement('img'); i.src = v.dataset.fallback; i.alt = 'Sponsored'; v.replaceWith(i); }, { once: true }));
}

export function tickCountdowns() {
  $$('[data-cd]').forEach(n => {
    const rem = Math.max(0, Math.ceil((Number(n.dataset.cd) - Date.now()) / 1000));
    n.textContent = fmtDur(rem);
  });
}

export function barChart(days, keys, colors, labels) {
  const W = 640, H = 230, padL = 46, padB = 26, padT = 18, cw = (W - padL - 10) / days.length;
  const max = Math.max(100, ...days.flatMap(d => keys.map(k => d[k] || 0)));
  const y = v => padT + (H - padT - padB) * (1 - v / max);
  let grid = '';
  for (let g = 0; g <= 3; g++) { const v = max * g / 3, yy = y(v); grid += `<line x1="${padL}" y1="${yy}" x2="${W - 6}" y2="${yy}" stroke="rgba(255,255,255,.08)" stroke-dasharray="3 4"/><text x="${padL - 6}" y="${yy + 3}" font-size="9.5" fill="#7C847E" text-anchor="end">${fmtPT(Math.round(v))}</text>`; }
  let bars = '';
  days.forEach((d, i) => {
    const cx = padL + i * cw + cw / 2, bw = Math.min(20, cw * .26);
    keys.forEach((k, j) => {
      const v = d[k] || 0, x = keys.length === 1 ? cx - bw / 2 : cx + (j === 0 ? -bw - 2 : 2);
      bars += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${Math.max(2, H - padB - y(v))}" rx="3" fill="${colors[j]}"><title>${d.label}: ${fmtP(v)}</title></rect>`;
      if (v > 0) bars += `<text x="${x + bw / 2}" y="${y(v) - 5}" font-size="9.5" fill="#AEB6B1" text-anchor="middle" font-weight="700">${fmtPT(v)}</text>`;
    });
    bars += `<text x="${cx}" y="${H - 8}" font-size="10.5" fill="#7C847E" text-anchor="middle">${d.label}</text>`;
  });
  return `<div class="chart-card"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Activity chart">${grid}${bars}</svg>
    <div class="legend">${labels.map((l, i) => `<span><i style="background:${colors[i]}"></i>${esc(l)}</span>`).join('')}</div></div>`;
}

export function donut(parts) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1, R = 52, C = 2 * Math.PI * R;
  let off = 0;
  const rings = parts.map(p => { const f = p.value / total; const s = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${p.color}" stroke-width="16" stroke-dasharray="${(f * C).toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-off * C).toFixed(1)}" transform="rotate(-90 70 70)"><title>${esc(p.label)}: ${fmtP(p.value)}</title></circle>`; off += f; return s; }).join('');
  return `<div class="chart-card"><div style="display:flex;gap:20px;align-items:center;flex-wrap:wrap">
    <svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label="Distribution">${rings}
      <text x="70" y="66" text-anchor="middle" font-size="13" font-weight="800" fill="#F5F5F5">${fmtPT(total)}</text>
      <text x="70" y="82" text-anchor="middle" font-size="9" fill="#7C847E">TOTAL</text></svg>
    <div class="legend" style="flex-direction:column;gap:9px;margin:0">${parts.map(p => `<span><i style="background:${p.color}"></i>${esc(p.label)} — <b class="num">${fmtP(p.value)}</b> (${Math.round(p.value / total * 100)}%)</span>`).join('')}</div>
  </div></div>`;
}

/* ---------- playback engine (canvas fallback or real video) ---------- */
export function mountPlayer(root, { durationMs, requiredMs, draw, videoEl, onProgress, seekable = true }) {
  const canvas = $('#pvCanvas', root), playBtn = $('#pvPlay', root), center = $('#pvCenter', root);
  const posEl = $('#pvPos', root), frontEl = $('#pvFront', root), knob = $('#pvKnob', root), track = $('#pvTrack', root), timeEl = $('#pvTime', root);
  const ctx = canvas ? canvas.getContext('2d') : null;
  let position = 0, frontier = 0, playing = false, raf = 0, last = 0, disposed = false, sig = '';

  function size() {
    if (!canvas) return;
    const wrap = canvas.parentElement, dpr = Math.min(devicePixelRatio || 1, 1.75);
    canvas.width = Math.max(2, Math.round(wrap.clientWidth * dpr));
    canvas.height = Math.max(2, Math.round(wrap.clientHeight * dpr));
    render();
  }
  function render() {
    if (!canvas || disposed) return;
    const wrap = canvas.parentElement;
    try { ctx.save(); ctx.scale(canvas.width / wrap.clientWidth, canvas.height / wrap.clientHeight); draw(ctx, wrap.clientWidth, wrap.clientHeight, position / 1000); ctx.restore(); } catch {}
  }
  function centerUI() {
    const s = `${playing}|${position >= durationMs}|${position > 200}`;
    if (s === sig) return; sig = s;
    if (position >= durationMs) center.innerHTML = `<button class="pv-done" data-replay>${IC('refresh', 16)} Replay</button>`;
    else if (playing) center.innerHTML = '';
    else center.innerHTML = `<button class="pv-play" aria-label="Play">${IC('play', 30)}</button>`;
  }
  function ui() {
    const pct = (position / durationMs * 100).toFixed(2) + '%';
    if (posEl) posEl.style.width = pct;
    if (knob) knob.style.left = pct;
    if (frontEl) frontEl.style.width = (frontier / durationMs * 100).toFixed(2) + '%';
    if (timeEl) timeEl.textContent = fmtDur(position / 1000) + ' / ' + fmtDur(durationMs / 1000);
    if (track) track.setAttribute('aria-valuenow', Math.floor(position / 1000));
    if (playBtn) { playBtn.innerHTML = IC(playing ? 'pause' : 'play', 16); playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
    centerUI();
    onProgress?.({ positionMs: Math.round(position), frontierMs: Math.round(frontier), playing, completed: frontier >= requiredMs });
  }
  function frame(ts) {
    if (disposed || !playing) { raf = 0; return; }
    const dt = Math.min(ts - last, 250); last = ts;
    if (videoEl) position = videoEl.currentTime * 1000;
    else position = Math.min(durationMs, position + dt);
    frontier = Math.max(frontier, position);
    if (position >= durationMs) { playing = false; if (videoEl) videoEl.pause(); ui(); raf = 0; return; }
    render(); ui(); raf = requestAnimationFrame(frame);
  }
  function play() {
    if (disposed) return;
    if (position >= durationMs) { position = 0; sig = ''; if (videoEl) videoEl.currentTime = 0; }
    if (playing) return;
    Sound.unlock(); playing = true; last = performance.now();
    if (videoEl) videoEl.play().catch(() => {});
    if (!raf) raf = requestAnimationFrame(frame);
    ui();
  }
  function pause() { playing = false; if (videoEl) videoEl.pause(); if (raf) { cancelAnimationFrame(raf); raf = 0; } ui(); }
  const toggle = () => playing ? pause() : play();

  playBtn?.addEventListener('click', toggle);
  canvas?.addEventListener('click', toggle);
  videoEl?.addEventListener('click', toggle);
  center?.addEventListener('click', e => { if (e.target.closest('[data-replay]')) { position = 0; sig = ''; if (videoEl) videoEl.currentTime = 0; play(); } else toggle(); });

  if (seekable && track) {
    const seekTo = clientX => {
      const r = track.getBoundingClientRect(), target = clamp((clientX - r.left) / r.width, 0, 1) * durationMs;
      position = Math.min(target, frontier);
      if (videoEl) videoEl.currentTime = position / 1000;
      sig = ''; render(); ui();
    };
    track.addEventListener('pointerdown', e => {
      track.setPointerCapture(e.pointerId); seekTo(e.clientX);
      const mv = ev => seekTo(ev.clientX), up = () => { track.removeEventListener('pointermove', mv); track.removeEventListener('pointerup', up); };
      track.addEventListener('pointermove', mv); track.addEventListener('pointerup', up);
    });
    track.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' ? 5000 : e.key === 'ArrowLeft' ? -5000 : 0;
      if (!d) return; e.preventDefault();
      position = clamp(position + d, 0, frontier); if (videoEl) videoEl.currentTime = position / 1000;
      sig = ''; render(); ui();
    });
  }
  const onResize = () => size();
  const onVis = () => { if (document.hidden) pause(); };
  addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVis);
  size(); ui();

  return {
    play, pause, toggle,
    get frontier() { return frontier; },
    destroy() { disposed = true; playing = false; if (raf) cancelAnimationFrame(raf); if (videoEl) videoEl.pause(); removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', onVis); }
  };
}
