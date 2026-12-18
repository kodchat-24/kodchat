(() => {
'use strict';

/* =====================================================================
 *  Yordamchilar
 * ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}

const S = {
  token: localStorage.getItem('kc_token'), me: null, chats: [], msgs: {}, active: null,
  tab: 'all', unread: {}, es: null, codeMode: false, reply: null, edit: null, phone: '', adding: false,
};

async function api(url, method = 'GET', data) {
  const r = await fetch('/api' + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(S.token ? { Authorization: 'Bearer ' + S.token } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  let j = {};
  try { j = await r.json(); } catch (e) { /* bo'sh javob */ }
  if (r.status === 401 && S.token) { logout(true); throw new Error('Qayta kiring'); }
  if (!r.ok) throw new Error(j.error || 'Xatolik');
  return j;
}

let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3400);
}
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };

const hue = s => { let n = 7; for (const c of String(s)) n = (n * 31 + c.charCodeAt(0)) % 360; return n; };
const MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];
const hm = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
const dayKey = ts => { const d = new Date(ts); return d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate(); };
function dayLabel(ts) {
  const now = Date.now(), k = dayKey(ts);
  if (k === dayKey(now)) return 'Bugun';
  if (k === dayKey(now - 864e5)) return 'Kecha';
  const d = new Date(ts);
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
}
function listTime(ts) {
  const k = dayKey(ts);
  if (k === dayKey(Date.now())) return hm(ts);
  if (k === dayKey(Date.now() - 864e5)) return 'Kecha';
  const d = new Date(ts); return d.getDate() + ' ' + MONTHS[d.getMonth()];
}
const dt = ts => { const d = new Date(ts); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + hm(ts); };
const fmt = sec => { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };
const kindLabel = t => (t === 'group' ? 'Guruh' : t === 'channel' ? 'Kanal' : '');
function copy(text) {
  (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
    .then(() => toast('Nusxalandi'), () => toast('Nusxalab bo\'lmadi'));
}

/* ---------- ikonkalar (faqat o'zimizning doimiy SVG matnlari) ---------- */
const ICONS = {
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.8l6.1-.9z"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2 2 4-4"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  pencil: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  send: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
  voice: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  micOff: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16"/>',
  camera: '<rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="m16 10 5-3v10l-5-3z"/>',
  camOff: '<rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="m16 10 5-3v10l-5-3zM4 4l16 16"/>',
  roundVideo: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.4"/>',
  clip: '<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L14 7"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  chevUp: '<path d="m6 15 6-6 6 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
  video: '<circle cx="12" cy="12" r="9"/><path d="m10 9 5 3-5 3z"/>',
  file: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
  bellOff: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4M4 4l16 16"/>',
  manage: '<path d="M4 8h10M18 8h2M4 16h2M10 16h10"/><circle cx="16" cy="8" r="2"/><circle cx="8" cy="16" r="2"/>',
  leave: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
  user: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 19a6 6 0 0 1 12 0M16 5.5a3 3 0 0 1 0 5.8M18 14a6 6 0 0 1 3 5"/>',
  addUser: '<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6"/>',
  megaphone: '<path d="M4 10v4h3l8 4V6l-8 4zM18 9a4 4 0 0 1 0 6"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  pause: '<path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  tablet: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M11 18h2"/>',
  mobile: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
};
function icon(name, size = 22) {
  const s = h('span', { class: 'ic' });
  s.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  return s;
}
function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach(el => {
    if (el.dataset.done) return;
    el.dataset.done = '1'; el.prepend(icon(el.dataset.icon, +el.dataset.size || 22));
  });
}

function avatar(node, title, type, url) {
  node.classList.remove('sq', 'saved', 'photo');
  if (url && type !== 'saved') {
    node.classList.add('photo'); node.style.background = '';
    const img = h('img', { src: url + (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(S.token), alt: '', loading: 'lazy' });
    img.onerror = () => { node.classList.remove('photo'); avatar(node, title, type); };
    node.replaceChildren(img); return;
  }
  if (type === 'saved') {
    node.replaceChildren(icon('bookmark')); node.classList.add('saved');
    node.style.background = ''; return;
  }
  node.textContent = (String(title || '?').trim().charAt(0) || '?').toUpperCase();
  const a = hue(title || '?');
  node.style.background = `linear-gradient(135deg, hsl(${a} 72% 60%), hsl(${(a + 38) % 360} 70% 46%))`;
  if (type === 'group' || type === 'channel') node.classList.add('sq');
}

/* ---------- matn ichidagi havolalar va kod ranglari ---------- */
function linkify(text) {
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    if (m.index > last) frag.append(text.slice(last, m.index));
    let url = m[0], tail = '';
    const t = url.match(/[.,;:!?)]+$/);
    if (t) { tail = t[0]; url = url.slice(0, -tail.length); }
    frag.append(h('a', { href: url, target: '_blank', rel: 'noopener noreferrer nofollow' }, url));
    if (tail) frag.append(tail);
    last = m.index + m[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}
const RE_HTML = /(<!--[\s\S]*?-->)|("[^"\n]*"|'[^'\n]*')|(<\/?[a-zA-Z][\w-]*|\/?>)|([\w-]+)(?==)/g;
const RE_JS = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(const|let|var|function|return|if|else|for|while|new|class|import|from|export|default|await|async|try|catch|throw|switch|case|break|continue|true|false|null|undefined|this|typeof|of|in)\b|\b(\d+(?:\.\d+)?)\b/g;
function highlight(code, lang) {
  const frag = document.createDocumentFragment();
  if (code.length > 30000) { frag.append(code); return frag; }
  const js = /^(js|javascript|ts|json|jsx)$/.test(lang);
  const re = new RegExp((js ? RE_JS : RE_HTML).source, 'g');
  const cls = js ? ['', 'tc', 'ts', 'tk', 'tn'] : ['', 'tc', 'ts', 'tt', 'ta'];
  let last = 0, m;
  while ((m = re.exec(code))) {
    if (m.index > last) frag.append(code.slice(last, m.index));
    const g = m.slice(1).findIndex(Boolean) + 1;
    frag.append(h('span', { class: cls[g] }, m[0]));
    last = m.index + m[0].length;
    if (m[0].length === 0) re.lastIndex++;
  }
  if (last < code.length) frag.append(code.slice(last));
  return frag;
}

/* ---------- kichik tovush ---------- */
let actx = null;
function pop() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
    o.type = 'sine'; o.frequency.setValueAtTime(740, t); o.frequency.exponentialRampToValueAtTime(980, t + 0.08);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + 0.2);
  } catch (e) { /* tovushsiz */ }
}

/* =====================================================================
 *  Mavzu va hisoblar
 * ===================================================================== */
const effectiveDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
function setTheme(t) {
  if (t) { document.documentElement.dataset.theme = t; localStorage.setItem('kc_theme', t); }
  else { delete document.documentElement.dataset.theme; localStorage.removeItem('kc_theme'); }
  applyChatBg();
}
const getAccs = () => { try { return JSON.parse(localStorage.getItem('kc_accs') || '[]'); } catch (e) { return []; } };
const setAccs = a => localStorage.setItem('kc_accs', JSON.stringify(a));
// Bir foydalanuvchi = bitta yozuv. Bir xil telefon bilan ikki marta kirilsa, ikkinchisi yangilaydi.
function upsertAcc(token, me) {
  const a = getAccs();
  const e = { token, id: me.id, name: me.name, phone: me.phone };
  const i = a.findIndex(x => x.token === token || (x.id && x.id === me.id));
  if (i >= 0) a[i] = e; else a.push(e);
  setAccs(a.filter((x, j) => j === a.findIndex(y => (y.id && y.id === x.id) || (!y.id && y.token === x.token))));
}
const muted = new Set(JSON.parse(localStorage.getItem('kc_muted') || '[]'));
const saveMuted = () => localStorage.setItem('kc_muted', JSON.stringify([...muted]));

/* =====================================================================
 *  Modal
 * ===================================================================== */
function modal(title, content, opts = {}) {
  const root = $('#modal');
  root.replaceChildren();
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    root.hidden = true; root.replaceChildren();
    document.removeEventListener('keydown', esc);
    if (opts.onClose) opts.onClose();
  };
  const esc = e => { if (e.key === 'Escape') close(); };
  const box = h('div', { class: 'box' + (opts.wide ? ' wide' : '') + (opts.dark ? ' dark' : ''), role: 'dialog', 'aria-label': title },
    h('div', { class: 'box-top' }, h('b', {}, title), opts.actions || null,
      h('button', { class: 'x', type: 'button', 'aria-label': 'Yopish', onclick: close }, icon('close', 20))),
    content);
  const bg = h('div', { class: 'bg', onclick: e => { if (e.target === bg) close(); } }, box);
  root.append(bg); root.hidden = false;
  document.addEventListener('keydown', esc);
  return close;
}
const body = (...kids) => h('div', { class: 'box-body' }, kids);

/* =====================================================================
 *  Kirish
 * ===================================================================== */
function showAuth(adding) {
  S.adding = !!adding;
  $('#app').hidden = true; $('#auth').hidden = false;
  $('#f-phone').hidden = false; $('#f-code').hidden = true;
  setMode('phone');
  $('#auth-title').textContent = 'Kirish';
  $('#auth-lead').textContent = adding ? 'Boshqa hisob uchun telefon raqamni kiriting.' : 'Telefon raqamingizni kiriting, tasdiqlash kodini yuboramiz.';
  $('#b-auth-cancel').hidden = !adding;
}
$('#b-auth-cancel').addEventListener('click', () => { S.adding = false; $('#auth').hidden = true; $('#app').hidden = false; });

function setMode(mode) {
  S.mode = mode;
  $('#email-wrap').hidden = mode !== 'email';
  $('#i-email').required = mode === 'email';
  $('#pw-wrap').hidden = mode !== 'pin';
  $('#i-pw').required = mode === 'pin';
  $('#i-code').hidden = mode !== 'code';
  $('#i-code').required = mode === 'code';
  const lbl = $('#i-code').previousElementSibling;
  if (lbl && lbl.tagName === 'LABEL') lbl.hidden = mode !== 'code';
  if (mode !== 'code' && mode !== 'pin') $('#name-wrap').hidden = true;
}
$('#f-phone').addEventListener('submit', guard(async e => {
  e.preventDefault();
  const btn = e.submitter; btn.disabled = true;
  try {
    const r = await api('/auth/request', 'POST', { phone: $('#i-phone').value });
    S.phone = r.phone;
    $('#f-phone').hidden = true; $('#f-code').hidden = false;
    if (r.needPassword) {
      setMode('pin');
      $('#auth-title').textContent = 'Parol';
      $('#auth-lead').textContent = `${r.phone} uchun parolni kiriting.`;
      $('#i-pw').focus();
    } else {
      setMode('email');
      $('#auth-title').textContent = 'Gmail';
      $('#auth-lead').textContent = 'Kodni qabul qiladigan Gmail manzilingizni kiriting.';
      $('#i-email').focus();
    }
  } finally { btn.disabled = false; }
}));
$('#f-code').addEventListener('submit', guard(async e => {
  e.preventDefault();
  if (S.mode === 'email') {
    const email = $('#i-email').value.trim();
    const r = await api('/auth/request', 'POST', { phone: S.phone, email });
    setMode('code');
    $('#auth-title').textContent = 'Kodni kiriting';
    $('#auth-lead').textContent = r.devSent
      ? 'Gmail sozlanmagan. Sinov kodi server terminaliga chiqdi (faqat sizda).'
      : `${email} manziliga 5 xonali kod yuborildi.`;
    $('#i-code').focus();
    return;
  }
  const data = { phone: S.phone, code: S.mode === 'pin' ? $('#i-pw').value : $('#i-code').value, name: $('#i-name').value, newpw: $('#i-newpw').value };
  const r = await api('/auth/verify', 'POST', data);
  if (r.needName) {
    $('#name-wrap').hidden = false;
    $('#i-name').focus();
    toast('Ismingizni va login parolni kiriting');
    return;
  }
  S.token = r.token; localStorage.setItem('kc_token', r.token); upsertAcc(r.token, r.me);
  if (S.adding) { location.reload(); return; }
  S.me = r.me;
  if (r.isNew) await photoStep();
  boot();
}));
$('#b-back').addEventListener('click', () => showAuth(S.adding));

function logout(silent) {
  if (S.token && !silent) api('/logout', 'POST').catch(() => {});
  const rest = getAccs().filter(a => a.token !== S.token);
  setAccs(rest);
  if (S.es) S.es.close();
  if (rest.length) { localStorage.setItem('kc_token', rest[0].token); location.reload(); return; }
  S.token = null; localStorage.removeItem('kc_token');
  S.me = null; S.chats = []; S.msgs = {}; S.active = null;
  showAuth();
}

/* =====================================================================
 *  Ishga tushirish
 * ===================================================================== */
async function boot() {
  $('#auth').hidden = true; $('#app').hidden = false;
  await Promise.all([loadMe(), loadChats()]);
  connect();
  loadAds();
  const pay = new URLSearchParams(location.search).get('pay');
  if (pay) { history.replaceState(null, '', '/'); checkPayment(pay); }
}
async function loadMe() { S.me = (await api('/me')).me; upsertAcc(S.token, S.me); renderMe(); }
function renderMe() {
  avatar($('#me-av'), S.me.name, undefined, S.me.avatar);
  $('#me-name').replaceChildren(S.me.name, S.me.premium ? h('span', { class: 'pbadge', title: 'Premium' }, ' ★') : '');
  $('#me-sub').textContent = S.me.premium ? '★ Premium' : (S.me.about || S.me.phone);
}
async function loadChats() {
  loadStories().catch(() => {});
  loadFolders().catch(() => {});
  S.chats = (await api('/chats')).chats;
  if (S.active && !activeChat()) { closeChat(); return; }
  renderList(); if (S.active) renderHead();
}
const activeChat = () => S.chats.find(c => c.id === S.active);

function connect() {
  if (S.es) S.es.close();
  const es = new EventSource('/api/stream?token=' + encodeURIComponent(S.token));
  S.es = es;
  es.addEventListener('message', ev => onMessage(JSON.parse(ev.data).msg));
  es.addEventListener('msgupdate', ev => patchMsg(JSON.parse(ev.data).msg));
  es.addEventListener('msgdel', ev => dropMsg(JSON.parse(ev.data)));
  es.addEventListener('typing', ev => onTyping(JSON.parse(ev.data)));
  es.addEventListener('story', () => loadStories().catch(() => {}));
  es.addEventListener('storyreact', ev => { const d = JSON.parse(ev.data); toast(`${d.name} hikoyangizga ${d.emoji} bosdi`); });
  es.addEventListener('chat', () => loadChats().catch(() => {}));
  es.addEventListener('presence', ev => {
    const d = JSON.parse(ev.data);
    S.chats.forEach(c => { if (c.peer && c.peer.id === d.id) { c.peer.online = d.online; c.peer.lastSeen = d.lastSeen; } });
    renderList(); if (S.active) renderHead();
  });
  es.addEventListener('call', ev => { if (KC.onCallEvent) KC.onCallEvent(JSON.parse(ev.data)); });
  es.addEventListener('me', ev => onMe(JSON.parse(ev.data).me));
  es.addEventListener('admin', () => { if (S.me && S.me.isAdmin) toast("Yangi premium so'rovi keldi"); });
}

/* =====================================================================
 *  Chatlar ro'yxati
 * ===================================================================== */
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  S.tab = b.dataset.t;
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b));
  renderList();
});
$('#q').addEventListener('input', () => renderList());

function preview(c) {
  if (!c.last) return c.about || 'Hali xabar yo\'q';
  const who = c.type === 'private' || c.type === 'saved' ? '' : c.last.by + ': ';
  return who + (c.last.kind === 'code' ? '</> ' + c.last.text + ' kod' : c.last.text);
}
function updateTitleBadge() {
  const n = Object.entries(S.unread).reduce((a, [id, v]) => a + (muted.has(id) ? 0 : v), 0);
  document.title = (n ? `(${n}) ` : '') + 'Kodchat';
}
/* ---------- chat ro'yxati: o'ng tugma / uzoq bosish menyusi ---------- */
function bindChatMenu(el) {
  const c = S.chats.find(x => x.id === el.dataset.cid);
  if (!c) return;
  el.addEventListener('contextmenu', e => { e.preventDefault(); chatMenu(c, e.clientX, e.clientY); });
  let lp;
  el.addEventListener('touchstart', e => { const t = e.touches[0]; lp = setTimeout(() => { el.dataset.held = '1'; chatMenu(c, t.clientX, t.clientY); }, 450); }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(ev => el.addEventListener(ev, () => clearTimeout(lp), { passive: true }));
  el.addEventListener('click', e => { if (el.dataset.held) { delete el.dataset.held; e.stopPropagation(); e.preventDefault(); } }, true);
}
function chatMenu(c, x, y) {
  document.querySelector('.mmenu')?.remove();
  const item = (label, fn, cls) => h('button', { type: 'button', class: cls || '', onclick: () => { menu.remove(); fn(); } }, label);
  const peer = c.peer;
  const menu = h('div', { class: 'mmenu' },
    peer ? item(c.blockedByMe ? 'Blokdan chiqarish' : 'Bloklash', () => setBlock(peer.id, !c.blockedByMe, c.title), c.blockedByMe ? '' : 'danger') : null,
    item("Chatni o'chirish", () => hideChat(c), 'danger'));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
  setTimeout(() => addEventListener('pointerdown', function f(e) { if (!menu.contains(e.target)) { menu.remove(); removeEventListener('pointerdown', f); } }), 0);
}
async function setBlock(uid, on, name) {
  if (on && !confirm(`${name} bloklansinmi? U sizga xabar yoza olmaydi va hikoyalaringizni ko'rmaydi.`)) return;
  try {
    await api(`/users/${uid}/block`, 'POST', { on });
    toast(on ? 'Bloklandi' : 'Blokdan chiqarildi');
    await loadChats();
  } catch (e) { toast(e.message); }
}
async function hideChat(c) {
  if (!confirm("Chat ro'yxatdan o'chirilsinmi? Yangi xabar kelsa qayta chiqadi.")) return;
  try {
    await api(`/chats/${c.id}/hide`, 'POST', {});
    await loadChats();
  } catch (e) { toast(e.message); }
}

function renderList() {
  const q = $('#q').value.trim().toLowerCase();
  const items = S.chats
    .filter(c => tabMatch(c) && (!q || c.title.toLowerCase().includes(q)))
    .sort((a, b) => b.lastTs - a.lastTs);
  const list = $('#list');
  list.replaceChildren();
  list.append(storyStrip());
  if (!S.me.premium && S.ads && S.ads.length && S.tab === 'all' && !q) {
    const ad = S.ads[0];
    list.append(h('div', { class: 'ad', onclick: openPremium }, h('span', { class: 'ad-tag' }, 'Reklama'), h('b', {}, ad.title), h('small', {}, ad.text)));
  }
  if (!items.length) {
    list.append(h('div', { class: 'none' }, S.chats.length ? 'Hech narsa topilmadi' : h('span', {}, 'Hali chat yo\'q.', h('br'), 'Pastdagi tugma bilan boshlang.')));
    updateTitleBadge(); return;
  }
  for (const c of items) {
    const av = h('div', { class: 'av' }); avatar(av, c.title, c.type, c.peer ? c.peer.avatar : null);
    storyRing(av, c.peer && c.peer.id);
    const un = S.unread[c.id];
    list.append(h('div', { class: 'item' + (c.id === S.active ? ' on' : ''), role: 'button', tabindex: 0, 'data-cid': c.id, onclick: () => openChat(c.id) },
      h('div', { class: 'avw' }, av, c.peer && c.peer.online ? h('i', { class: 'dot-on' }) : null),
      h('div', { class: 'mid' },
        h('div', { class: 'row' },
          h('span', { class: 't' }, kindLabel(c.type) ? icon(c.type === 'channel' ? 'megaphone' : 'users', 14) : null, c.title),
          h('span', { class: 'tm' }, c.last ? listTime(c.last.ts) : '')),
        h('div', { class: 'row' },
          h('span', { class: 'pv' }, preview(c)),
          un ? h('span', { class: 'badge' + (muted.has(c.id) ? ' muted' : '') }, un > 99 ? '99+' : un) : null))));
  }
  list.querySelectorAll('.item').forEach(el => el.addEventListener('keydown', e => { if (e.key === 'Enter') el.click(); }));
  list.querySelectorAll('.item[data-cid]').forEach(bindChatMenu);
  updateTitleBadge();
}

/* =====================================================================
 *  Chat oynasi
 * ===================================================================== */
let lastRendered = null; // oxirgi qo'shilgan xabar (guruhlash uchun)

async function openChat(id) {
  if (typeof clearCtx === 'function') { if (S.edit) { ta.value = ''; } clearCtx(); }
  S.active = id; S.unread[id] = 0;
  $('#empty').hidden = true; $('#chat').hidden = false;
  $('#app').classList.add('open');
  renderList(); renderHead(); renderComposer();
  if (!S.msgs[id]) {
    $('#msgs').replaceChildren(h('div', { class: 'loading' }, h('i'), h('i'), h('i')));
    S.msgs[id] = (await api(`/chats/${id}/messages`)).messages;
  }
  if (S.active === id) renderMsgs();
}
function closeChat() {
  S.active = null;
  $('#chat').hidden = true; $('#empty').hidden = false;
  $('#app').classList.remove('open');
  renderList();
}
$('#b-chat-back').addEventListener('click', closeChat);

// Telegramdagidek: "last seen 2 minutes ago"
function lastSeenText(ts) {
  if (!ts) return 'last seen recently';
  const min = Math.floor((Date.now() - ts) / 60000);
  if (min < 1) return 'last seen just now';
  const ago = (n, w) => `last seen ${n} ${w}${n > 1 ? 's' : ''} ago`;
  if (min < 60) return ago(min, 'minute');
  if (min < 1440) return ago(Math.floor(min / 60), 'hour');
  if (min < 10080) return ago(Math.floor(min / 1440), 'day');
  return 'last seen ' + new Date(ts).toLocaleDateString('ru-RU');
}
// vaqt o'zi yangilanib turishi uchun
setInterval(() => { if (S.active) renderHead(); }, 30000);

function renderHead() {
  const c = activeChat(); if (!c) return;
  const priv = c.type === 'private' && c.peer;
  $('#b-call-a').hidden = !priv; $('#b-call-v').hidden = !priv;
  avatar($('#c-av'), c.title, c.type, c.peer ? c.peer.avatar : null);
  storyRing($('#c-av'), c.peer && c.peer.id);
  $('#c-title').textContent = c.title;
  const sub = $('#c-sub');
  const who = [...(typing[c.id]?.values() || [])].map(u => u.name);
  sub.classList.toggle('typing', !!who.length);
  if (who.length) {
    sub.classList.remove('online');
    const label = c.type === 'private' ? 'typing' : who.length === 1 ? who[0] + ' typing' : who.length + ' kishi typing';
    // matn o'zgarmasa qayta chizmaymiz, aks holda animatsiya boshidan boshlanib sakraydi
    if (sub.dataset.typing !== label) {
      sub.dataset.typing = label;
      sub.replaceChildren(label, h('span', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')));
    }
    return;
  }
  delete sub.dataset.typing;
  sub.classList.toggle('online', !!(priv && c.peer.online));
  sub.textContent = c.type === 'saved' ? 'Faqat siz ko\'ra olasiz'
    : priv ? (c.peer.online ? 'onlayn' : lastSeenText(c.peer.lastSeen))
    : `${c.members} a'zo`;
}
function renderComposer() {
  const c = activeChat();
  const ro = c.type === 'channel' && !c.canPost;
  $('#composer').hidden = ro; $('#readonly').hidden = !ro;
}

/* ---------- xabar tugunlari ---------- */
function codeCard(m) {
  const live = m.live;
  const pre = h('pre', {}, h('code', {}, highlight(m.code, m.lang)));
  const lines = m.code.split('\n').length;
  return h('div', { class: 'code' + (live ? ' live' : ''), onclick: live ? () => openLive(m) : null },
    h('div', { class: 'code-top' },
      h('span', { class: 'lang' }, h('i', { class: 'ld' }), m.lang.toUpperCase(), h('small', {}, ` · ${lines} qator`)),
      h('span', { class: 'sp' }),
      h('button', { class: 'ghost', type: 'button', title: 'Nusxa', onclick: e => { e.stopPropagation(); copy(m.code); } }, icon('copy', 16)),
      live ? h('button', { class: 'run', type: 'button', onclick: e => { e.stopPropagation(); openLive(m); } }, h('i', { class: 'pulse' }), 'Live') : null),
    h('div', { class: 'code-body' }, pre),
    live ? h('div', { class: 'code-hint' }, icon('play', 14), 'Bosing — live server ochiladi') : null);
}

function msgNode(m, prev, chat) {
  const mine = m.userId === S.me.id;
  const first = !prev || prev.userId !== m.userId || m.ts - prev.ts > 300000 || dayKey(prev.ts) !== dayKey(m.ts);
  const showWho = !mine && chat && (chat.type === 'group' || chat.type === 'channel') && first;
  let content, inBubble = false;
  if (m.kind === 'file' && m.lockedFile) content = lockedFileNode(m);
  else if (m.kind === 'codefile') content = codeFileNode(m);
  else if (m.kind === 'code') content = codeCard(m);
  else if (m.kind === 'text') { content = h('div', { class: 'bub' }, linkify(m.text)); inBubble = true; }
  else if (KC.nodes && KC.nodes[m.kind]) { content = KC.nodes[m.kind](m); inBubble = m.kind === 'voice' || m.kind === 'file'; }
  else content = h('div', { class: 'bub' }, 'Qo\'llab-quvvatlanmaydigan xabar');
  const time = h('span', { class: 'meta' + (inBubble ? '' : m.kind === 'code' ? ' under' : ' over') }, (m.edited ? 'tahrirlangan ' : '') + hm(m.ts) + (m.userId === S.me.id ? readMark(m) : ''));
  const quote = m.story ? h('div', { class: 'quote' }, h('b', {}, 'Hikoyaga javob · ' + m.story.name), h('span', {}, m.story.text)) : m.reply ? h('div', { class: 'quote', onclick: () => jumpTo(m.reply.id) }, h('b', {}, m.reply.name || 'Xabar'), h('span', {}, m.reply.text)) : null;
  const fwd = m.fwd ? h('div', { class: 'fwdl' }, '↪ Yo\'naltirilgan · ' + m.fwd) : null;
  const reacts = m.reactions && Object.keys(m.reactions).length ? h('div', { class: 'reacts' }, Object.entries(m.reactions).map(([e, ids]) =>
    h('button', { type: 'button', class: (ids.includes(S.me.id) ? 'me' : '') + (EMOJIS.includes(e) ? '' : ' anim'), onclick: () => react(m, e) }, e + (ids.length > 1 ? ' ' + ids.length : '')))) : null;
  const mc = h('div', { class: 'mc' }, showWho ? h('div', { class: 'who', style: `--h:${hue(m.userName)}` }, m.userName) : null, fwd, quote, content, time, reacts);
  if (inBubble) content.append(time);
  const row = h('div', { class: 'msg' + (mine ? ' mine' : '') + (first ? ' first' : '') + ' last', 'data-id': m.id });
  if (chat && chat.type === 'group' && !mine) {
    const av = h('div', { class: 'av mav' }); avatar(av, m.userName, 'private');
    row.append(av);
  }
  row.append(mc);
  row.addEventListener('contextmenu', e => { e.preventDefault(); msgMenu(m, e.clientX, e.clientY); });
  let lp; row.addEventListener('touchstart', e => { const t = e.touches[0]; lp = setTimeout(() => msgMenu(m, t.clientX, t.clientY), 450); }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(ev => row.addEventListener(ev, () => clearTimeout(lp), { passive: true }));
  row.addEventListener('dblclick', e => { if (!e.target.closest('.code,a,button,video,audio,img,input,textarea')) setReply(m); });
  // telefon: xabarni o'ngga surish = javob berish
  let swX = null, swY = null;
  row.addEventListener('touchstart', e => { swX = e.touches[0].clientX; swY = e.touches[0].clientY; }, { passive: true });
  row.addEventListener('touchmove', e => {
    if (swX === null) return;
    const dx = e.touches[0].clientX - swX, dy = e.touches[0].clientY - swY;
    if (Math.abs(dy) > Math.abs(dx)) { swX = null; row.style.transform = ''; return; }
    if (dx > 0) { row.style.transition = 'none'; row.style.transform = `translateX(${Math.min(dx, 70)}px)`; }
  }, { passive: true });
  const swReset = () => { swX = null; row.style.transition = 'transform .2s'; row.style.transform = ''; };
  row.addEventListener('touchend', e => {
    if (swX === null) return;
    const dx = e.changedTouches[0].clientX - swX;
    swReset();
    if (dx > 60) { if (navigator.vibrate) navigator.vibrate(10); setReply(m); }
  });
  row.addEventListener('touchcancel', swReset);
  return row;
}

/* ---------- xabar menyusi: reaksiya, javob, tahrir, o'chirish ---------- */
const EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const EMOJIS_EXTRA = ['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🤐', '🤨', '😐', '😑', '😶', '😏', '😒', '🙄', '😬', '😌', '😔', '😪', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '🥵', '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '😎', '🤓', '🧐', '😕', '😟', '🙁', '😮', '😲', '😳', '🥺', '😦', '😧', '😨', '😰', '😥', '😢', '😭', '😱', '😖', '😣', '😞', '😓', '😩', '😫', '😤', '😡', '😠', '🤬', '😈', '👿', '💀', '💩', '🤡', '👻', '👽', '🤖', '👍', '👎', '👊', '✊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🤝', '🙏', '✌️', '🤞', '🤟', '🤘', '👌', '🤏', '👈', '👉', '👆', '👇', '👋', '🤚', '🖐', '✋', '🖖', '💪', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💯', '💢', '💥', '💫', '💦', '💨', '💬', '💭', '💤', '✨', '⭐', '🌟', '💎', '🔥', '⚡', '🎉', '🎊', '🏆', '🥇', '🎁', '🎈', '🎵', '🎶', '🎤', '🎧', '🚀', '✅', '❌', '❓', '❗', '⚠️', '🚫', '🔔', '💡', '🌸', '🌹', '🌻', '🌼', '🌷', '🌱', '🌲', '🌳', '🍀', '🍁', '🍂', '🌈', '☀️', '🌙', '🌊', '🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🐧', '🐦', '🦄', '🐝', '🐛', '🦋', '🐌', '🐞', '🐢', '🐍', '🦖', '🐙', '🐬', '🐳', '🦈', '🍎', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🍒', '🍑', '🥭', '🥝', '🍅', '🥑', '🍕', '🍔', '🍟', '🌭', '🌮', '🍣', '🍜', '🍝', '🍩', '🍪', '🎂', '🍰', '🍫', '🍬', '🍭', '☕', '🍵', '🍺', '🍻', '🥂', '🍷', '🥤', '⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🎮', '🎲', '🧩', '🎯', '🎳', '🎸', '🎹', '🎺', '🎻', '🥁', '📱', '💻', '⌚', '📷', '🎥', '📺', '🔑', '🔒', '📌', '📎', '📚', '💰', '💸', '🧠', '👀', '👅', '🦷', '🚗', '🚕', '🚌', '✈️', '🛸', '🚲', '🏠', '🏖', '🌍', '🌎', '🗽', '🗼', '🏰', '🌃', '🎡'];
function pickEmoji(cb) {
  if (!S.me.premium) return toast("Qo'shimcha animatsion emojilar Premium uchun");
  const close = modal('Emoji', body(h('div', { class: 'emo-grid' },
    EMOJIS_EXTRA.map(e => h('button', { type: 'button', onclick: () => { close(); cb(e); } }, e)))));
}
const reactBy = (m, e) => api(`/messages/${m.id}/react`, 'POST', { emoji: e }).catch(x => toast(x.message));
const react = reactBy;
function msgMenu(m, x, y) {
  document.querySelector('.mmenu')?.remove();
  const mine = m.userId === S.me.id, chat = activeChat();
  const item = (ic, label, fn, cls) => h('button', { type: 'button', class: cls || '', onclick: () => { menu.remove(); fn(); } }, icon(ic, 18), label);
  const menu = h('div', { class: 'mmenu' },
    h('div', { class: 'emo' }, EMOJIS.map(e => h('button', { type: 'button', onclick: () => { menu.remove(); react(m, e); } }, e)),
      h('button', { type: 'button', class: 'more', 'aria-label': 'Boshqa emoji', onclick: () => { menu.remove(); pickEmoji(e => react(m, e)); } }, '＋')),
    item('back', 'Javob berish', () => setReply(m)),
    m.userId === S.me.id ? item('info', "Ko'rishlar", () => openReaders(m)) : null,
    item('send', 'Yo\'naltirish', () => pickChat(c => api(`/chats/${c.id}/messages`, 'POST', { fwd: { type: 'message', id: m.id } }))),
    m.kind === 'text' || m.kind === 'code' ? item('copy', 'Nusxa olish', () => copy(m.kind === 'code' ? m.code : m.text)) : null,
    mine && m.kind === 'text' ? item('pencil', 'Tahrirlash', () => setEdit(m)) : null,
    item('trash', "O'chirish", () => confirmDelete(m, chat), 'danger'));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
  setTimeout(() => addEventListener('pointerdown', function f(e) { if (!menu.contains(e.target)) { menu.remove(); removeEventListener('pointerdown', f); } }), 0);
}
function composerBar() {
  let bar = $('#ctx-bar');
  if (!bar) { bar = h('div', { id: 'ctx-bar', class: 'ctx-bar', hidden: true }); $('#composer').prepend(bar); }
  return bar;
}
function clearCtx() { S.reply = null; S.edit = null; composerBar().hidden = true; }
function showCtx(title, text) {
  const bar = composerBar(); bar.hidden = false;
  bar.replaceChildren(h('div', {}, h('b', {}, title), h('span', {}, text)), h('button', { type: 'button', 'aria-label': 'Bekor', onclick: () => { clearCtx(); if (S.edit === null) { ta.value = ta.value; } } }, '✕'));
}
function setReply(m) { S.edit = null; S.reply = m.id; showCtx(m.userName, KC.lastText(m)); ta.focus(); }
function setEdit(m) { S.reply = null; S.edit = m.id; showCtx('Tahrirlash', m.text.slice(0, 80)); ta.value = m.text; ta.dispatchEvent(new Event('input')); ta.focus(); }
function patchMsg(m) {
  const list = S.msgs[m.chatId]; if (!list) return;
  const i = list.findIndex(x => x.id === m.id); if (i < 0) return;
  list[i] = m;
  const old = $('#msgs').querySelector(`.msg[data-id="${m.id}"]`);
  if (m.chatId === S.active && old) {
    const n = msgNode(m, list[i - 1] || null, activeChat());
    n.classList.toggle('last', old.classList.contains('last'));
    old.replaceWith(n);
  }
}
function confirmDelete(m, chat) {
  const canAll = m.userId === S.me.id || !!(chat && chat.ownerId === S.me.id);
  const cb = h('input', { type: 'checkbox' });
  cb.checked = canAll;
  const close = modal("Xabarni o'chirish", body(
    h('p', { class: 'hint' }, "Bu xabarni o'chirasizmi?"),
    canAll ? h('label', { class: 'chk' }, cb, h('span', {}, 'Hamma uchun ham o\'chirilsin')) : null,
    h('div', { class: 'dlg-btns' },
      h('button', { type: 'button', class: 'pbtn', onclick: () => close() }, 'Bekor qilish'),
      h('button', { type: 'button', class: 'pbtn danger', onclick: guard(async () => {
        close();
        const forAll = canAll && cb.checked;
        await api(`/messages/${m.id}/delete`, 'POST', forAll ? {} : { forAll: false });
        if (!forAll) dropMsg({ id: m.id, chatId: m.chatId });
      }) }, "O'chirish"))));
}
function dropMsg(d) {
  const list = S.msgs[d.chatId]; if (!list) return;
  const i = list.findIndex(x => x.id === d.id); if (i < 0) return;
  list.splice(i, 1);
  const chat = S.chats.find(c => c.id === d.chatId);
  if (chat) { const l = list[list.length - 1]; chat.last = l ? { kind: l.kind, text: KC.lastText(l), ts: l.ts, by: l.userName } : null; renderList(); }
  if (d.chatId === S.active) { const box = $('#msgs'), st = box.scrollTop; renderMsgs(); box.scrollTop = st; updateDown(); }
}
let typSent = 0;
const typing = {}; // chatId -> Map(userId -> { name, timer })
function onTyping(d) {
  const users = typing[d.chatId] || (typing[d.chatId] = new Map());
  clearTimeout(users.get(d.userId)?.timer);
  users.set(d.userId, { name: d.name, timer: setTimeout(() => stopTyping(d.chatId, d.userId), 3500) });
  if (d.chatId === S.active) renderHead();
}
function stopTyping(chatId, userId) {
  const users = typing[chatId];
  if (!users || !users.has(userId)) return;
  clearTimeout(users.get(userId).timer);
  users.delete(userId);
  if (chatId === S.active) renderHead();
}
function daySep(ts) { return h('div', { class: 'day' }, h('span', {}, dayLabel(ts))); }

function renderMsgs() {
  const box = $('#msgs'); const chat = activeChat();
  box.replaceChildren();
  lastRendered = null;
  const list = S.msgs[S.active] || [];
  if (!list.length) {
    box.append(h('div', { class: 'hint-empty' }, h('b', {}, chat && chat.type === 'saved' ? 'Bu yerga eslatma va kodlarni saqlang' : 'Hali xabar yo\'q'), h('span', {}, 'Birinchi bo\'lib yozing')));
  }
  let prev = null;
  for (const m of list) { appendNode(box, m, prev, chat); prev = m; }
  lastRendered = prev;
  box.scrollTop = box.scrollHeight;
  updateDown();
}
function appendNode(box, m, prev, chat) {
  if (!prev || dayKey(prev.ts) !== dayKey(m.ts)) box.append(daySep(m.ts));
  const n = msgNode(m, prev, chat);
  if (prev) {
    const pn = box.querySelector(`.msg[data-id="${prev.id}"]`);
    if (pn && !n.classList.contains('first')) pn.classList.remove('last');
  }
  box.append(n);
}
// o'qilganlik belgisi: ✓ yuborilgan, ✓✓ o'qilgan (nechta ko'rgani bilan)
function readMark(m) {
  const n = (m.readers || []).length;
  if (!n) return ' ✓';
  return ' ✓✓' + (n > 1 ? ' ' + n : '');
}
// kim ko'rgani va qachon
function openReaders(m) {
  const list = (m.readers || []).slice().sort((x, y) => x.ts - y.ts);
  modal(`Ko'rishlar: ${list.length}`, body(list.length
    ? h('div', { class: 'rd-list' }, list.map(r => h('div', { class: 'rd-row' }, h('b', {}, r.name || "Noma'lum"), h('small', {}, hm(r.ts)))))
    : h('p', { class: 'hint' }, "Hali hech kim o'qimagan")));
}
function onMessage(m) {
  stopTyping(m.chatId, m.userId); // xabar keldi — "typing" o'chadi
  if (m.chatId === S.active && m.userId !== S.me.id) api(`/chats/${m.chatId}/read`, 'POST', {}).catch(() => {});
  const list = S.msgs[m.chatId];
  const chat = S.chats.find(x => x.id === m.chatId);
  if (list && !list.some(x => x.id === m.id)) {
    const prev = list[list.length - 1] || null;
    list.push(m);
    if (m.chatId === S.active) {
      const box = $('#msgs');
      box.querySelector('.hint-empty')?.remove();
      const near = box.scrollHeight - box.scrollTop - box.clientHeight < 180;
      appendNode(box, m, prev, chat);
      if (near || m.userId === S.me.id) box.scrollTop = box.scrollHeight;
      else { downCount++; updateDown(); }
    }
  }
  if (!chat) { loadChats().catch(() => {}); return; }
  chat.last = { kind: m.kind, text: KC.lastText(m), ts: m.ts, by: m.userName };
  chat.lastTs = m.ts;
  if ((m.chatId !== S.active || document.hidden) && m.userId !== S.me.id) {
    S.unread[m.chatId] = (S.unread[m.chatId] || 0) + 1;
    if (!muted.has(m.chatId)) pop();
  }
  renderList();
}
const lastText = m => (m.kind === 'code' ? m.lang : m.kind === 'voice' ? 'Ovozli xabar' : m.kind === 'video' ? 'Dumaloq video' : m.kind === 'photo' ? 'Rasm' : m.kind === 'file' ? (m.media && m.media.name) || 'Fayl' : m.text.slice(0, 80));

/* ---------- pastga tushish tugmasi ---------- */
let downCount = 0;
function updateDown() {
  const box = $('#msgs');
  const far = box.scrollHeight - box.scrollTop - box.clientHeight > 320;
  if (!far) downCount = 0;
  $('#b-down').hidden = !far;
  const n = $('#down-n'); n.hidden = !downCount; n.textContent = downCount;
}
$('#msgs').addEventListener('scroll', updateDown, { passive: true });
$('#b-down').addEventListener('click', () => { const b = $('#msgs'); b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' }); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.active) { S.unread[S.active] = 0; renderList(); } });

/* ---------- LIVE oynasi ---------- */
function openLive(m) {
  const url = '/live/' + m.id;
  const frame = h('iframe', { src: url, title: 'Live ko\'rinish', sandbox: 'allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock' });
  const stage = h('div', { class: 'live-stage' }, h('div', { class: 'live-dev', 'data-size': 'desktop' }, frame));
  const dev = stage.firstChild;
  const sizes = [['monitor', 'desktop', 'Kompyuter'], ['tablet', 'tablet', 'Planshet'], ['mobile', 'mobile', 'Telefon']];
  const seg = h('div', { class: 'seg' }, sizes.map(([ic, k, t], i) => h('button', { type: 'button', class: i === 0 ? 'on' : '', title: t, 'aria-label': t, onclick: e => {
    dev.dataset.size = k; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget));
  } }, icon(ic, 18))));
  const actions = h('div', { class: 'live-tools' }, seg,
    h('button', { class: 'tool', type: 'button', title: 'Yangilash', onclick: () => { frame.src = url; } }, icon('refresh', 18)),
    h('a', { class: 'tool', href: url, target: '_blank', rel: 'noopener', title: 'Yangi tabda ochish' }, icon('external', 18)));
  modal('Live · ' + m.lang.toUpperCase(), stage, { wide: true, dark: true, actions });
}

/* =====================================================================
 *  Xabar yuborish
 * ===================================================================== */
const ta = $('#t-msg');
function syncSend() {
  const has = !!ta.value.trim();
  $('#b-send').hidden = !has;
  const code = S.codeMode;
  $('#b-mic').hidden = has || code; $('#b-cam').hidden = has || code;
  $('#b-cfile').hidden = has || !code; $('#b-view').hidden = !code; $('#b-folder').hidden = has;
}
ta.addEventListener('input', () => {
  if (S.active && Date.now() - typSent > 2500 && ta.value) { typSent = Date.now(); api(`/chats/${S.active}/typing`, 'POST', {}).catch(() => {}); } ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 180) + 'px'; syncSend(); });
ta.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !S.codeMode && !e.isComposing) { e.preventDefault(); send(); }
  if (e.key === 'Escape' && (S.reply || S.edit)) { if (S.edit) { ta.value = ''; ta.dispatchEvent(new Event('input')); } clearCtx(); }
  if (e.key === 'ArrowUp' && !ta.value) { const l = (S.msgs[S.active] || []).filter(x => x.userId === S.me.id && x.kind === 'text').pop(); if (l) { e.preventDefault(); setEdit(l); } }
  if (e.key === 'Tab' && S.codeMode) { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); }
});
$('#b-send').addEventListener('click', () => send());
$('#b-mode').addEventListener('click', () => {
  S.codeMode = !S.codeMode;
  syncSend();
  $('#b-mode').classList.toggle('on', S.codeMode);
  $('#s-lang').hidden = !S.codeMode; $('#comp-hint').hidden = !S.codeMode;
  $('#comp-row').classList.toggle('codemode', S.codeMode);
  ta.placeholder = S.codeMode ? 'Kodni shu yerga yozing yoki joylang' : 'Xabar yozing';
  ta.focus();
});
const send = guard(async () => {
  const text = ta.value;
  if (!text.trim() || !S.active) return;
  const btn = $('#b-send'); btn.disabled = true;
  try {
    if (S.edit) {
      const r = await api(`/messages/${S.edit}/edit`, 'POST', { text });
      patchMsg(r.message); clearCtx(); ta.value = ''; ta.style.height = 'auto'; syncSend();
      return;
    }
    const payload = S.codeMode ? { kind: 'code', code: text, lang: $('#s-lang').value } : { text };
    if (S.reply) payload.replyTo = S.reply;
    const r = await api(`/chats/${S.active}/messages`, 'POST', payload);
    ta.value = ''; ta.style.height = 'auto'; syncSend(); clearCtx();
    onMessage(r.message);
  } finally { btn.disabled = false; ta.focus(); }
});

/* =====================================================================
 *  Formalar: yangi chat, guruh, kanal, a'zo
 * ===================================================================== */
$('#b-new').addEventListener('click', () => {
  const opt = (ic, t, d, fn) => h('button', { class: 'opt', type: 'button', onclick: () => { close(); fn(); } },
    h('span', { class: 'opt-ic' }, icon(ic, 20)), h('span', { class: 'opt-tx' }, h('b', {}, t), h('span', {}, d)));
  const close = modal('Yangi chat', body(
    opt('users', 'Yangi guruh', 'A\'zolarning hammasi yozadi', () => formChat('group')),
    opt('megaphone', 'Yangi kanal', 'Faqat siz yozasiz, boshqalar o\'qiydi', () => formChat('channel')),
    opt('user', 'Shaxsiy chat', 'Telefon raqam bo\'yicha', formPrivate),
    opt('search', 'Guruh va kanallarni topish', 'Ochiq chatlarga qo\'shiling', formDiscover)));
});

function formChat(type) {
  const title = h('input', { maxlength: 60, placeholder: type === 'group' ? 'Guruh nomi' : 'Kanal nomi', required: true });
  const about = h('input', { maxlength: 200, placeholder: 'Qisqacha tavsif (ixtiyoriy)' });
  const pub = h('input', { type: 'checkbox', checked: true });
  const form = h('form', {}, h('label', {}, 'Nomi'), title, h('label', {}, 'Tavsif'), about,
    h('label', { class: 'chk' }, pub, 'Ochiq (qidiruvda ko\'rinadi)'),
    h('button', { class: 'primary', type: 'submit' }, 'Yaratish'));
  const close = modal(type === 'group' ? 'Yangi guruh' : 'Yangi kanal', body(form));
  form.addEventListener('submit', guard(async e => {
    e.preventDefault();
    const r = await api('/chats', 'POST', { type, title: title.value, about: about.value, isPublic: pub.checked });
    close(); await loadChats(); openChat(r.chat.id);
  }));
  title.focus();
}
function formPrivate() {
  const phone = h('input', { type: 'tel', placeholder: '+998 90 123 45 67', required: true });
  const form = h('form', {}, h('label', {}, 'Telefon raqam'), phone, h('button', { class: 'primary', type: 'submit' }, 'Chat ochish'));
  const close = modal('Shaxsiy chat', body(form));
  form.addEventListener('submit', guard(async e => {
    e.preventDefault();
    const r = await api('/chats/private', 'POST', { phone: phone.value });
    close(); await loadChats(); openChat(r.chat.id);
  }));
  phone.focus();
}
function formDiscover() {
  const q = h('input', { placeholder: 'Nom bo\'yicha qidirish' });
  const res = h('div', { class: 'rows' });
  const run = guard(async () => {
    const r = await api('/discover?q=' + encodeURIComponent(q.value));
    res.replaceChildren(...(r.chats.length ? r.chats.map(c => {
      const av = h('div', { class: 'av' }); avatar(av, c.title, c.type);
      return h('div', { class: 'req' }, av,
        h('div', {}, h('b', {}, c.title), h('small', {}, `${kindLabel(c.type)} · ${c.members} a'zo${c.about ? ' · ' + c.about : ''}`)),
        h('button', { class: 'pill', type: 'button', onclick: guard(async () => { await api(`/chats/${c.id}/join`, 'POST'); close(); await loadChats(); openChat(c.id); }) }, 'Qo\'shilish'));
    }) : [h('div', { class: 'none' }, 'Ochiq guruh yoki kanal topilmadi')]));
  });
  const close = modal('Topish', body(q, res));
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 250); });
  run(); q.focus();
}
function addMemberForm() {
  const phone = h('input', { type: 'tel', placeholder: '+998 90 123 45 67', required: true });
  const form = h('form', {}, h('label', {}, 'A\'zo telefon raqami'), phone, h('button', { class: 'primary', type: 'submit' }, 'Qo\'shish'));
  const close = modal('A\'zo qo\'shish', body(form));
  form.addEventListener('submit', guard(async e => {
    e.preventDefault();
    await api(`/chats/${S.active}/members`, 'POST', { phone: phone.value });
    close(); await loadChats(); toast('A\'zo qo\'shildi');
  }));
  phone.focus();
}

/* =====================================================================
 *  Chat haqida (profil paneli)
 * ===================================================================== */
function jumpTo(id) {
  const n = document.querySelector(`.msg[data-id="${id}"]`);
  if (!n) { toast('Bu xabar yuklanmagan (eski xabar)'); return; }
  n.scrollIntoView({ block: 'center' });
  n.classList.add('flash'); setTimeout(() => n.classList.remove('flash'), 1800);
}
const rowTitle = m => (m.kind === 'video' ? 'Dumaloq video · ' + fmt(m.media.dur)
  : m.kind === 'voice' ? 'Ovozli xabar · ' + fmt(m.media.dur)
  : m.kind === 'file' ? m.media.name
  : m.lang + ' · ' + ((m.code.split('\n').find(l => l.trim()) || '').slice(0, 60)));

const showShared = guard(async (chatId, key, label) => {
  const r = await api(`/chats/${chatId}/shared?type=${key}`);
  let rows;
  if (key === 'links') {
    rows = r.links.map(l => h('div', { class: 'srow' },
      h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer nofollow' }, l.url),
      h('small', {}, `${l.userName} · ${dt(l.ts)}`)));
  } else if (key === 'photos') {
    rows = [h('div', { class: 'pgrid' }, r.messages.map(m => h('img', { src: KC.mediaUrl(m), loading: 'lazy', alt: m.media.name, onclick: () => { close(); jumpTo(m.id); } })))];
  } else {
    rows = r.messages.map(m => h('div', { class: 'srow click', onclick: () => { close(); jumpTo(m.id); } },
      h('b', {}, rowTitle(m)), h('small', {}, `${m.userName} · ${dt(m.ts)}`)));
  }
  const close = modal(label, body(h('button', { class: 'back-link', type: 'button', onclick: () => { close(); openInfo(); } }, icon('back', 18), 'Orqaga'), rows));
});

function manageForm(I) {
  const ch = I.chat;
  const title = h('input', { maxlength: 60, value: ch.title, required: true });
  const about = h('input', { maxlength: 200, value: ch.about, placeholder: 'Qisqacha tavsif' });
  const pub = h('input', { type: 'checkbox', checked: ch.isPublic });
  const form = h('form', {}, h('label', {}, 'Nomi'), title, h('label', {}, 'Tavsif'), about,
    I.isOwner ? h('label', { class: 'chk' }, pub, 'Ochiq (qidiruvda ko\'rinadi)') : null,
    h('button', { class: 'primary', type: 'submit' }, 'Saqlash'));
  const close = modal('Boshqarish', body(form));
  form.addEventListener('submit', guard(async e => {
    e.preventDefault();
    const data = { title: title.value, about: about.value };
    if (I.isOwner) data.isPublic = pub.checked;
    await api('/chats/' + ch.id, 'PATCH', data);
    close(); await loadChats(); toast('Saqlandi');
  }));
}

const STAT_DEFS = [
  ['photos', 'photo', 'rasm', 'Rasmlar'], ['videos', 'video', 'dumaloq video', 'Dumaloq videolar'],
  ['files', 'file', 'fayl', 'Fayllar'], ['links', 'link', 'havola', 'Havolalar'],
  ['voice', 'voice', 'ovozli xabar', 'Ovozli xabarlar'], ['code', 'code', 'kod', 'Kodlar'],
];

const openInfo = guard(async () => {
  const c = activeChat(); if (!c) return;
  const I = (await api(`/chats/${c.id}/info`)).info;
  const ch = I.chat, isMuted = muted.has(ch.id);
  const av = h('div', { class: 'av big' }); avatar(av, ch.title, ch.type);
  const sub = ch.type === 'saved' ? 'Faqat siz ko\'ra olasiz' : ch.type === 'private' ? (I.peerOnline ? 'onlayn' : lastSeenText(I.peerLastSeen)) : `${ch.members} a'zo, ${I.online} onlayn`;
  const act = (ic, label, fn) => h('button', { class: 'act', type: 'button', onclick: fn }, h('span', { class: 'act-ic' }, icon(ic, 22)), h('span', {}, label));
  const acts = ch.type === 'saved' ? [] : [act(isMuted ? 'bellOff' : 'bell', isMuted ? 'Ovozli' : 'Ovozsiz', () => {
    if (muted.has(ch.id)) muted.delete(ch.id); else muted.add(ch.id);
    saveMuted(); renderList(); close(); openInfo();
  })];
  if (ch.type === 'private' && ch.peer) {
    acts.push(act('phone', 'Qo\'ng\'iroq', () => { close(); KC.startCall(ch.peer.id, ch.title, false); }));
    acts.push(act('camera', 'Video', () => { close(); KC.startCall(ch.peer.id, ch.title, true); }));
  }
  if (I.canManage) acts.push(act('manage', 'Boshqarish', () => { close(); manageForm(I); }));
  if (I.canAdd) acts.push(act('addUser', 'A\'zo qo\'shish', () => { close(); addMemberForm(); }));
  if (I.canLeave) acts.push(act('leave', 'Chiqish', guard(async () => {
    if (!confirm(`"${ch.title}" dan chiqasizmi?`)) return;
    await api(`/chats/${ch.id}/leave`, 'POST');
    close(); closeChat(); await loadChats();
  })));
  const stats = STAT_DEFS.filter(d => I.stats[d[0]] > 0).map(d =>
    h('button', { class: 'stat', type: 'button', onclick: () => { close(); showShared(ch.id, d[0], d[3]); } },
      icon(d[1]), h('span', {}, h('b', {}, I.stats[d[0]]), ' ' + d[2]), h('i', { class: 'chev' }, icon('back', 16))));
  const members = I.members.length ? [h('div', { class: 'sec' }, `A'zolar · ${I.members.length}`), I.members.map(u => {
    const a = h('div', { class: 'av' }); avatar(a, u.name, 'private', u.avatar);
    const role = u.owner ? h('small', {}, 'egasi') : u.admin ? h('small', { class: 'role-admin' }, 'admin') : null;
    return h('div', { class: 'mem clickable', title: 'Profilini ochish', onclick: e => { if (e.target.closest('button')) return; close(); openUserProfile(u.id); } }, a,
      h('span', {}, u.name, role, ...(u.tags || []).map(t => h('small', { class: 'tagchip' }, t))),
      u.online ? h('span', { class: 'on', title: 'onlayn' }) : null,
      I.isOwner && !u.owner ? h('button', { class: 'ghost mem-act', type: 'button', onclick: () => editTags(ch, u) }, 'Teglar') : null,
      I.canAdmins && !u.owner ? h('button', { class: 'ghost mem-act', type: 'button', onclick: guard(async () => {
        await api(`/chats/${ch.id}/admins`, 'POST', { userId: u.id, op: u.admin ? 'remove' : 'add' });
        close(); await loadChats(); toast(u.admin ? 'Adminlik olib tashlandi' : `${u.name} admin qilindi`); openInfo();
      }) }, u.admin ? 'Olib tashlash' : 'Admin qilish') : null);
  })] : [];
  let peerStories = null;
  if (ch.type === 'private' && ch.peer) {
    const pr = await api('/users/' + ch.peer.id + '/stories').catch(() => ({ stories: [] }));
    peerStories = pr.stories.length ? { userId: ch.peer.id, items: pr.stories } : null;
  }
  const storyRow = peerStories ? h('div', { class: 'pst' },
    h('div', { class: 'pst-head' }, h('b', {}, 'Hikoyalar'), h('span', {}, peerStories.items.length + ' ta')),
    h('div', { class: 'pst-list' }, peerStories.items.map(s => {
      const src = s.media ? `${s.media.url}?token=${encodeURIComponent(S.token)}` : null;
      const thumb = s.media
        ? (s.media.kind === 'video' ? h('video', { src, muted: '', preload: 'metadata' }) : h('img', { src, alt: '' }))
        : h('div', { class: 'ms-txt', style: `background:${s.bg}` }, (s.text || '').slice(0, 30));
      return h('button', { type: 'button', class: 'pst-item', onclick: () => { close(); loadStories().then(() => openStories(ch.peer.id)); } }, thumb);
    }))) : null;

  storyRing(av, ch.type === 'private' && ch.peer && ch.peer.id);
  if (av.onclick) av.onclick = () => { close(); openStories(ch.peer.id); };
  const close = modal(ch.type === 'private' || ch.type === 'saved' ? 'Profil' : (ch.type === 'channel' ? 'Kanal haqida' : 'Guruh haqida'), body(
    h('div', { class: 'info' }, av, h('h3', {}, ch.title), h('div', { class: 'sub' + (I.peerOnline && ch.type === 'private' ? ' online' : '') }, sub),
      ch.about ? h('p', { class: 'about' }, ch.about) : null,
      acts.length ? h('div', { class: 'acts' }, acts) : null,
      storyRow,
      h('div', { class: 'stats' }, stats.length ? stats : (peerStories ? null : h('div', { class: 'none' }, 'Hali ulashilgan narsa yo\'q'))),
      members)));
});
$('#c-click').addEventListener('click', openInfo);
$('#b-info').addEventListener('click', openInfo);
$('#c-click').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openInfo(); } });

/* =====================================================================
 *  Yon menyu
 * ===================================================================== */
let accsOpen = true;
const openSaved = guard(async () => {
  const r = await api('/chats/saved', 'POST');
  await loadChats(); openChat(r.chat.id);
});

/* ---------- premium ---------- */
const fmtUZS = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' UZS';
const PLAN_NAME = { monthly: 'Oylik', annual: 'Yillik' };
// live: hozir ishlaydiganlari. Qolganlari "tez orada" deb belgilangan.
const PERKS = [
  { t: 'Reklamasiz', d: "Chat ro'yxatidagi reklama ko'rinmaydi", live: true },
  { t: 'Profil nishoni ★', d: 'Ismingiz yonida premium belgisi', live: true },
  { t: 'Kengaytirilgan limitlar', d: '3 → 100 guruh/kanal, 15 → 100 MB fayl, 2 → 10 daqiqa ovoz, 30 → 60 soniya video', live: true },
  { t: 'Hikoyalar', d: "Ustuvor tartib va yashirin ko'rish", live: true },
  { t: 'Kodchat Business', d: 'Manzil, ish vaqti va tez javoblar' },
  { t: "Oxirgi ko'rish vaqtlari", d: "Boshqalarning ko'rish vaqtini ko'rish, o'zingiznikini yashirgan holda" },
  { t: 'Ovozni matnga aylantirish', d: "Kelgan ovozli xabarning matnini o'qish" },
  { t: 'Real vaqtda tarjima', d: 'Kanal va chatlarni boshqa tillarga tarjima' },
  { t: 'Animatsion emoji', live: true, d: "Turli to'plamlardan animatsion emoji" },
  { t: 'Emoji statuslari', d: 'Hozirgi faoliyatingiz yonida emoji' },
  { t: 'Xabarlar teglari', d: 'Saqlangan xabarlarni teglar bilan tartiblash' },
  { t: 'Ism va profil ranglari', d: 'Profil va javoblaringiz uchun rang' },
  { t: 'Xabar effektlari', d: '500 dan ortiq animatsiya' },
  { t: 'Premium stikerlar', d: "Qo'shimcha effektli kattaroq stikerlar" },
  { t: 'AI vositalari', d: "Xabar va chatlarni tanlagan uslub va tilga o'tkazish" },
  { t: 'Cheklistlar', d: 'Vazifalarni rejalash, biriktirish va bajarish' },
];

let PM_DRAW = null;   // ochiq premium oynasini jonli yangilash uchun
const openPremium = guard(async () => {
  const st = await api('/premium/status');
  S.me = st.me; renderMe();
  let plan = S.me.premiumPlan || 'annual';
  const box = h('div', { class: 'pm' });
  const close = modal('Kodchat Premium', box, { onClose: () => { PM_DRAW = null; } });
  const draw = () => {
    const me = S.me, pending = me.premiumReq === 'pending', approved = me.premiumReq === 'approved';
    const until = me.premiumUntil ? new Date(me.premiumUntil).toLocaleDateString('uz-UZ') : '';
    const state = me.premium ? h('div', { class: 'pm-state ok' }, `★ Premium faol · ${PLAN_NAME[me.premiumPlan] || ''} · muddati: ${until}`)
      : pending ? h('div', { class: 'pm-state wait' }, "So'rovingiz admin tomonidan ko'rib chiqilmoqda. Tasdiqlangach shu yerda to'lovga o'tasiz.")
      : approved ? h('div', { class: 'pm-state ok' }, "So'rovingiz tasdiqlandi ✓ Endi rejani tanlab to'lang.")
      : me.premiumReq === 'rejected' ? h('div', { class: 'pm-state bad' }, "So'rov rad etilgan. Qayta yuborishingiz mumkin.") : null;
    const plans = h('div', { class: 'pm-plans' }, Object.entries(st.plans).map(([id, p]) =>
      h('label', { class: 'pm-plan' + (plan === id ? ' on' : '') + (pending || me.premium ? ' dis' : '') },
        h('input', { type: 'radio', name: 'plan', value: id, checked: plan === id, disabled: pending || me.premium ? '' : null,
          onchange: () => { plan = id; draw(); } }),
        h('span', { class: 'pm-pn' }, p.name, p.badge ? h('em', {}, p.badge) : null),
        h('span', { class: 'pm-pp' }, id === 'annual' ? `${fmtUZS(p.price)} / yil` : `${fmtUZS(p.price)} / oy`))));
    let cta = null;
    if (!me.premium) {
      if (pending) cta = h('button', { class: 'pm-cta', disabled: '' }, 'Admin tasdiqlashini kuting');
      else if (approved) cta = st.payment
        ? h('button', { class: 'pm-cta', onclick: guard(async () => { const r = await api('/premium/checkout', 'POST', { plan }); location.href = r.url; }) },
            `To'lovga o'tish · ${fmtUZS(st.plans[plan].price)}`)
        : h('button', { class: 'pm-cta', disabled: '' }, "To'lov tizimi hali sozlanmagan");
      else cta = h('button', { class: 'pm-cta', onclick: guard(async () => {
          const r = await api('/premium/request', 'POST', { plan }); S.me = r.me; renderMe(); draw(); toast("So'rov yuborildi. Admin tasdiqlashini kuting");
        }) }, "So'rov yuborish");
    }
    box.replaceChildren(...[
      h('div', { class: 'pm-hero' }, icon('star'), h('b', {}, 'Kodchat Premium'), h('span', {}, "Chegaralardan oshing va imkoniyatlarni oching")),
      me.premium ? null : plans,
      state,
      me.premium ? null : h('ul', { class: 'pm-perks' }, PERKS.map(p => h('li', {},
        h('div', { class: 'pm-tx' }, h('b', {}, p.t), h('small', {}, p.d)),
        h('span', { class: 'pm-tag' + (p.live ? ' live' : '') }, p.live ? (me.premium ? 'faol' : 'premium') : 'tez orada')))),
      h('div', { class: 'pm-foot' }, cta,
        h('small', {}, approved && st.payment ? "To'lov Payme yoki Click sahifasida amalga oshiriladi. Karta ma'lumotlarini faqat o'sha sahifaga kiritasiz." : ''))
    ].filter(Boolean));
  };
  PM_DRAW = draw;
  draw();
});

const openAdmin = guard(async () => {
  const r = await api('/admin/requests');
  let close;
  const decide = (u, approve) => guard(async () => {
    await api('/admin/premium', 'POST', { userId: u.id, approve }); close(); toast(approve ? "Tasdiqlandi. Foydalanuvchi endi to'lov qilishi mumkin" : 'Rad etildi'); openAdmin();
  });
  const reqs = r.requests.length ? r.requests.map(u =>
    h('div', { class: 'req' }, h('div', { class: 'req-tx' }, h('b', {}, u.name), h('small', {}, u.phone + ' · ' + (PLAN_NAME[u.plan] || ''))),
      h('button', { class: 'ok', type: 'button', onclick: decide(u, true) }, 'Tasdiqlash'),
      h('button', { class: 'no', type: 'button', onclick: decide(u, false) }, 'Rad etish'))) : [h('div', { class: 'none' }, "Yangi so'rov yo'q")];

  const results = h('div', { class: 'au-list' });
  const q = h('input', { class: 'au-search', maxlength: 40, placeholder: "Ism yoki telefon bo'yicha qidiring" });
  const grant = async (u, plan) => {
    await api('/admin/grant', 'POST', { userId: u.id, plan });
    toast(`${u.name} ga ${plan === 'monthly' ? '1 oy' : '1 yil'} premium berildi`);
    openAdmin();
  };
  const pickPlan = u => {
    const c2 = modal('Tekinga berish: ' + u.name, body(
      h('p', { class: 'hint' }, 'Muddatni tanlang'),
      h('button', { class: 'opt', type: 'button', onclick: guard(async () => { c2(); await grant(u, 'monthly'); }) },
        h('span', { class: 'opt-tx' }, h('b', {}, '1 oy'), h('span', {}, '30 kun'))),
      h('button', { class: 'opt', type: 'button', onclick: guard(async () => { c2(); await grant(u, 'annual'); }) },
        h('span', { class: 'opt-tx' }, h('b', {}, '1 yil'), h('span', {}, '365 kun')))));
  };
  const userRow = u => h('div', { class: 'req' },
    h('div', { class: 'req-tx' }, h('b', {}, u.name),
      h('small', {}, u.phone + (u.premium ? ' · Premium' + (u.premiumUntil ? ' (' + new Date(u.premiumUntil).toLocaleDateString() + ' gacha)' : '') : ' · Bepul'))),
    u.premium
      ? h('button', { class: 'no', type: 'button', onclick: guard(async () => {
          if (!confirm(`${u.name} ning premiumi bekor qilinsinmi?`)) return;
          await api('/admin/revoke', 'POST', { userId: u.id }); toast('Premium bekor qilindi'); show();
        }) }, 'Bekor qilish')
      : h('button', { class: 'ok', type: 'button', onclick: () => pickPlan(u) }, 'Tekinga berish'));
  let timer;
  const show = guard(async () => {
    const t = q.value.trim();
    if (!t) { results.replaceChildren(h('div', { class: 'none' }, 'Qidirish uchun ism yoki telefon kiriting')); return; }
    const res = await api('/admin/users?q=' + encodeURIComponent(t));
    results.replaceChildren(...(res.users.length ? res.users.map(userRow) : [h('div', { class: 'none' }, 'Topilmadi')]));
  });
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(show, 350); });

  close = modal('Admin', body(
    h('div', { class: 'sec first' }, "Premium so'rovlari"),
    ...reqs,
    h('div', { class: 'sec' }, 'Foydalanuvchilar'),
    q, results));
  show();
});

// reklama: faqat premium bo'lmaganlarga
async function loadAds() {
  try { S.ads = (await api('/ads')).ads; } catch (e) { S.ads = []; }
  renderList();
}
function onMe(me) {
  const old = S.me; S.me = me; renderMe();
  if (PM_DRAW) PM_DRAW();
  loadAds();
  if (me.premium && !old.premium) toast('Premium faollashtirildi ★');
  else if (!me.premium && old.premium) toast('Premium muddati tugadi');
  else if (me.premiumReq === 'approved' && old.premiumReq !== 'approved') toast("So'rov tasdiqlandi. Endi to'lovni amalga oshiring");
  else if (me.premiumReq === 'rejected' && old.premiumReq !== 'rejected') toast("So'rov rad etildi");
}
// To'lovdan qaytganda: provayder tasdiqlaguncha kutamiz (webhook)
async function checkPayment(id) {
  toast("To'lov tekshirilmoqda…");
  for (let i = 0; i < 30; i++) {
    try {
      const r = await api('/premium/order?id=' + encodeURIComponent(id));
      if (r.status === 'paid') { S.me = r.me; renderMe(); loadAds(); if (PM_DRAW) PM_DRAW(); toast('To\'lov qabul qilindi. Premium faol ★'); return; }
      if (r.status === 'cancelled') { toast("To'lov bekor qilindi"); return; }
    } catch (e) { /* qayta urinamiz */ }
    await new Promise(res => setTimeout(res, 2000));
  }
  toast("To'lov hali tasdiqlanmadi. Bir ozdan keyin profilni yangilang");
}

function openProfile() {
  const m = S.me;
  const pick = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: '' });
  const av = h('div', { class: 'av big avatar-pick', title: 'Rasmni o\'zgartirish', onclick: () => pick.click() });
  avatar(av, m.name, undefined, m.avatar);
  const photoBtns = h('div', { class: 'av-acts' },
    h('button', { class: 'ghost', type: 'button', onclick: () => pick.click() }, m.avatar ? 'Rasmni almashtirish' : 'Rasm qo\'yish'),
    m.avatar ? h('button', { class: 'ghost danger', type: 'button', onclick: guard(async () => {
      const r = await api('/me/avatar', 'DELETE'); S.me = r.me; upsertAcc(S.token, S.me); renderMe(); close(); openProfile(); toast("Rasm o'chirildi");
    }) }, "O'chirish") : null);
  const name = h('input', { maxlength: 40, value: m.name, required: true });
  const about = h('input', { maxlength: 100, value: m.about || '', placeholder: 'Masalan: Dasturchi' });
  pick.addEventListener('change', guard(async () => {
    const f = pick.files[0]; if (!f) return;
    if (f.size > 2e6) throw new Error('Rasm 2 MB dan oshmasin');
    const r = await fetch('/api/me/avatar', { method: 'POST', headers: { 'Content-Type': f.type, Authorization: 'Bearer ' + S.token }, body: f });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Rasm yuklanmadi');
    S.me = j.me; upsertAcc(S.token, S.me); renderMe(); close(); openProfile(); toast('Rasm saqlandi');
  }));
  const form = h('form', {}, h('div', { class: 'info' }, av, photoBtns, pick),
    h('label', {}, 'Ism'), name, h('label', {}, 'Holat / haqida'), about,
    h('label', {}, 'Telefon raqam'), h('input', { value: m.phone, disabled: true }),
    h('button', { class: 'ghost', type: 'button', onclick: () => { close(); openMyStories(); } }, 'Mening hikoyalarim'),
    h('button', { class: 'primary', type: 'submit' }, 'Saqlash'));
  const close = modal('Mening profilim', body(form));
  form.addEventListener('submit', guard(async e => {
    e.preventDefault();
    S.me = (await api('/me', 'PATCH', { name: name.value, about: about.value })).me;
    upsertAcc(S.token, S.me); renderMe(); close(); toast('Saqlandi');
  }));
  name.focus();
}

const openContacts = guard(async () => {
  const r = await api('/contacts');
  const q = h('input', { placeholder: 'Qidirish' });
  const list = h('div', { class: 'rows' });
  const draw = () => {
    const t = q.value.trim().toLowerCase();
    const items = r.contacts.filter(u => !t || u.name.toLowerCase().includes(t));
    list.replaceChildren(...(items.length ? items.map(u => {
      const av = h('div', { class: 'av' }); avatar(av, u.name, 'private');
      return h('div', { class: 'req click', onclick: guard(async () => {
        const c = (await api('/chats/private', 'POST', { userId: u.id })).chat;
        close(); await loadChats(); openChat(c.id);
      }) }, h('div', { class: 'avw' }, av, u.online ? h('i', { class: 'dot-on' }) : null),
      h('div', {}, h('b', {}, u.name), h('small', {}, u.online ? 'onlayn' : lastSeenText(u.lastSeen))));
    }) : [h('div', { class: 'none' }, r.contacts.length ? 'Topilmadi' : 'Hali kontakt yo\'q. Raqam bo\'yicha chat oching.')]));
  };
  q.addEventListener('input', draw);
  const close = modal('Kontaktlar', body(q, list,
    h('button', { class: 'primary', type: 'button', onclick: () => { close(); formPrivate(); } }, 'Raqam bo\'yicha qo\'shish')));
  draw();
});

function openSettings() {
  const cur = document.documentElement.dataset.theme || 'auto';
  const acc = S.me;
  const row = (ic, label, fn, right, cls) => h('button', { class: 'opt' + (cls ? ' ' + cls : ''), type: 'button', onclick: fn },
    h('span', { class: 'opt-ic' }, icon(ic, 20)), h('span', { class: 'opt-tx' }, h('b', {}, label)), right || null);
  const toggleRow = (ic, label, on, fn) => {
    const sw = h('span', { class: 'sw' + (on ? ' on' : '') });
    return h('button', { class: 'opt', type: 'button', onclick: () => { on = !on; sw.classList.toggle('on', on); fn(on); } },
      h('span', { class: 'opt-ic' }, icon(ic, 20)), h('span', { class: 'opt-tx' }, h('b', {}, label)), sw);
  };
  const themeOpt = (v, label, ic) => h('button', { class: 'opt' + (cur === v ? ' sel' : ''), type: 'button', onclick: () => { setTheme(v === 'auto' ? null : v); close(); openSettings(); } },
    h('span', { class: 'opt-ic' }, icon(ic, 20)), h('span', { class: 'opt-tx' }, h('b', {}, label)), cur === v ? h('span', { class: 'tick' }, icon('check', 20)) : null);

  const av = h('div', { class: 'av' });
  avatar(av, acc.name, 'private');
  const card = h('div', { class: 'set-card' }, av, h('div', { class: 'set-who' },
    h('b', {}, acc.name), acc.phone ? h('span', {}, acc.phone) : null, acc.username ? h('span', {}, '@' + acc.username) : null));

  const scaleVal = +(localStorage.getItem('kc_scale') || 100);
  const pct = h('span', { class: 'pct' }, scaleVal + '%');
  const slider = h('input', { type: 'range', min: 80, max: 130, step: 5, value: scaleVal, class: 'scale', 'aria-label': 'Interfeys masshtabi' });
  slider.addEventListener('input', () => { localStorage.setItem('kc_scale', slider.value); pct.textContent = slider.value + '%'; applyPrefs(); });

  const close = modal('Sozlamalar', body(
    card,
    h('div', { class: 'sec first' }, 'Hisob'),
    row('user', 'Mening hisobim', () => { close(); openProfile(); }),
    row('star', acc.premium ? 'Premium (faol)' : 'Premium', () => { close(); openPremium(); }),
    h('div', { class: 'sec' }, 'Maxfiylik va xavfsizlik'),
    toggleRow('shield', "Oxirgi kirgan vaqtni yashirish", !!acc.hideSeen, guard(async on => {
      S.me = (await api('/me', 'PATCH', { hideSeen: on })).me;
    })),
    row('shield', 'Bloklangan foydalanuvchilar', () => { close(); openBlocked(); }),
    h('button', { class: 'opt danger', type: 'button', onclick: guard(async () => {
      if (!confirm('Barcha qurilmalardan chiqasizmi?')) return;
      await api('/logout-all', 'POST'); close(); logout(true);
    }) }, h('span', { class: 'opt-ic' }, icon('leave', 20)), h('span', { class: 'opt-tx' }, h('b', {}, 'Barcha qurilmalardan chiqish'), h('span', {}, 'Shu hisobning hamma seanslari tugatiladi'))),
    h('div', { class: 'sec' }, 'Chat sozlamalari'),
    themeOpt('auto', "Qurilma bo'yicha", 'monitor'), themeOpt('light', "Yorug'", 'gear'), themeOpt('dark', "Qorong'u", 'moon'),
    h('div', { class: 'sec' }, 'Chat foni'),
    chatBgPicker(),
    h('div', { class: 'sec' }, 'Papkalar'),
    row('bookmark', 'Papkalar', () => { close(); openFolders(); }, h('span', { class: 'hint' }, (S.folders || []).length + ' ta')),
    h('div', { class: 'sec' }, 'Ko\'rinish'),
    h('div', { class: 'set-range' }, h('span', { class: 'opt-tx' }, h('b', {}, 'Interfeys masshtabi')), pct),
    h('div', { class: 'set-range' }, slider),
    toggleRow('gear', 'Animatsiyalar', localStorage.getItem('kc_anim') !== 'off', on => {
      localStorage.setItem('kc_anim', on ? 'on' : 'off'); applyPrefs();
    }),
    h('div', { class: 'sec' }, 'Yordam'),
    row('info', 'Yordam (Kodchat AI)', () => { close(); openAI(); })));
}

const EMOJI_SET = ['😀','🎉','🌟','🚀','🐱','🍕','🎈','💙','🔥','🌈','🦋','⚡','🍀','🎵','☕','🌸','🐶','🍩','⭐','🎨','🌙','🍓'];
// tizim rejimi o'zgarganda (dark/light), oldindan belgilangan fon ham moslashadi
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyChatBg());

const CHAT_PRESETS = {
  oq:      { name: 'Oq',      light: '#ffffff', dark: '#1b2535' },
  yashil:  { name: 'Yashil',  light: '#dcefe2', dark: '#14261c' },
  kok:     { name: "Ko'k",    light: '#d6e6fb', dark: '#132440' },
  pushti:  { name: 'Pushti',  light: '#f8dfe9', dark: '#2b1822' },
  sariq:   { name: 'Sariq',   light: '#fbf0d2', dark: '#2a2412' },
  kulrang: { name: 'Kulrang', light: '#e4e6ea', dark: '#1c1f24' },
  tungi:   { name: 'Moviy-kulrang', light: '#c5d3e6', dark: '#0c131f' },
};
// Haqiqiy tungi osmon: ko'p mayda nuqta-yulduzlar + kam sonli yirik, nur taratuvchi yulduzlar
function buildStarTile(seed0, bright) {
  const dark = effectiveDark();
  const tints = dark ? ['#ffffff', '#ffffff', '#d7e5ff', '#fff3dc', '#b9d0ff'] : ['#1d2b4a', '#2a3b63', '#33477a'];
  let seed = seed0;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const f = n => n.toFixed(1);
  let defs = '', items = '', size;
  if (!bright) {
    size = 300;
    for (let i = 0; i < 95; i++) {
      const r = 0.35 + Math.pow(rnd(), 2.2) * 0.9;
      const op = (dark ? 0.3 : 0.18) + rnd() * (dark ? 0.65 : 0.3);
      items += `<circle cx="${f(rnd() * size)}" cy="${f(rnd() * size)}" r="${f(r)}" fill="${tints[Math.floor(rnd() * tints.length)]}" opacity="${op.toFixed(2)}"/>`;
    }
  } else {
    size = 420;
    const glows = dark ? ['#ffffff', '#cfe0ff', '#ffe9c4'] : ['#3a5bd0', '#5b7be0'];
    glows.forEach((c, i) => {
      defs += `<radialGradient id="g${i}"><stop offset="0" stop-color="${c}" stop-opacity="${dark ? 0.9 : 0.35}"/><stop offset="0.25" stop-color="${c}" stop-opacity="${dark ? 0.28 : 0.12}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
    });
    for (let i = 0; i < 9; i++) {
      const x = 20 + rnd() * (size - 40), y = 20 + rnd() * (size - 40);
      const gi = Math.floor(rnd() * glows.length), c = glows[gi];
      const core = 1.1 + rnd() * 1.3, halo = 7 + rnd() * 9;
      items += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(halo)}" fill="url(#g${gi})"/>`;
      if (i % 3 === 0) {  // ba'zi yulduzlarda ingichka nur chiziqlari (difraksiya)
        const L = 9 + rnd() * 9;
        items += `<path d="M${f(x - L)} ${f(y)}H${f(x + L)}M${f(x)} ${f(y - L)}V${f(y + L)}" stroke="${c}" stroke-width="0.5" stroke-linecap="round" opacity="${dark ? 0.55 : 0.3}"/>`;
      }
      items += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(core)}" fill="${dark ? '#ffffff' : c}"/>`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><defs>${defs}</defs>${items}</svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
}
function setChatBg(v) {
  if (v) localStorage.setItem('kc_chat_bg', v); else localStorage.removeItem('kc_chat_bg');
  localStorage.removeItem('kc_chat_pat');
  applyChatBg();
}
function applyChatBg() {
  const st = document.documentElement.style;
  const clear = () => ['--chat-bg', '--chat-layer', '--chat-layer-size', '--chat-layer-repeat', '--dots', '--chat-anim-layer', '--chat-anim-layer2'].forEach(p => st.removeProperty(p));
  // rang: oldindan belgilangan (rejimga qarab) yoki qo'lda tanlangan hex
  const bg = localStorage.getItem('kc_chat_bg');
  const preset = CHAT_PRESETS[bg];
  if (preset) st.setProperty('--chat-bg', effectiveDark() ? preset.dark : preset.light);
  else if (bg && /^#[0-9a-f]{6}$/i.test(bg)) st.setProperty('--chat-bg', bg);
  else st.removeProperty('--chat-bg');

  const pat = localStorage.getItem('kc_chat_pat');
  const img = localStorage.getItem('kc_chat_img');
  st.removeProperty('--chat-anim-layer'); st.removeProperty('--chat-anim-layer2');
  st.removeProperty('--chat-layer'); st.removeProperty('--chat-layer-size'); st.removeProperty('--chat-layer-repeat');
  if (pat === 'emoji') {
    st.setProperty('--chat-anim-layer', buildStarTile(11, false));
    st.setProperty('--chat-anim-layer2', buildStarTile(29, true));
    st.setProperty('--dots', 'transparent');
  } else if (pat === 'img' && img) {
    st.setProperty('--chat-layer', `url("${img}")`); st.setProperty('--chat-layer-size', 'cover');
    st.setProperty('--chat-layer-repeat', 'no-repeat'); st.setProperty('--dots', 'transparent');
  } else {
    st.removeProperty('--dots');
  }
}
function compressImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Rasm o'qilmadi")); };
    img.onload = () => {
      let max = 1600, q = 0.8, out = '';
      for (let i = 0; i < 6; i++) {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        out = c.toDataURL('image/jpeg', q);
        if (out.length < 2.4e6) break;
        max = Math.round(max * 0.75); q = 0.7;
      }
      URL.revokeObjectURL(url);
      out.length < 2.4e6 ? resolve(out) : reject(new Error('Rasm juda katta'));
    };
    img.src = url;
  });
}
function chatBgPicker() {
  const wrap = h('div', { class: 'bg-row' });
  const fileIn = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: '' });
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0]; if (!f) return;
    if (f.size > 12e6) { toast('Rasm 12 MB dan oshmasin'); return; }
    try {
      const data = await compressImage(f);
      try { localStorage.setItem('kc_chat_img', data); }
      catch (e) { toast("Rasm xotiraga sig'madi, kichikroq rasm tanlang"); return; }
      localStorage.setItem('kc_chat_pat', 'img'); applyChatBg(); paint(); toast('Chat foni saqlandi');
    } catch (e) { toast(e.message); }
  });
  const paint = () => {
    const cur = localStorage.getItem('kc_chat_bg');
    const pat = localStorage.getItem('kc_chat_pat');
    const curKey = cur ? (CHAT_PRESETS[cur] ? cur : '__custom') : null;
    const std = { key: null, name: 'Standart', css: 'linear-gradient(135deg,#d3deec,#b9c9e2)' };
    const items = [std, ...Object.entries(CHAT_PRESETS).map(([k, p]) => ({ key: k, name: p.name, css: p.light }))];
    const colorBtns = items.map(it => h('button', {
      class: 'bg-sw' + (!pat && (it.key || null) === curKey ? ' on' : ''),
      type: 'button', title: it.name, 'aria-label': it.name, style: `background:${it.css}`,
      onclick: () => { setChatBg(it.key); paint(); },
    }));
    const emojiBtn = h('button', {
      class: 'bg-sw emo' + (pat === 'emoji' ? ' on' : ''), type: 'button', title: 'Yulduzli osmon', 'aria-label': 'Yulduzli osmon',
      onclick: () => { localStorage.setItem('kc_chat_pat', 'emoji'); applyChatBg(); paint(); },
    }, '✦');
    const imgBtn = h('button', {
      class: 'bg-sw txt' + (pat === 'img' ? ' on' : ''), type: 'button', title: "Rasm qo'yish", 'aria-label': "Rasm qo'yish",
      onclick: () => fileIn.click(),
    }, 'Rasm');
    const custom = h('input', { type: 'color', value: (cur && /^#/.test(cur) ? cur : '#d3deec'), title: 'Boshqa rang', 'aria-label': 'Boshqa rang',
      onchange: e => { setChatBg(e.target.value); paint(); } });
    wrap.replaceChildren(...colorBtns, emojiBtn, imgBtn, custom, fileIn);
  };
  paint();
  return wrap;
}

function applyPrefs() {
  const sc = +(localStorage.getItem('kc_scale') || 100);
  document.documentElement.style.zoom = sc === 100 ? '' : String(sc / 100);
  document.documentElement.classList.toggle('no-anim', localStorage.getItem('kc_anim') === 'off');
}

/* ---------- Papkalar ---------- */
function tabMatch(c) {
  if (S.tab === 'all') return true;
  if (S.tab.startsWith('f:')) {
    const f = (S.folders || []).find(x => 'f:' + x.id === S.tab);
    return !!f && f.chatIds.includes(c.id);
  }
  return c.type === S.tab;
}
function renderFolderTabs() {
  const tabs = $('#tabs');
  tabs.querySelectorAll('button.ftab').forEach(b => b.remove());
  (S.folders || []).forEach(f => tabs.append(h('button', { class: 'ftab' + (S.tab === 'f:' + f.id ? ' on' : ''), 'data-t': 'f:' + f.id }, f.name)));
  if (S.tab.startsWith('f:') && !(S.folders || []).some(f => 'f:' + f.id === S.tab)) S.tab = 'all';
  // telefonda Guruhlar/Kanallar yashirilgan: ularda qolib ketmaslik uchun
  // yashirilgan yorliqlarda (kompyuterda: shaxsiy/guruh/kanal, telefonda: guruh/kanal) qolib ketmaslik uchun
  const narrow = matchMedia('(max-width:900px)').matches;
  const hidden = narrow ? ['group', 'channel'] : ['private', 'group', 'channel'];
  if (hidden.includes(S.tab)) S.tab = 'all';
  document.querySelectorAll('#tabs button[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === S.tab));
}
async function loadFolders() {
  const r = await api('/folders');
  S.folders = r.folders;
  renderFolderTabs();
  renderList();
}
async function openFolders() {
  await loadFolders().catch(() => {});
  let close;
  const rows = (S.folders || []).length
    ? S.folders.map(f => h('div', { class: 'set-row' },
        h('span', {}, h('b', {}, f.name), h('small', {}, ` ${f.chatIds.length} ta chat`)),
        h('button', { type: 'button', class: 'pbtn', onclick: () => { close(); openFolderEditor(f); } }, 'Tahrirlash'),
        h('button', { type: 'button', class: 'pbtn danger', onclick: guard(async () => {
          if (!confirm(`"${f.name}" papkasi o'chirilsinmi?`)) return;
          await api(`/folders/${f.id}/delete`, 'POST', {});
          await loadFolders();
          close(); openFolders();
        }) }, "O'chirish")))
    : [h('p', { class: 'hint' }, "Hali papka yo'q. Chatlarni guruhlash uchun yangi papka yarating.")];
  close = modal('Papkalar', body(...rows,
    h('button', { class: 'opt', type: 'button', onclick: () => { close(); openFolderEditor(null); } },
      h('span', { class: 'opt-ic' }, icon('plus', 20)), h('span', { class: 'opt-tx' }, h('b', {}, 'Yangi papka yaratish')))));
}
function openFolderEditor(f) {
  const picked = new Set(f ? f.chatIds : []);
  const name = h('input', { maxlength: 24, placeholder: 'Papka nomi' });
  name.value = f ? f.name : '';
  const list = h('div', { class: 'fl-list' }, S.chats.map(c => {
    const cb = h('input', { type: 'checkbox' });
    cb.checked = picked.has(c.id);
    cb.addEventListener('change', () => { if (cb.checked) picked.add(c.id); else picked.delete(c.id); });
    return h('label', { class: 'chk' }, cb, h('span', {}, c.title));
  }));
  const save = guard(async () => {
    const n = name.value.trim();
    if (!n) return toast('Papka nomini kiriting');
    const data = { name: n, chatIds: [...picked] };
    if (f) await api(`/folders/${f.id}/update`, 'POST', data);
    else await api('/folders', 'POST', data);
    await loadFolders();
    close(); openFolders();
  });
  const close = modal(f ? 'Papkani tahrirlash' : 'Yangi papka', body(
    name,
    h('div', { class: 'sec' }, 'Chatlar'),
    list,
    h('div', { class: 'dlg-btns' },
      h('button', { type: 'button', class: 'pbtn', onclick: () => { close(); openFolders(); } }, 'Bekor qilish'),
      h('button', { type: 'button', class: 'pbtn ok', onclick: save }, 'Saqlash'))));
}
function openBlocked() {
  api('/blocked').then(r => {
    const list = r.users.length
      ? h('div', { class: 'set-list' }, r.users.map(u => h('div', { class: 'set-row' },
          h('span', {}, u.name),
          h('button', { type: 'button', class: 'pbtn', onclick: guard(async () => {
            await api(`/users/${u.id}/block`, 'POST', { on: false });
            toast('Blokdan chiqarildi');
            openBlocked();
          }) }, 'Blokdan chiqarish'))))
      : h('p', { class: 'hint' }, "Bloklangan foydalanuvchilar yo'q");
    modal('Bloklangan foydalanuvchilar', body(list));
  }).catch(e => toast(e.message));
}

function closeDrawer() { const d = $('#drawer'); d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); }
function openDrawer() {
  if (!S.me) return;
  buildDrawer();
  const d = $('#drawer'); d.classList.add('open'); d.setAttribute('aria-hidden', 'false');
}
const dItem = (ic, label, fn) => h('button', { class: 'd-item', type: 'button', onclick: () => { closeDrawer(); fn(); } }, icon(ic), h('span', {}, label));

function buildDrawer() {
  const box = $('#d-accs');
  box.hidden = !accsOpen;
  $('#d-chev').setAttribute('aria-expanded', String(accsOpen));
  box.replaceChildren(
    ...getAccs().map(a => {
      const av = h('div', { class: 'av' }); avatar(av, a.name, 'private');
      return h('button', { class: 'd-acc' + (a.token === S.token ? ' on' : ''), type: 'button',
        onclick: () => { if (a.token === S.token) return; localStorage.setItem('kc_token', a.token); location.reload(); } },
      av, h('span', { class: 'd-acc-tx' }, h('b', {}, a.name), a.phone ? h('small', {}, a.phone) : null), a.token === S.token ? icon('check', 18) : null);
    }),
    h('button', { class: 'd-acc add', type: 'button', onclick: () => { closeDrawer(); showAuth(true); } },
      h('span', { class: 'plus' }, icon('plus')), h('span', {}, 'Hisob qo\'shish')));
  const sw = h('span', { class: 'sw' + (effectiveDark() ? ' on' : '') });
  const night = h('button', { class: 'd-item', type: 'button', onclick: () => { setTheme(effectiveDark() ? 'light' : 'dark'); sw.classList.toggle('on', effectiveDark()); } },
    icon('moon'), h('span', {}, 'Tungi rejim'), sw);
  $('#d-menu').replaceChildren(...[
    dItem('user', 'Mening profilim', openProfile),
    dItem('star', S.me.premium ? 'Premium (faol)' : 'Premium', openPremium),
    ...(S.me.isAdmin ? [dItem('shield', "Premium so'rovlari", openAdmin)] : []),
    h('div', { class: 'd-sep' }),
    dItem('users', 'Yangi guruh', () => formChat('group')),
    dItem('megaphone', 'Yangi kanal', () => formChat('channel')),
    dItem('addUser', 'Kontaktlar', openContacts),
    dItem('star', 'Kodchat AI', openAI),
    dItem('phone', 'Qo\'ng\'iroqlar', () => KC.openCalls()),
    dItem('bookmark', 'Saqlangan xabarlar', openSaved),
    h('div', { class: 'd-sep' }),
    dItem('gear', 'Sozlamalar', openSettings),
    night,
    dItem('leave', 'Chiqish', () => logout()),
  ]);
}
$('#b-menu').addEventListener('click', openDrawer);
$('#d-scrim').addEventListener('click', closeDrawer);
$('#d-chev').addEventListener('click', () => { accsOpen = !accsOpen; buildDrawer(); });
$('.d-who').addEventListener('click', () => { closeDrawer(); openProfile(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });

/* =====================================================================
 *  Boshqa modullar uchun umumiy interfeys
 * ===================================================================== */
const KC = window.KC = {
  S, $, h, api, toast, guard, icon, hydrateIcons, avatar, modal, body, fmt, dt, hm, hue, muted,
  activeChat, onMessage, lastText, openChat, loadChats, syncSend, nodes: {},
  mediaUrl: m => m.media.url + '?token=' + encodeURIComponent(S.token),
};

/* ===== Hikoyalar (stories.js dan ko'chirildi: IIFE ichida bo'lishi shart) ===== */
/* =====================================================================
 *  Hikoyalar (24 soat): ko'rish, javob, reaksiya, yo'naltirish, joylash
 * ===================================================================== */
const BGS = ['#2f6bea', '#e5484d', '#30a46c', '#8e4ec6', '#f76b15', '#1f2937'];
let SV = null;

async function loadStories() {
  const r = await api('/stories');
  S.stories = r.groups;
  renderList(); if (S.active) renderHead();
}

// postlar soniga qarab bo'lingan aylana; har bo'lak o'z postining holatini ko'rsatadi
function ringGradient(items) {
  const part = 360 / items.length, gap = items.length > 1 ? Math.min(10, part * 0.3) : 0;
  const stops = items.map((x, i) => {
    const a = i * part + gap / 2, b = (i + 1) * part - gap / 2;
    const color = x.seen ? 'var(--story-seen)' : 'var(--story-new)';
    return `transparent ${i * part}deg ${a}deg, ${color} ${a}deg ${b}deg, transparent ${b}deg ${(i + 1) * part}deg`;
  });
  return `conic-gradient(${stops.join(', ')})`;
}
// profil rasmi atrofidagi aylana: ko'k — yangi post, to'q rang — ko'rilgan
function storyRing(av, uid) {
  const g = uid && (S.stories || []).find(x => x.userId === uid);
  av.classList.toggle('has-story', !!g);
  if (g) av.style.setProperty('--ring', ringGradient(g.items)); else av.style.removeProperty('--ring');
  av.onclick = g ? e => { e.stopPropagation(); openStories(uid); } : null;
}

function storyTile(g, label, onClick, add) {
  const av = h('div', { class: 'av sr-av' });
  avatar(av, g.name, 'private', g.avatar);
  storyRing(av, g.userId);
  return h('button', { type: 'button', class: 'st', onclick: onClick },
    h('div', { class: 'sr' }, av, add ? h('i', { class: 'plus' }, '+') : null),
    h('span', {}, label));
}

function storyStrip() {
  const groups = S.stories || [];
  const mine = groups.find(g => g.userId === S.me.id);
  const addTile = h('button', { type: 'button', class: 'st', onclick: newStory },
    h('div', { class: 'sr add' }, h('div', { class: 'av' }, icon('pencil', 20)), h('i', { class: 'plus' }, '+')),
    h('span', {}, 'Hikoya'));
  const tiles = groups.map(g => storyTile(g, g.userId === S.me.id ? 'Siz' : g.name.split(' ')[0], () => openStories(g.userId)));
  return h('div', { class: 'stories' }, addTile, tiles);
}

async function openMyStories() {
  await loadStories().catch(() => {});
  const mine = (S.stories || []).find(g => g.userId === S.me.id);
  const items = mine ? mine.items : [];
  let close;
  const list = items.length
    ? h('div', { class: 'ms-list' }, items.slice().reverse().map(s => {
        const src = s.media ? `${s.media.url}?token=${encodeURIComponent(S.token)}` : null;
        const thumb = s.media
          ? (s.media.kind === 'video' ? h('video', { src, muted: '', preload: 'metadata' }) : h('img', { src, alt: '' }))
          : h('div', { class: 'ms-txt', style: `background:${s.bg}` }, (s.text || '').slice(0, 40));
        return h('div', { class: 'ms-row' },
          h('div', { class: 'ms-thumb' }, thumb),
          h('div', { class: 'ms-info' }, h('b', {}, hm(s.ts)), h('span', {}, `👁 ${s.views} · ❤️ ${s.likes || 0}`)),
          h('button', { type: 'button', class: 'pbtn', onclick: () => { close(); openStories(S.me.id); } }, "Ko'rish"),
          h('button', { type: 'button', class: 'pbtn danger', onclick: guard(async () => {
            if (!confirm("Hikoyani o'chirasizmi?")) return;
            await api(`/stories/${s.id}/delete`, 'POST', {});
            await loadStories().catch(() => {});
            close(); openMyStories();
          }) }, "O'chirish"));
      }))
    : h('p', { class: 'hint' }, "Hozircha faol hikoyalaringiz yo'q");
  close = modal('Mening hikoyalarim', body(list));
}

function firstUnseen(g) { const i = g.items.findIndex(x => !x.seen); return i < 0 ? 0 : i; }

function openStories(uid) {
  const gi = (S.stories || []).findIndex(g => g.userId === uid);
  if (gi < 0) return;
  SV = { gi, i: firstUnseen(S.stories[gi]), t: null };
  document.removeEventListener('keydown', storyKey);
  document.addEventListener('keydown', storyKey);
  drawStory();
}

function closeStories() {
  if (SV) clearTimeout(SV.t);
  SV = null;
  $('#story')?.remove();
  document.removeEventListener('keydown', storyKey);
  renderList(); if (S.active) renderHead(); // ko'rilgan aylana rangi yangilansin
}

function storyKey(e) {
  if (!SV) return;
  if (e.key === 'Escape') closeStories();
  else if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'ArrowLeft') step(-1);
}

function step(d) {
  if (!SV) return;
  const groups = S.stories;
  SV.i += d;
  if (SV.i >= groups[SV.gi].items.length) {
    if (SV.gi < groups.length - 1) { SV.gi++; SV.i = 0; } else return closeStories();
  } else if (SV.i < 0) {
    if (SV.gi > 0) { SV.gi--; SV.i = groups[SV.gi].items.length - 1; } else SV.i = 0;
  }
  drawStory();
}

function armStory(sec) {
  if (!SV || $('#story')?.classList.contains('paused')) return;
  clearTimeout(SV.t);
  const run = $('#story .sbars i.run b');
  if (run) run.style.animationDuration = sec + 's';
  SV.t = setTimeout(() => step(1), sec * 1000);
}

function drawStory() {
  if (!SV) return;
  clearTimeout(SV.t);
  const g = S.stories[SV.gi], s = g && g.items[SV.i];
  if (!s) return closeStories();
  const mine = g.userId === S.me.id;
  if (!mine && !s.seen) { s.seen = true; api(`/stories/${s.id}/view`, 'POST', {}).catch(() => {}); }
  $('#story')?.remove();

  const bars = h('div', { class: 'sbars' }, g.items.map((_, k) =>
    h('i', { class: k < SV.i ? 'done' : k === SV.i ? 'run' : '' }, h('b'))));
  const av = h('div', { class: 'av' });
  avatar(av, g.name, 'private', g.avatar);
  const head = h('div', { class: 'shead' }, av,
    h('div', { class: 'sname' }, h('b', {}, mine ? 'Siz' : g.name), h('span', {}, hm(s.ts))),
    h('button', { class: 'sx', type: 'button', 'aria-label': 'Yopish', onclick: closeStories }, '✕'));

  let stage, vid = null;
  if (s.media) {
    const src = `${s.media.url}?token=${encodeURIComponent(S.token)}`;
    let media;
    if (s.media.kind === 'video') {
      vid = h('video', { src, playsinline: '' });
      vid.addEventListener('loadedmetadata', () => {
        // video oxirigacha o'ynaydi: keyingisiga faqat 'ended' o'tkazadi, taymer emas
        const run = $('#story .sbars i.run b');
        if (run && SV && vid.isConnected) run.style.animationDuration = (Number.isFinite(vid.duration) ? vid.duration : 60) + 's';
      });
      vid.addEventListener('ended', () => { if (SV && vid.isConnected) step(1); });
      vid.addEventListener('error', () => { if (SV && vid.isConnected) armStory(5); });
      vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); });
      media = vid;
    } else {
      media = h('img', { src, alt: '' });
    }
    stage = h('div', { class: 'smedia' }, media, s.text ? h('div', { class: 'stext over' }, s.text) : null);
  } else {
    stage = h('div', { class: 'stage', style: `background:${s.bg}` }, h('div', { class: 'stext' }, s.text));
  }

  let foot;
  if (mine) {
    foot = h('div', { class: 'sfoot' },
      h('button', { type: 'button', class: 'spill', onclick: () => viewers(s) }, `👁 ${s.views} ta ko'rdi`),
      h('span', { class: 'spill slikes' }, `❤️ ${s.likes || 0}`),
      h('button', { type: 'button', class: 'spill', onclick: async () => {
        if (!confirm("Hikoyani o'chirasizmi?")) return;
        await api(`/stories/${s.id}/delete`, 'POST', {}).catch(e => toast(e.message));
        await loadStories().catch(() => {});
        closeStories();
      } }, "🗑 O'chirish"));
  } else {
    const inp = h('input', { class: 'sreply', placeholder: 'Javob yozing…', maxlength: 4000 });
    inp.addEventListener('focus', () => {
      clearTimeout(SV.t); $('#story')?.classList.add('paused'); vid?.pause();
    });
    inp.addEventListener('blur', () => {
      $('#story')?.classList.remove('paused');
      if (!SV) return;
      if (vid) vid.play().catch(() => {}); else armStory(3);
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' && inp.value.trim()) { e.preventDefault(); sendStoryReply(s, inp.value.trim()); }
    });
    const likeBtn = h('button', { type: 'button', class: 'slike' + (s.liked ? ' on' : ''), 'aria-label': 'Layk', onclick: async () => {
      try {
        const r = await api(`/stories/${s.id}/like`, 'POST', {});
        s.liked = r.liked; s.likes = r.likes;
        likeBtn.classList.toggle('on', r.liked);
        likeBtn.lastChild.textContent = r.likes ? ' ' + r.likes : '';
      } catch (e) { toast(e.message); }
    } }, '❤️', h('span', {}, s.likes ? ' ' + s.likes : ''));
    const reacts = h('div', { class: 'sreacts' }, likeBtn, EMOJIS.filter(e => e !== '❤️').map(e =>
      h('button', { type: 'button', onclick: () => storyReact(s, e) }, e)),
      h('button', { type: 'button', class: 'more', 'aria-label': 'Boshqa emoji', onclick: () => pickEmoji(e => storyReact(s, e)) }, '＋'));
    const fwd = h('button', { type: 'button', class: 'spill', 'aria-label': "Yo'naltirish", onclick: () =>
      pickChat(c => api(`/chats/${c.id}/messages`, 'POST', { fwd: { type: 'story', id: s.id } })) }, '↪');
    foot = h('div', { class: 'sfoot' }, reacts, h('div', { class: 'srow' }, inp, fwd));
  }

  const wrap = h('div', { id: 'story', class: 'story', role: 'dialog' }, bars, head, stage, foot,
    h('div', { class: 'tap l', onclick: () => step(-1) }), h('div', { class: 'tap r', onclick: () => step(1) }));
  document.body.append(wrap);
  if (!vid) armStory(5);
}

async function sendStoryReply(s, text) {
  try {
    const r = await api(`/stories/${s.id}/reply`, 'POST', { text });
    closeStories();
    await loadChats();
    openChat(r.chat.id);
  } catch (e) { toast(e.message); }
}

async function storyReact(s, e) {
  try {
    await api(`/stories/${s.id}/react`, 'POST', { emoji: e });
    const f = h('div', { class: 'fl' }, e);
    document.body.append(f);
    setTimeout(() => f.remove(), 1200);
  } catch (x) { toast(x.message); }
}

function viewers(s) {
  api(`/stories/${s.id}/viewers`, 'POST', {}).then(r => {
    modal("Hikoyani ko'rganlar", body(r.viewers.length
      ? h('ul', { class: 'vlist' }, r.viewers.map(v => h('li', {}, v.name)))
      : h('p', {}, "Hali hech kim ko'rmadi")));
  }).catch(e => toast(e.message));
}

function newStory() {
  let bg = BGS[0], pick = null;
  const area = h('textarea', { maxlength: 280, rows: 2, placeholder: 'Matn (ixtiyoriy)' });
  const prev = h('div', { class: 'prev' });
  const drawPrev = () => {
    prev.replaceChildren();
    if (!pick) {
      prev.append(h('div', { class: 'stage small', style: `background:${bg}` }, h('div', { class: 'stext' }, area.value || 'Hikoya matni')));
      return;
    }
    const el = pick.kind === 'video' ? h('video', { src: pick.src, muted: '', playsinline: '' }) : h('img', { src: pick.src, alt: '' });
    prev.append(h('div', { class: 'pmedia' }, el, h('button', { type: 'button', class: 'spill xmedia', onclick: () => { pick = null; drawPrev(); } }, '✕')));
  };
  area.addEventListener('input', () => { if (!pick) drawPrev(); else drawPrev(); });

  const grid = h('div', { class: 'ggrid', hidden: true });
  const fileIn = h('input', { type: 'file', accept: 'image/*,video/*', hidden: true });
  fileIn.addEventListener('change', () => {
    const f = fileIn.files[0];
    if (!f) return;
    const kind = f.type.startsWith('video/') ? 'video' : 'photo';
    const src = URL.createObjectURL(f);
    if (kind === 'video') {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.src = src;
      v.onloadedmetadata = () => {
        pick = { file: f, kind, src }; drawPrev();
      };
      v.onerror = () => toast("Video o'qib bo'lmadi");
    } else {
      pick = { file: f, kind, src }; drawPrev();
    }
  });
  const fileBtn = h('button', { type: 'button', class: 'pbtn', onclick: () => fileIn.click() }, '📁 Fayl tanlash');
  const galBtn = h('button', { type: 'button', class: 'pbtn', onclick: async () => {
    if (!grid.hidden) { grid.hidden = true; return; }
    try {
      const r = await api('/gallery');
      grid.replaceChildren();
      if (!r.items.length) grid.append(h('p', { class: 'hint' }, "Galereya bo'sh. Avval rasm yoki video yuboring."));
      r.items.forEach(it => {
        const src = `${it.url}?token=${encodeURIComponent(S.token)}`;
        grid.append(h('button', { type: 'button', class: 'gcell', onclick: () => {
          pick = { ref: it.ref, kind: it.kind, src }; grid.hidden = true; drawPrev();
        } }, it.kind === 'video' ? h('video', { src, muted: '', preload: 'metadata' }) : h('img', { src, alt: '', loading: 'lazy' }),
          it.kind === 'video' ? h('i', { class: 'vbadge' }, '▶') : null));
      });
      grid.hidden = false;
    } catch (e) { toast(e.message); }
  } }, '🖼 Galereya');

  const sw = h('div', { class: 'swatches' }, BGS.map(c => h('button', {
    type: 'button', class: 'sw', style: `background:${c}`,
    onclick: () => { bg = c; drawPrev(); },
  })));
  const btn = h('button', { class: 'primary', type: 'button' }, 'Joylash');
  const close = modal('Yangi hikoya', body(prev, area, h('div', { class: 'gbtns' }, fileBtn, galBtn, fileIn), grid, sw, btn));
  drawPrev();
  btn.onclick = guard(async () => {
    const text = area.value.trim();
    if (!pick && !text) return toast('Matn yoki rasm/video tanlang');
    if (pick && pick.file) {
      btn.disabled = true; btn.textContent = 'Yuklanmoqda…';
      const q = `kind=${pick.kind}&bg=${encodeURIComponent(bg)}&text=${encodeURIComponent(text)}`;
      const r = await fetch(`/api/stories/upload?${q}`, {
        method: 'POST', headers: { Authorization: 'Bearer ' + S.token, 'Content-Type': pick.file.type || 'application/octet-stream' }, body: pick.file });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { btn.disabled = false; btn.textContent = 'Joylash'; throw new Error(j.error || "Yuklab bo'lmadi"); }
    } else {
      await api('/stories', 'POST', { text, bg, ref: pick ? pick.ref : undefined });
    }
    close();
    loadStories().catch(() => {});
  });
  area.focus();
}

function pickChat(fn) {
  const chats = S.chats.slice().sort((a, b) => b.lastTs - a.lastTs);
  const close = modal("Kimga yuborish", body(h('div', { class: 'plist' }, chats.map(c =>
    h('button', { type: 'button', class: 'pitem', onclick: async () => {
      close();
      try { await fn(c); toast('Yuborildi'); } catch (e) { toast(e.message); }
    } }, c.title || 'Saqlangan xabarlar')))));
}

/* ===== Pastki menyu (mobil) va Kodchat AI ===== */
const setMTab = t => document.querySelectorAll('#mnav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
$('#mnav').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const t = b.dataset.tab;
  setMTab(t);
  if (t === 'chats') closeChat();
  else if (t === 'contacts') openContacts();
  else if (t === 'ai') openAI();
  else if (t === 'profile') openProfile();
});

let AI = null;
function aiBubble(role, text) {
  return h('div', { class: 'ai-m ' + role }, text);
}
function openAI() {
  if (AI) return;
  const box = h('div', { class: 'ai-msgs' });
  const inp = h('textarea', { rows: 1, maxlength: 2000, placeholder: "Kodchat haqida so'rang…", 'aria-label': 'Savol' });
  const sendBtn = h('button', { type: 'button', class: 'ai-send', 'aria-label': 'Yuborish' }, icon('send', 18));
  const scroll = () => { box.scrollTop = box.scrollHeight; };
  const close = () => { wrap.remove(); AI = null; setMTab('chats'); document.removeEventListener('keydown', aiEsc); };
  const aiEsc = e => { if (e.key === 'Escape') close(); };
  const clearBtn = h('button', { type: 'button', class: 'ai-ic', 'aria-label': 'Tarixni tozalash', onclick: async () => {
    if (!confirm("Suhbat tarixi o'chirilsinmi?")) return;
    try { await api('/ai/clear', 'POST', {}); box.replaceChildren(); greet(); } catch (e) { toast(e.message); }
  } }, icon('trash', 18));
  const head = h('div', { class: 'ai-head' },
    h('img', { class: 'ai-av', src: '/robot.svg', alt: '' }),
    h('div', { class: 'ai-t' }, h('b', {}, 'Kodchat AI'), h('span', {}, 'AI yordamchi')),
    clearBtn,
    h('button', { type: 'button', class: 'ai-ic', 'aria-label': 'Yopish', onclick: close }, '✕'));
  const wrap = h('div', { id: 'ai', class: 'ai', role: 'dialog' }, head, box,
    h('div', { class: 'ai-bar' }, inp, sendBtn));
  document.body.append(wrap);
  AI = wrap;
  document.addEventListener('keydown', aiEsc);

  function greet() {
    box.append(aiBubble('bot', "Salom! Men Kodchat AI man. Kodchat haqida, uning funksiyalari va ishlatish bo'yicha savollaringizga javob beraman."));
  }
  let busy = false;
  const ask = async () => {
    const text = inp.value.trim();
    if (!text || busy) return;
    busy = true;
    inp.value = ''; inp.style.height = 'auto';
    box.append(aiBubble('user', text));
    const wait = aiBubble('bot typing', '…');
    box.append(wait); scroll();
    try {
      const r = await api('/ai/chat', 'POST', { text });
      wait.className = 'ai-m bot'; wait.textContent = r.reply;
    } catch (e) {
      wait.className = 'ai-m bot err'; wait.textContent = '⚠ ' + e.message;
    }
    busy = false; scroll();
  };
  sendBtn.addEventListener('click', ask);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } });
  inp.addEventListener('input', () => { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 120) + 'px'; });

  api('/ai/history').then(r => {
    if (!r.messages.length) greet();
    r.messages.forEach(m => box.append(aiBubble(m.role === 'user' ? 'user' : 'bot', m.content)));
    scroll();
  }).catch(() => greet());
  inp.focus();
}

$('#b-ai').addEventListener('click', openAI);

applyPrefs();
try { applyChatBg(); } catch (e) { console.error('chat fon xatosi', e); localStorage.removeItem('kc_chat_pat'); }
/* ===== Kod fayllari, Live, teglar ===== */
const TEACH_TAGS_UI = ["o'qituvchi", 'admin'];
const CODE_EXTS = ['html', 'htm', 'css', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'json', 'py', 'java', 'c', 'h', 'cpp', 'cs', 'php', 'go', 'rs', 'rb', 'sql', 'sh', 'xml', 'yml', 'yaml', 'md', 'txt'];
function codeFileNode(m) {
  if (!canOpenCodeMsg(m)) {
    return h('div', { class: 'bub file cfile locked' },
      h('span', { class: 'file-ic' }, '🔒'),
      h('span', { class: 'fn' }, h('b', {}, 'Kod fayli'), h('small', {}, "Faqat egasi, admin yoki o'qituvchi ko'radi")));
  }
  return h('button', { class: 'bub file cfile', type: 'button', onclick: () => openCodeFile(m) },
    h('span', { class: 'file-ic' }, 'KOD'),
    h('span', { class: 'fn' }, h('b', {}, 'Kod fayli'), h('small', {}, 'Ochish uchun bosing')));
}
function previewCode(lang, text, title) {
  const L = String(lang || '').toLowerCase();
  let doc;
  if (L === 'html' || L === 'htm') doc = text;
  else if (L === 'css') doc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${text}</style></head><body><div><h1>Sarlavha</h1><p>Matn</p><button>Tugma</button></div></body></html>`;
  else if (L === 'js' || L === 'javascript') doc = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="app"></div><script>${text}<\/script></body></html>`;
  else return toast("Live faqat HTML, CSS va JavaScript uchun");
  const frame = h('iframe', { class: 'pv-frame', sandbox: 'allow-scripts', title: 'Live' });
  frame.srcdoc = doc;
  modal(title ? 'Live: ' + title : 'Live', body(frame));
}
function showCodeView(title, text) {
  const pre = h('pre', { class: 'cf-code' });
  pre.textContent = text;
  modal(title, body(
    h('div', { class: 'cf-actions' }, h('button', { class: 'pbtn', type: 'button', onclick: () => copy(text) }, 'Nusxa olish')),
    pre));
}
function viewComposerCode() {
  const text = ta.value;
  if (text.trim()) return showCodeView(`Kod (${$('#s-lang').value})`, text);
  codeInput.click();
}
$('#b-view').addEventListener('click', viewComposerCode);

/* ---- Papka yuborish: papkani zip qilib (siqmasdan) yuboradi. Maxfiy fayllar chiqarib tashlanadi ---- */
$('#b-folder').innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const SKIP_RE = /(^|\/)(node_modules|\.git|data)\/|(^|\/)\.env(\.|$)/;
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let crc = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) crc = CRC_T[(crc ^ u8[i]) & 0xFF] ^ (crc >>> 8); return (crc ^ 0xFFFFFFFF) >>> 0; }
async function buildZip(items) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  for (const { path, file } of items) {
    const data = new Uint8Array(await file.arrayBuffer());
    const name = enc.encode(path), crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true); cd.setUint16(12, 0, true); cd.setUint16(14, 0x21, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  let cdSize = 0; central.forEach(c => { cdSize += c.length; });
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, items.length, true); end.setUint16(10, items.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
const folderIn = document.createElement('input');
folderIn.type = 'file';
folderIn.multiple = true;
folderIn.setAttribute('webkitdirectory', '');
const sendFolder = guard(async list => {
  const items = list
    .filter(f => !SKIP_RE.test(f.webkitRelativePath || f.name))
    .map(f => ({ path: f.webkitRelativePath || f.name, file: f }));
  if (!items.length) return toast("Papkada yuborish mumkin bo'lgan fayl yo'q");
  if (items.length > 3000) return toast("Papkada juda ko'p fayl (3000 gacha)");
  const total = items.reduce((s, x) => s + x.file.size, 0);
  if (total > 200e6) return toast("Papka 200 MB dan katta");
  toast('Papka zip qilinmoqda...');
  const zip = await buildZip(items);
  const root = (list[0].webkitRelativePath || 'papka').split('/')[0] || 'papka';
  const r = await fetch(`/api/chats/${S.active}/media?kind=file&dur=0&locked=1&name=${encodeURIComponent(root + '.zip')}`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + S.token, 'Content-Type': 'application/zip' }, body: zip });
  let j = {};
  try { j = await r.json(); } catch (e) { /* bo'sh */ }
  if (!r.ok) throw new Error(j.error || "Yuborib bo'lmadi");
  onMessage(j.message);
  $('#toast').hidden = true;
});
folderIn.addEventListener('change', () => {
  const list = [...folderIn.files];
  folderIn.value = '';
  if (list.length && S.active) sendFolder(list);
});
$('#b-folder').addEventListener('click', () => { if (S.active) folderIn.click(); });


// fayl kartochkasini ochish huquqi: egasi, chat egasi, adminlar, o'qituvchi/admin tagi
function canOpenCodeMsg(m) {
  const c = S.chats.find(x => x.id === S.active);
  if (!c) return false;
  return m.userId === S.me.id || c.ownerId === S.me.id || (c.admins || []).includes(S.me.id)
    || (c.myTags || []).some(t => TEACH_TAGS_UI.includes(t));
}
async function openCodeFile(m) {
  let r;
  try { r = await api(`/codefile/${m.id}`); } catch (e) { return toast(e.message); }
  const pre = h('pre', { class: 'cf-code' });
  pre.textContent = r.text;
  const lang = String(r.lang || '').toLowerCase();
  const actions = h('div', { class: 'cf-actions' },
    h('button', { class: 'pbtn', type: 'button', onclick: () => copy(r.text) }, 'Nusxa olish'),
    h('button', { class: 'pbtn', type: 'button', onclick: () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([r.text], { type: 'text/plain;charset=utf-8' }));
      a.download = r.name || 'kod.txt';
      a.click();
    } }, 'Yuklab olish'),
    ['html', 'htm', 'css', 'js', 'javascript'].includes(lang)
      ? h('button', { class: 'pbtn ok', type: 'button', onclick: () => previewCode(lang, r.text, r.name) }, 'Live') : null);
  modal(r.name || 'Kod fayli', body(h('div', { class: 'cf-meta' }, `${r.lang} · ${r.text.split('\n').length} qator`), actions, pre));
}
const codeInput = $('#f-codefile');
$('#b-cfile').addEventListener('click', () => { if (S.active) codeInput.click(); });
codeInput.addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; sendCodeFile(f); });
const sendCodeFile = guard(async f => {
  if (!f || !S.active) return;
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  toast('Yuborilmoqda...');
  let r;
  if (CODE_EXTS.includes(ext)) {
    // kod fayli: maxfiy kartochka (faqat egasi, admin, o'qituvchi ochadi)
    r = await fetch(`/api/chats/${S.active}/codefile?name=${encodeURIComponent(f.name)}`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + S.token, 'Content-Type': 'text/plain' }, body: f });
  } else {
    // boshqa istalgan fayl (zip, rasm, hujjat va h.k.): oddiy fayl sifatida
    const kind = (f.type || '').startsWith('image/') ? 'photo' : 'file';
    r = await fetch(`/api/chats/${S.active}/media?kind=${kind}&dur=0&locked=1&name=${encodeURIComponent(f.name)}`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + S.token, 'Content-Type': (f.type || 'application/octet-stream').split(';')[0] }, body: f });
  }
  let j = {};
  try { j = await r.json(); } catch (e) { /* bo'sh */ }
  if (!r.ok) throw new Error(j.error || "Yuborib bo'lmadi");
  onMessage(j.message);
  $('#toast').hidden = true;
});
function editTags(ch, u) {
  const cur = new Set(u.tags || []);
  const boxes = TEACH_TAGS_UI.map(t => { const cb = h('input', { type: 'checkbox' }); cb.checked = cur.has(t); return [t, cb]; });
  const extra = h('input', { placeholder: 'Boshqa tag (vergul bilan)', maxlength: 120 });
  extra.value = [...cur].filter(t => !TEACH_TAGS_UI.includes(t)).join(', ');
  const close = modal(`Teglar: ${u.name}`, body(
    ...boxes.map(([t, cb]) => h('label', { class: 'chk' }, cb, h('span', {}, t === "o'qituvchi" ? "O'qituvchi" : 'Admin'))),
    h('div', { class: 'sec' }, 'Boshqa tag'),
    extra,
    h('p', { class: 'hint' }, "O'qituvchi va Admin tagi berilganlar kod fayllarini ochadi."),
    h('div', { class: 'dlg-btns' },
      h('button', { type: 'button', class: 'pbtn', onclick: () => close() }, 'Bekor qilish'),
      h('button', { type: 'button', class: 'pbtn ok', onclick: guard(async () => {
        const tags = [...boxes.filter(([, cb]) => cb.checked).map(([t]) => t),
          ...extra.value.split(',').map(x => x.trim()).filter(Boolean)];
        await api(`/chats/${ch.id}/tags`, 'POST', { userId: u.id, tags: [...new Set(tags)] });
        close(); toast('Teglar saqlandi'); openInfo();
      }) }, 'Saqlash'))));
}

/* ===== Qulflangan fayllar (faqat egasi, admin, o'qituvchi) ===== */
function canOpenLockedHere() {
  const c = S.chats.find(x => x.id === S.active);
  if (!c) return false;
  return c.ownerId === S.me.id || (c.admins || []).includes(S.me.id) || (c.myTags || []).some(t => TEACH_TAGS_UI.includes(t));
}
function lockedFileNode(m) {
  if (!canOpenLockedHere()) {
    return h('div', { class: 'bub file cfile locked' },
      h('span', { class: 'file-ic' }, '🔒'),
      h('span', { class: 'fn' }, h('b', {}, 'Qulflangan fayl'), h('small', {}, "Faqat egasi, admin yoki o'qituvchi ochadi")));
  }
  const ext = ((m.media && m.media.name || '').split('.').pop() || 'fayl').slice(0, 4).toUpperCase();
  const isZip = /\.zip$/i.test((m.media && m.media.name) || '');
  return h('button', { class: 'bub file cfile', type: 'button', onclick: () => (isZip ? openSite(m) : openLockedFile(m)) },
    h('span', { class: 'file-ic' }, ext),
    h('span', { class: 'fn' }, h('b', {}, (m.media && m.media.name) || 'Fayl'), h('small', {}, isZip ? 'Sayt sifatida ochish uchun bosing' : 'Ochish uchun bosing')));
}
// zip sayt: yangi oynada localhost kabi ishga tushadi (brauzer bloklamasligi uchun oyna darhol ochiladi)
function openSite(m) {
  const w = window.open('', '_blank');
  api(`/codesite/${m.id}`).then(r => {
    if (w) w.location.href = r.url;
    else toast("Yangi oyna ochilmadi. Brauzerda ruxsat bering");
  }).catch(e => { if (w) w.close(); toast(e.message); });
}
function parseZip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return [];
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = [];
  for (let k = 0; k < count && p + 46 <= buf.byteLength; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const loff = dv.getUint32(p + 42, true);
    out.push({ name: new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen)), method, csize, size: usize, loff });
    p += 46 + nlen + xlen + clen;
  }
  return out.filter(e => !e.name.endsWith('/'));
}
async function zipText(buf, en) {
  const dv = new DataView(buf);
  const start = en.loff + 30 + dv.getUint16(en.loff + 26, true) + dv.getUint16(en.loff + 28, true);
  const data = buf.slice(start, start + en.csize);
  if (en.method === 0) return new TextDecoder().decode(data);
  if (en.method === 8) return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  throw new Error("Bu siqish turi qo'llab-quvvatlanmaydi");
}
async function openLockedFile(m) {
  let buf;
  try {
    const r = await fetch(KC.mediaUrl(m));
    if (!r.ok) throw new Error(r.status === 403 ? "Bu faylni ochish huquqingiz yo'q" : "Fayl ochilmadi");
    buf = await r.arrayBuffer();
  } catch (e) { return toast(e.message); }
  const name = (m.media && m.media.name) || 'fayl';
  const dl = h('button', { class: 'pbtn', type: 'button', onclick: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buf]));
    a.download = name;
    a.click();
  } }, 'Yuklab olish');
  if (!/\.zip$/i.test(name)) return modal(name, body(dl));
  const entries = parseZip(buf);
  const list = h('div', { class: 'zip-list' }, entries.map(en => {
    const ext = (en.name.split('.').pop() || '').toLowerCase();
    const canLive = ['html', 'htm', 'css', 'js'].includes(ext);
    return h('div', { class: 'zip-row' },
      h('span', { class: 'zip-name' }, en.name),
      h('small', {}, (en.size / 1e3).toFixed(1) + ' KB'),
      canLive ? h('button', { class: 'pbtn ok', type: 'button', onclick: async () => {
        try { const t = await zipText(buf, en); previewCode(ext === 'htm' ? 'html' : ext, t, en.name); }
        catch (e) { toast(e.message); }
      } }, 'Live') : null);
  }));
  const siteBtn = h('button', { class: 'pbtn ok', type: 'button', onclick: () => openSite(m) }, 'Saytni ochish');
  modal(name, body(siteBtn, dl, h('div', { class: 'sec' }, `Fayllar: ${entries.length}`), list));
}

hydrateIcons();
if (S.token) boot().catch(() => showAuth()); else showAuth();
})();


/* =====================================================================
 *  Boshqa foydalanuvchi profili (guruh/kanal a'zosini bosganda)
 * ===================================================================== */
async function openUserProfile(uid) {
  const u = (await api('/users/' + uid)).user;
  const av = h('div', { class: 'av big' }); avatar(av, u.name, 'private', u.avatar);
  const isMe = S.me && u.id === S.me.id;
  storyRing(av, u.id);
  if (av.onclick) av.onclick = () => { close(); openStories(u.id); };
  const close = modal('Profil', body(h('div', { class: 'info' }, av, h('h3', {}, u.name),
    h('div', { class: 'sub' + (u.online ? ' online' : '') }, u.online ? 'onlayn' : lastSeenText(u.lastSeen)),
    u.about ? h('p', { class: 'about' }, u.about) : null,
    isMe ? null : h('div', { class: 'acts' },
      h('button', { class: 'act', type: 'button', onclick: guard(async () => {
        const x = await api('/chats/private', 'POST', { userId: u.id });
        close(); await loadChats(); openChat(x.chat.id);
      }) }, h('span', { class: 'act-ic' }, icon('user', 22)), h('span', {}, 'Xabar yozish'))))));
}

/* =====================================================================
 *  Ro'yxatdan o'tishda ixtiyoriy profil rasmi
 * ===================================================================== */
function photoStep() {
  return new Promise(done => {
    const pick = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: '' });
    const av = h('div', { class: 'av big' }); avatar(av, S.me.name, undefined, null);
    let close;
    pick.addEventListener('change', async () => {
      const f = pick.files[0]; if (!f) return;
      if (f.size > 2e6) { toast('Rasm 2 MB dan oshmasin'); return; }
      try {
        const r = await fetch('/api/me/avatar', { method: 'POST', headers: { 'Content-Type': f.type, Authorization: 'Bearer ' + S.token }, body: f });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Rasm yuklanmadi');
        S.me = j.me; upsertAcc(S.token, S.me); toast('Rasm saqlandi'); close();
      } catch (e) { toast(e.message); }
    });
    close = modal('Profil rasmi', body(h('div', { class: 'info' }, av,
      h('p', { class: 'about' }, "Do'stlaringiz sizni tanishi uchun rasm qo'ying. Buni keyinroq ham qilishingiz mumkin."),
      h('button', { class: 'primary', type: 'button', onclick: () => pick.click() }, 'Rasm tanlash'),
      h('button', { class: 'ghost', type: 'button', onclick: () => close() }, 'Keyinroq'), pick)),
      { onClose: done });
  });
}
