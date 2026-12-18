'use strict';
/*
 * Kodchat — telefon raqam bilan kirish, guruh/kanal/shaxsiy chatlar,
 * "kod yuborsang — bosilganda live ochiladi" funksiyasi.
 * Hech qanday tashqi paket kerak emas: faqat Node.js 18+.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const https = require('https');

const PORT = +process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC = path.join(__dirname, 'public');

// SMS provayder: eskiz | twilio | none (demo: kod ekranda ko'rinadi)
const E = process.env;
const SMS_PROVIDER = (E.SMS_PROVIDER || (E.ESKIZ_EMAIL || E.ESKIZ_TOKEN ? 'eskiz' : E.TWILIO_SID ? 'twilio' : 'none')).toLowerCase();
const REAL_SMS = SMS_PROVIDER !== 'none';
const SHOW_CODE = !REAL_SMS && E.SHOW_CODE !== '0';
const SMS_TEXT = E.SMS_TEXT || 'Kodchat tasdiqlash kodi: {code}';

// Cheklovlar darajalari: bepul va premium
const TIERS = {
  free:    { chats: 3,   code: 20000,  voice: 120, video: 30, bytes: 8e6,  file: 15e6 },
  premium: { chats: 100, code: 200000, voice: 600, video: 60, bytes: 40e6, file: 100e6 },
};
// Hikoya fayli uchun faqat texnik chegara (disk to'lib qolmasligi uchun)
const STORY_MAX = 2 * 1024 ** 3;
// Premium rejalari (UZS). Yillik: oyiga 22 499,17 UZS, −37%
const PLANS = {
  monthly: { name: 'Oylik', price: 35990, days: 30 },
  annual:  { name: 'Yillik', price: 269990, days: 365, badge: '−37%' },
};
// Admin: faqat shu telefon premium so'rovlarini tasdiqlaydi
const ADMIN_PHONE = normPhone('913593198');
// To'lov provayderi: 'payme' yoki 'click'. Karta ma'lumotlari bizga kelmaydi — provayderning o'z sahifasida kiritiladi.
const PAY = {
  provider: String(E.PAYMENT_PROVIDER || '').toLowerCase(),
  paymeId: E.PAYME_MERCHANT_ID || '', paymeKey: E.PAYME_KEY || '',
  clickServiceId: E.CLICK_SERVICE_ID || '', clickMerchantId: E.CLICK_MERCHANT_ID || '', clickSecret: E.CLICK_SECRET_KEY || '',
};
const ADS = [{ title: 'Kodchat Premium', text: 'Reklamasiz muloqot va yanada katta limitlar. Batafsil →' }];
const IMG_MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const LINK_RE = /https?:\/\/[^\s<>"']+/gi;
const cleanName = n => String(n || '').replace(/[\\/\0\r\n"]/g, '_').trim().slice(0, 100) || 'fayl';
const MEDIA_MIME = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'video/webm': 'webm', 'video/mp4': 'mp4' };
const LIVE_LANGS = new Set(['html', 'htm', 'svg', 'js', 'javascript']);

const MEDIA_DIR = path.join(DATA_DIR, 'media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });
const AVATAR_DIR = path.join(DATA_DIR, 'avatars');
fs.mkdirSync(AVATAR_DIR, { recursive: true });
const AV_MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
let db = { users: {}, chats: {}, messages: [], sessions: {}, calls: [], orders: [] };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))); } catch (e) { /* yangi baza */ }
db.orders = db.orders || [];
for (const u of Object.values(db.users)) u.isAdmin = u.phone === ADMIN_PHONE;

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFile(tmp, JSON.stringify(db), err => { if (!err) fs.rename(tmp, DB_FILE, () => {}); });
  }, 200);
}
function saveNow() { try { fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch (e) { /* ignore */ } }
process.on('SIGINT', () => { saveNow(); process.exit(0); });
process.on('SIGTERM', () => { saveNow(); process.exit(0); });

/* ---------- yordamchilar ---------- */
// .env faylini avtomatik o'qish: "node --env-file" shart emas
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
} catch (e) { /* .env yo'q bo'lsa, oddiy muhit o'zgaruvchilari ishlatiladi */ }
const rid = () => crypto.randomBytes(8).toString('hex');
const sendJson = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};
const fail = (res, code, msg) => sendJson(res, code, { error: msg });

function readBody(req, limit = 400000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', c => {
      n += c.length;
      if (n > limit) { reject(new Error('Hajm juda katta')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { const s = Buffer.concat(chunks).toString('utf8'); resolve(s ? JSON.parse(s) : {}); }
      catch (e) { reject(new Error("Noto'g'ri so'rov")); }
    });
    req.on('error', reject);
  });
}

function normPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.length === 9) d = '998' + d; // O'zbekiston mahalliy format
  if (d.length < 10 || d.length > 15) return null;
  return '+' + d;
}
const findByPhone = p => Object.values(db.users).find(u => u.phone === p);

function httpsReq(opts, data) {
  return new Promise((resolve, reject) => {
    const rq = https.request(opts, r => {
      const ch = [];
      r.on('data', c => ch.push(c));
      r.on('end', () => resolve({ status: r.statusCode, body: Buffer.concat(ch).toString() }));
    });
    rq.on('error', reject);
    rq.setTimeout(15000, () => rq.destroy(new Error('SMS server javob bermadi')));
    if (data) rq.write(data);
    rq.end();
  });
}
const form = o => new URLSearchParams(o).toString();

// --- Eskiz.uz: email+parol berilsa token o'zi olinadi va eskirsa yangilanadi ---
let eskizToken = E.ESKIZ_TOKEN || null;
async function eskizLogin() {
  const d = form({ email: E.ESKIZ_EMAIL, password: E.ESKIZ_PASSWORD });
  const r = await httpsReq({ hostname: 'notify.eskiz.uz', path: '/api/auth/login', method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(d) } }, d);
  let j = {}; try { j = JSON.parse(r.body); } catch (e) { /* ignore */ }
  eskizToken = j.data && j.data.token;
  if (!eskizToken) throw new Error('Eskiz login xatosi: ' + r.body.slice(0, 160));
}
async function eskizSend(phone, text, retry = true) {
  if (!eskizToken) await eskizLogin();
  const d = form({ mobile_phone: phone.slice(1), message: text, from: E.ESKIZ_FROM || '4546' });
  const r = await httpsReq({ hostname: 'notify.eskiz.uz', path: '/api/message/sms/send', method: 'POST',
    headers: { Authorization: 'Bearer ' + eskizToken, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(d) } }, d);
  if (r.status === 401 && retry && E.ESKIZ_EMAIL) { eskizToken = null; return eskizSend(phone, text, false); }
  if (r.status >= 300) throw new Error('Eskiz ' + r.status + ': ' + r.body.slice(0, 160));
}

// --- Twilio ---
async function twilioSend(phone, text) {
  const sid = E.TWILIO_SID;
  const params = { To: phone, Body: text };
  if (E.TWILIO_MSG_SERVICE) params.MessagingServiceSid = E.TWILIO_MSG_SERVICE; else params.From = E.TWILIO_FROM;
  const d = form(params);
  const r = await httpsReq({ hostname: 'api.twilio.com', path: `/2010-04-01/Accounts/${sid}/Messages.json`, method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(sid + ':' + E.TWILIO_TOKEN).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(d) } }, d);
  if (r.status >= 300) throw new Error('Twilio ' + r.status + ': ' + r.body.slice(0, 160));
}

async function sendSms(phone, code) {
  const text = SMS_TEXT.replace('{code}', code);
  if (SMS_PROVIDER === 'eskiz') return eskizSend(phone, text);
  if (SMS_PROVIDER === 'twilio') return twilioSend(phone, text);
}

/* ---------- real vaqt (SSE) ---------- */
const streams = new Map(); // userId -> Set(res)
function push(userId, event, data) {
  const set = streams.get(userId);
  if (!set) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const r of set) r.write(payload);
}
const pushChat = (chat, event, data) => chat.members.forEach(id => push(id, event, data));
// boshqalarga ko'rinadigan holat: yashirgan bo'lsa, onlayn ham, vaqt ham berilmaydi
function presence(u) {
  if (!u || u.hideSeen) return { online: false, lastSeen: null };
  return { online: streams.has(u.id), lastSeen: u.lastSeen || null };
}
function announce(userId) { // onlayn/oflayn holatini hamkasblarga bildirish
  const ids = new Set();
  for (const c of Object.values(db.chats)) if (c.members.includes(userId)) c.members.forEach(id => { if (id !== userId) ids.add(id); });
  ids.forEach(id => push(id, 'presence', { id: userId, ...presence(db.users[userId]) }));
}

function purgeChat(id) {
  delete db.chats[id];
  db.messages = db.messages.filter(x => {
    if (x.chatId !== id) return true;
    if (x.mediaId) fs.unlink(path.join(MEDIA_DIR, x.mediaId), () => {});
    return false;
  });
}

/* ---------- ko'rinishlar ---------- */
const isPremium = u => !!u.premium && (!u.premiumUntil || Date.now() < u.premiumUntil);
const tierOf = u => (isPremium(u) ? TIERS.premium : TIERS.free);
// Bepul: faqat asosiy emojilar. Premium: istalgan (animatsion) emoji
const BASIC_EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const setReaction = (u, r, e) => {
  const had = (r[e] || []).includes(u.id);
  if (!isPremium(u)) { // bepul: bitta reaksiya (yangisi eskisini almashtiradi)
    for (const k of Object.keys(r)) { r[k] = r[k].filter(id => id !== u.id); if (!r[k].length) delete r[k]; }
    if (!had) (r[e] = r[e] || []).push(u.id);
  } else { // premium: cheksiz turli emoji, har biri alohida belgilanadi/olinadi
    if (had) { r[e] = r[e].filter(id => id !== u.id); if (!r[e].length) delete r[e]; }
    else (r[e] = r[e] || []).push(u.id);
  }
};
const emojiOk = (u, e) => BASIC_EMOJI.includes(e) || isPremium(u);
const avatarUrl = u => (u.avatarExt ? `/api/avatar/${u.id}?v=${u.avatarV}` : null);
const meView = u => ({
  id: u.id, name: u.name, phone: u.phone, about: u.about || '', avatar: avatarUrl(u),
  premium: isPremium(u), premiumPlan: u.premiumPlan || null, premiumReq: u.premiumReq || null,
  premiumUntil: u.premiumUntil || 0, isAdmin: !!u.isAdmin, hideSeen: !!u.hideSeen,
});
function removeAvatarFiles(uid) { for (const ext of ['png', 'jpg', 'webp']) fs.unlink(path.join(AVATAR_DIR, uid + '.' + ext), () => {}); }
function notifyContacts(uid) {
  const ids = new Set();
  Object.values(db.chats).filter(c => c.members.includes(uid)).forEach(c => c.members.forEach(id => ids.add(id)));
  ids.forEach(id => push(id, 'chat', {}));
}

function replyView(id) {
  const r = db.messages.find(x => x.id === id);
  if (!r) return { id, name: '', text: "O'chirilgan xabar" };
  const u = db.users[r.userId];
  return { id, name: u ? u.name : '', text: r.kind === 'text' ? r.text.slice(0, 90) : r.kind === 'code' ? 'Kod · ' + r.lang : { voice: 'Ovozli xabar', video: 'Dumaloq video', photo: 'Rasm', file: r.name || 'Fayl' }[r.kind] || '' };
}
/* ---- Hikoyalar (24 soat) ---- */
const storyList = () => (db.stories = db.stories || []);
const myFolders = u => { db.folders = db.folders || {}; return (db.folders[u] = db.folders[u] || []); };
const folderChats = (u, ids) => (Array.isArray(ids) ? ids.filter(id => db.chats[id] && db.chats[id].members.includes(u.id)) : []);
/* ---------- Kod fayllari va o'qituvchi teglari ---------- */
const CODE_EXT = { html: 'html', htm: 'html', css: 'css', js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx', ts: 'ts', tsx: 'tsx', json: 'json', py: 'python', java: 'java', c: 'c', h: 'c', cpp: 'cpp', cs: 'csharp', php: 'php', go: 'go', rs: 'rust', rb: 'ruby', sql: 'sql', sh: 'bash', xml: 'xml', yml: 'yaml', yaml: 'yaml', md: 'md', txt: 'text' };
const TEACH_TAGS = ["o'qituvchi", 'admin'];
// faylni ochish: fayl egasi, chat egasi, adminlar va o'qituvchi/admin tagi berilganlar
const canOpenCode = (chat, uid, msg) => msg.userId === uid || chat.ownerId === uid || (chat.admins || []).includes(uid)
  || ((chat.tags || {})[uid] || []).some(t => TEACH_TAGS.includes(t));
// qulflangan fayl: faqat egasi, chat egasi, adminlar va o'qituvchi/admin tagi (yuboruvchi ham emas)
const canOpenLocked = (chat, uid) => chat.ownerId === uid || (chat.admins || []).includes(uid)
  || ((chat.tags || {})[uid] || []).some(t => TEACH_TAGS.includes(t));
/* ---------- Zip sayt: qulflangan papkani localhost kabi ishga tushirish ---------- */
const SITE_KEY = crypto.randomBytes(32);
const siteTicket = msgId => {
  const exp = Date.now() + 2 * 3600e3;
  return exp + '.' + crypto.createHmac('sha256', SITE_KEY).update(msgId + '.' + exp).digest('hex');
};
const checkTicket = (msgId, t) => {
  const [exp, sig] = String(t).split('.');
  if (!exp || !sig || +exp < Date.now()) return false;
  const want = crypto.createHmac('sha256', SITE_KEY).update(msgId + '.' + exp).digest('hex');
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
};
const zipCache = new Map();
function readZip(file) {
  const key = file + ':' + fs.statSync(file).mtimeMs;
  if (zipCache.has(key)) return zipCache.get(key);
  const buf = fs.readFileSync(file);
  const entries = new Map();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) { if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; } }
  if (eocd >= 0) {
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    for (let k = 0; k < count && p + 46 <= buf.length; k++) {
      if (buf.readUInt32LE(p) !== 0x02014b50) break;
      const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
      const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
      const loff = buf.readUInt32LE(p + 42);
      entries.set(buf.toString('utf8', p + 46, p + 46 + nlen), { method, csize, loff });
      p += 46 + nlen + xlen + clen;
    }
  }
  const z = { buf, entries };
  zipCache.set(key, z);
  if (zipCache.size > 8) zipCache.delete(zipCache.keys().next().value);
  return z;
}
function zipEntryData(z, name) {
  const e = z.entries.get(name);
  if (!e) return null;
  const start = e.loff + 30 + z.buf.readUInt16LE(e.loff + 26) + z.buf.readUInt16LE(e.loff + 28);
  const raw = z.buf.subarray(start, start + e.csize);
  if (e.method === 0) return Buffer.from(raw);
  if (e.method === 8) return zlib.inflateRawSync(raw);
  return null;
}
// zip ichida index.html qaysi papkada bo'lsa (masalan public/), shu sayt ildizi
function siteBase(z) {
  let best = null;
  for (const n of z.entries.keys()) {
    if (/(^|\/)index\.html$/i.test(n) && (best === null || n.length < best.length)) best = n;
  }
  return best ? best.slice(0, best.length - 'index.html'.length) : '';
}
const SITE_MIME = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', mp3: 'audio/mpeg', mp4: 'video/mp4', webm: 'video/webm', wav: 'audio/wav', ogg: 'audio/ogg' };
// xabarni o'qilgan deb belgilash (chatni ochganda yoki yangi xabar kelganda)
function markChatRead(chat, uid) {
  const now = Date.now(), changed = [];
  db.messages.forEach(x => {
    if (x.chatId !== chat.id || x.userId === uid || (x.hiddenFor || []).includes(uid)) return;
    x.readBy = x.readBy || {};
    if (!x.readBy[uid]) { x.readBy[uid] = now; changed.push(x); }
  });
  if (changed.length) save();
  return changed.slice(-100);
}
const blocksOf = u => (db.blocks || {})[u] || [];
const blockedBetween = (a, b) => blocksOf(a).includes(b) || blocksOf(b).includes(a);
function contactIds(uid) {
  const ids = new Set([uid]);
  Object.values(db.chats).forEach(c => { if (c.members.includes(uid)) c.members.forEach(x => { if (!blockedBetween(uid, x)) ids.add(x); }); });
  return ids;
}
function liveStories() {
  const cut = Date.now() - 864e5, before = storyList().length;
  storyList().filter(x => x.ts <= cut && x.media).forEach(x => fs.unlink(path.join(MEDIA_DIR, x.media.file), () => {}));
  db.stories = storyList().filter(x => x.ts > cut);
  if (db.stories.length !== before) save();
  return db.stories;
}
function sendFileRange(req, res, file, mime) {
  let st; try { st = fs.statSync(file); } catch (e) { res.writeHead(404); return res.end(); }
  let start = 0, end = st.size - 1, status = 200;
  const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (rg && (rg[1] || rg[2])) {
    if (rg[1] === '') start = Math.max(0, st.size - +rg[2]);
    else { start = +rg[1]; if (rg[2]) end = Math.min(+rg[2], st.size - 1); }
    if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    status = 206;
  }
  const hd = { 'Content-Type': mime, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" };
  if (status === 206) hd['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  res.writeHead(status, hd);
  fs.createReadStream(file, { start, end }).pipe(res);
}
/* ---------- Kodchat AI (xAI Grok API) ---------- */
const AI_KEY = (process.env.XAI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
// Kalit turiga qarab provayder avtomatik tanlanadi: xai-... -> xAI Grok, gsk_... -> Groq (groq.com)
const AI_IS_GROQ = AI_KEY.startsWith('gsk_');
const AI_MODEL = (process.env.GROK_MODEL || (AI_IS_GROQ ? 'llama-3.3-70b-versatile' : 'grok-4.6')).trim();
const AI_URL = (process.env.XAI_BASE_URL || (AI_IS_GROQ ? 'https://api.groq.com/openai/v1' : 'https://api.x.ai/v1')).trim().replace(/\/+$/, '');
if (AI_KEY) console.log('[AI] provayder:', AI_IS_GROQ ? 'Groq' : 'xAI', '| model:', AI_MODEL);
console.log(AI_KEY
  ? `[AI] Grok tayyor: kalit topildi (${AI_KEY.slice(0, 4)}…${AI_KEY.slice(-4)}), model: ${AI_MODEL}`
  : "[AI] Grok kaliti topilmadi: .env faylida XAI_API_KEY=xai-... qatori bo'sh yoki yo'q (fayl nomi aynan '.env' bo'lishi kerak)");
const aiHits = new Map();
let AI_KB = { sig: '', text: '' };
function aiKnowledge() {
  const docs = ['README.md', 'kodchat-ai.md'].map(f => path.join(__dirname, f));
  const srcs = [path.join(__dirname, 'server.js'), path.join(__dirname, 'public', 'app.js')];
  const sig = [...docs, ...srcs].map(f => { try { return f + ':' + fs.statSync(f).mtimeMs; } catch (e) { return f + ':-'; } }).join('|');
  if (sig === AI_KB.sig) return AI_KB.text;
  const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
  const server = read(srcs[0]), app = read(srcs[1]);
  const endpoints = [...new Set([...server.matchAll(/\/api\/[a-z][a-z\/-]*/g)].map(m => m[0]))].sort();
  const menu = [...new Set([...app.matchAll(/(?:dItem|opt)\('[^']*', '([^']+)'/g)].map(m => m[1]))];
  const notices = [...new Set([...app.matchAll(/toast\('([^']{4,120})'/g)].map(m => m[1]))].slice(0, 40);
  const text = [
    read(docs[0]) ? '--- README ---\n' + read(docs[0]) : '',
    read(docs[1]) ? '--- Egasi qo\'shgan ma\'lumotlar (kodchat-ai.md) ---\n' + read(docs[1]) : '',
    '--- Avtomatik aniqlangan API manzillari ---\n' + endpoints.join('\n'),
    '--- Avtomatik aniqlangan menyu bo\'limlari ---\n' + menu.join('\n'),
    '--- Avtomatik aniqlangan foydalanuvchi xabarlari ---\n' + notices.join('\n'),
  ].filter(Boolean).join('\n\n').slice(0, 12000);
  AI_KB = { sig, text };
  return text;
}
function aiSystem() {
  return "Sen «Kodchat AI» — Kodchat messenjeri ichidagi yordamchisan. Javobni foydalanuvchi qaysi tilda yozsa, o'sha tilda ber (odatda o'zbek lotin). Quyidagi ma'lumotlarga tayanib Kodchat haqida, uning funksiyalari va ishlatish haqida javob ber. Ma'lumot bo'lmasa, ochiq ayt, taxmin qilma. API kalit, parol yoki boshqa foydalanuvchilarning shaxsiy ma'lumotlarini hech qachon aytma. Qisqa va aniq yoz.\n\n=== KODCHAT MA'LUMOTLARI ===\n" + aiKnowledge();
}
const AI_FALLBACK = (process.env.GROK_FALLBACK_MODEL || '').trim();
const AI_RETRY_CODES = [429, 500, 502, 503, 504];
async function grokOnce(model, system, messages) {
  const r = await fetch(`${AI_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${AI_KEY}` },
    signal: AbortSignal.timeout(45000),
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      messages: [{ role: 'system', content: system }, ...messages.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))],
    }),
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}
// Model nomi noto'g'ri bo'lsa, provayderdan mavjud modellar ro'yxatini olib, mosini o'zi tanlaydi
let aiModelRuntime = null, aiDiscovered = false;
async function discoverModel() {
  aiDiscovered = true;
  try {
    const r = await fetch(`${AI_URL}/models`, { headers: { authorization: `Bearer ${AI_KEY}` }, signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    const ids = ((j.data || j.models || []).map(m => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean))
      .filter(id => !/image|imagine|vision|embed|tts|whisper|guard|moderation|audio|speech|video|ocr/i.test(id));
    console.log('[AI] mavjud modellar:', ids.slice(0, 25).join(', ') || '(bo\'sh)');
    if (!ids.length) return null;
    const pref = AI_IS_GROQ
      ? [/^llama-3\.3-70b-versatile$/, /^openai\/gpt-oss-120b$/, /^llama-3\.1-8b-instant$/, /^openai\/gpt-oss-20b$/, /llama/i]
      : [/^grok-4(\.\d+)?$/, /^grok-4.*fast.*non-reasoning/, /^grok-4.*fast/, /^grok-3$/, /^grok-3-mini$/, /^grok/i];
    for (const re of pref) { const m = ids.find(id => re.test(id)); if (m) return m; }
    return ids[0];
  } catch (e) { console.error('[AI] modellar ro\'yxatini olib bo\'lmadi:', e.message); return null; }
}
async function askGemini(system, messages) {   // nom o'zgarmadi (chaqiruvchi kod uchun), endi Grok/Groq ishlatadi
  let lastErr = "Kodchat AI hozir band. Iltimos, bir ozdan keyin qayta urinib ko'ring.";
  let models = [aiModelRuntime || AI_MODEL, AI_FALLBACK].filter((m, i, a) => m && a.indexOf(m) === i);
  for (let mi = 0; mi < models.length; mi++) {
    const model = models[mi];
    for (let attempt = 0; attempt < 3; attempt++) {
      let res;
      try {
        res = await grokOnce(model, system, messages);
      } catch (e) {
        const timeout = e.name === 'TimeoutError' || e.name === 'AbortError';
        console.error('[AI ULANISH XATO]', model, e.name, timeout ? 'TIMEOUT (45s)' : (e.cause ? (e.cause.code || e.cause.message) : e.message));
        lastErr = timeout ? "Kodchat AI javobi juda sekin keldi. Iltimos, qayta urinib ko'ring."
          : "AI serveriga ulanib bo'lmadi. Internet yoki VPN ni tekshiring.";
        break;
      }
      if (res.ok) {
        const msg = res.j.choices && res.j.choices[0] && res.j.choices[0].message;
        const text = msg && typeof msg.content === 'string' ? msg.content.trim() : '';
        return text || 'Javob topilmadi';
      }
      const raw = (res.j.error && (res.j.error.message || res.j.error)) || res.j.message || '';
      const errMsg = typeof raw === 'string' ? raw : JSON.stringify(raw);
      console.error('[AI]', model, res.status, errMsg);
      const why = errMsg ? ` (${errMsg.replace(/\s+/g, ' ').slice(0, 140)})` : '';
      if (/api[ _-]?key|unauthori[sz]ed|invalid.*(token|key)|authenticat/i.test(errMsg) && res.status !== 404) {
        lastErr = "AI kaliti qabul qilinmadi. .env dagi XAI_API_KEY to'g'ri emas yoki boshqa xizmatniki" + why;
        break;
      }
      if (res.status === 400 || res.status === 404) {
        if (!aiDiscovered) {
          const found = await discoverModel();
          if (found && found !== model) { aiModelRuntime = found; console.log('[AI] model almashtirildi:', found); models.splice(mi + 1, 0, found); }
        }
        lastErr = "AI modeli yoki so'rov noto'g'ri" + why;
        break;
      }
      if (res.status === 401 || res.status === 403) {
        lastErr = (res.status === 403 ? "AI hisobida ruxsat yoki kredit yo'q" : "AI kaliti noto'g'ri (.env dagi XAI_API_KEY ni tekshiring)") + why;
        break;
      }
      lastErr = "Kodchat AI hozir juda band. Iltimos, bir ozdan keyin qayta urinib ko'ring.";
      if (!AI_RETRY_CODES.includes(res.status)) { lastErr = "AI xatosi" + why; break; }
      await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  throw new Error(lastErr);
}
const storyById = id => liveStories().find(x => x.id === id);
const storyView = (x, uid) => ({ id: x.id, text: x.text, bg: x.bg, ts: x.ts, seen: x.views.includes(uid), mine: x.userId === uid, views: x.views.length, liked: (x.likes || []).includes(uid), likes: (x.likes || []).length, media: x.media ? { kind: x.media.kind, url: '/smedia/' + x.id } : null });
function msgView(m) {
  const u = db.users[m.userId];
  return {
    id: m.id, chatId: m.chatId, userId: m.userId,
    userName: u ? u.name : "Noma'lum",
    kind: m.kind, text: m.text || '', lang: m.lang || '', code: m.code || '', ts: m.ts,
    live: m.kind === 'code' && LIVE_LANGS.has(m.lang),
    edited: !!m.edited, reactions: m.reactions || {}, fwd: m.fwd || null, story: m.story || null,
    locked: m.kind === 'codefile',
    lockedFile: !!m.locked,
    readers: Object.entries(m.readBy || {}).slice(0, 300).map(([id, ts]) => ({ id, name: (db.users[id] || {}).name || '', ts })),
    reply: m.replyTo ? replyView(m.replyTo) : null,
    media: m.mediaId ? { url: '/media/' + m.id, mime: m.mime, dur: m.dur || 0, name: m.name || '', size: m.size || 0, wave: m.wave || '' } : null,
  };
}

// --- Premium faollashtirish: faqat to'lov provayderi tasdiqlagandan keyin chaqiriladi ---
function activatePremium(o) {
  const u = db.users[o.userId], plan = PLANS[o.plan];
  if (!u || !plan) return;
  u.premium = true; u.premiumPlan = o.plan; u.premiumReq = null;
  u.premiumUntil = Math.max(Date.now(), u.premiumUntil || 0) + plan.days * 864e5;
  save(); push(u.id, 'me', { me: meView(u) });
}
function revokePremium(u) { u.premium = false; u.premiumUntil = 0; u.premiumPlan = null; save(); push(u.id, 'me', { me: meView(u) }); }
const publicBase = req => {
  if (E.PUBLIC_URL) return E.PUBLIC_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http');
  return `${proto}://${req.headers.host}`;
};
// Provayderning o'z to'lov sahifasi URL'i. Karta ma'lumoti shu sahifada kiritiladi, bizga kelmaydi.
function checkoutUrl(o, ret) {
  if (o.provider === 'payme') {
    const s = `m=${PAY.paymeId};ac.order=${o.id};a=${o.amount * 100};c=${ret}`;   // Payme: summa tiyinda
    return 'https://checkout.paycom.uz/' + Buffer.from(s).toString('base64');
  }
  return `https://my.click.uz/services/pay?service_id=${PAY.clickServiceId}&merchant_id=${PAY.clickMerchantId}` +
    `&amount=${o.amount}&transaction_param=${o.id}&return_url=${encodeURIComponent(ret)}`;
}

// --- Payme Merchant API (JSON-RPC) ---
function paymeRpc(b, rpc) {
  const id = b.id ?? null, P = b.params || {};
  const err = (code, msg) => ({ code, message: { ru: msg, uz: msg, en: msg }, data: null });
  const orderOf = acc => db.orders.find(o => o.id === (acc && acc.order) && o.provider === 'payme');
  const txOf = tid => db.orders.find(o => o.paymeId === tid);
  switch (b.method) {
    case 'CheckPerformTransaction': {
      const o = orderOf(P.account);
      if (!o) return rpc(id, err(-31050, 'Order not found'));
      if (o.status !== 'pending') return rpc(id, err(-31008, 'Order not payable'));
      if (+P.amount !== o.amount * 100) return rpc(id, err(-31001, 'Incorrect amount'));
      return rpc(id, null, { allow: true });
    }
    case 'CreateTransaction': {
      const o = orderOf(P.account);
      if (!o) return rpc(id, err(-31050, 'Order not found'));
      if (o.paymeId && o.paymeId !== P.id) return rpc(id, err(-31099, 'Other transaction in progress'));
      if (+P.amount !== o.amount * 100) return rpc(id, err(-31001, 'Incorrect amount'));
      if (!o.paymeId) {
        if (o.status !== 'pending') return rpc(id, err(-31008, 'Order not payable'));
        o.paymeId = P.id; o.paymeTime = P.time; o.paymeState = 1; save();
      }
      return rpc(id, null, { create_time: o.paymeTime, transaction: o.paymeId, state: o.paymeState });
    }
    case 'PerformTransaction': {
      const o = txOf(P.id);
      if (!o) return rpc(id, err(-31003, 'Transaction not found'));
      if (o.paymeState === 1) { o.paymeState = 2; o.status = 'paid'; o.paidAt = Date.now(); save(); activatePremium(o); }
      else if (o.paymeState !== 2) return rpc(id, err(-31008, 'Transaction not performable'));
      return rpc(id, null, { transaction: o.paymeId, perform_time: o.paidAt, state: 2 });
    }
    case 'CancelTransaction': {
      const o = txOf(P.id);
      if (!o) return rpc(id, err(-31003, 'Transaction not found'));
      if (o.paymeState === 1) { o.paymeState = -1; o.status = 'cancelled'; }
      else if (o.paymeState === 2) { o.paymeState = -2; o.status = 'cancelled'; const u = db.users[o.userId]; if (u) revokePremium(u); }
      o.cancelTime = Date.now(); save();
      return rpc(id, null, { cancel_time: o.cancelTime, transaction: o.paymeId, state: o.paymeState });
    }
    case 'CheckTransaction': {
      const o = txOf(P.id);
      if (!o) return rpc(id, err(-31003, 'Transaction not found'));
      return rpc(id, null, { create_time: o.paymeTime, perform_time: o.paidAt || 0, cancel_time: o.cancelTime || 0, transaction: o.paymeId, state: o.paymeState, reason: null });
    }
    default: return rpc(id, err(-32601, 'Method not found'));
  }
}

// --- Click: prepare / complete (MD5 imzo) ---
function clickHandle(action, f, res) {
  const out = o => sendJson(res, 200, o);
  const base = { click_trans_id: f.click_trans_id, merchant_trans_id: f.merchant_trans_id };
  const signStr = action === 'prepare'
    ? `${f.click_trans_id}${f.service_id}${PAY.clickSecret}${f.merchant_trans_id}${f.amount}${f.action}${f.sign_time}`
    : `${f.click_trans_id}${f.service_id}${PAY.clickSecret}${f.merchant_trans_id}${f.merchant_prepare_id}${f.amount}${f.action}${f.sign_time}`;
  if (!PAY.clickSecret || crypto.createHash('md5').update(signStr).digest('hex') !== f.sign_string) return out({ ...base, error: -1, error_note: 'SIGN CHECK FAILED' });
  const o = db.orders.find(x => x.id === f.merchant_trans_id && x.provider === 'click');
  if (!o) return out({ ...base, error: -5, error_note: 'User not found' });
  if (+f.amount !== o.amount) return out({ ...base, error: -2, error_note: 'Incorrect parameter amount' });
  if (action === 'prepare') {
    if (o.status === 'paid') return out({ ...base, error: -4, error_note: 'Already paid' });
    if (o.status !== 'pending') return out({ ...base, error: -9, error_note: 'Transaction cancelled' });
    o.clickTransId = f.click_trans_id; save();
    return out({ ...base, merchant_prepare_id: o.id, error: 0, error_note: 'Success' });
  }
  if (+f.error < 0) { if (o.status === 'pending') { o.status = 'cancelled'; save(); } return out({ ...base, error: -9, error_note: 'Transaction cancelled' }); }
  if (String(o.clickTransId) !== String(f.click_trans_id)) return out({ ...base, error: -6, error_note: 'Transaction not found' });
  if (o.status === 'paid') return out({ ...base, merchant_confirm_id: o.id, error: -4, error_note: 'Already paid' });
  if (o.status !== 'pending') return out({ ...base, error: -9, error_note: 'Transaction cancelled' });
  o.status = 'paid'; o.paidAt = Date.now(); save(); activatePremium(o);
  return out({ ...base, merchant_confirm_id: o.id, error: 0, error_note: 'Success' });
}

// Kanalga yozish: egasi yoki tayinlangan admin
const canPost = (c, uid) => c.type !== 'channel' || c.ownerId === uid || (c.admins || []).includes(uid);

function chatView(c, uid) {
  let title = c.title, peer = null, about = c.about || '';
  if (c.type === 'private') {
    const other = db.users[c.members.find(m => m !== uid)];
    title = other ? other.name : "Noma'lum";
    about = other ? (other.about || '') : '';
    peer = other ? { id: other.id, ...presence(other), avatar: avatarUrl(other), premium: isPremium(other) } : null;
  }
  return {
    id: c.id, type: c.type, title: c.type === 'saved' ? 'Saqlangan xabarlar' : title, about, ownerId: c.ownerId,
    members: c.members.length, isPublic: !!c.isPublic, peer, canPost: canPost(c, uid), admins: c.admins || [], myTags: (c.tags || {})[uid] || [],
    last: c.last || null, lastTs: c.last ? c.last.ts : c.createdAt,
    blockedByMe: c.type === 'private' && !!peer && blocksOf(uid).includes(peer.id),
    blockedMe: c.type === 'private' && !!peer && blocksOf(peer.id).includes(uid),
  };
}

/* ---------- live sahifa ---------- */
function wrapJs(code) {
  const safe = code.replace(/<\/script/gi, '<\\/script');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;background:#0f1722;color:#d6e2f0;font:14px/1.5 ui-monospace,Menlo,Consolas,monospace}
#o{padding:14px;white-space:pre-wrap;word-break:break-word}.e{color:#ff8a7a}.w{color:#ffd37a}</style></head>
<body><div id="o"></div><script>
(function(){var o=document.getElementById('o');function p(c,a){var d=document.createElement('div');if(c)d.className=c;
d.textContent=[].map.call(a,function(x){try{return typeof x==='object'?JSON.stringify(x):String(x)}catch(e){return String(x)}}).join(' ');o.appendChild(d)}
console.log=function(){p('',arguments)};console.info=console.log;console.warn=function(){p('w',arguments)};console.error=function(){p('e',arguments)};
window.addEventListener('error',function(e){p('e',[e.message])});})();
</script><script>${safe}</script></body></html>`;
}

/* ---------- statik fayllar ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.binarypb': 'application/octet-stream', '.data': 'application/octet-stream' };
function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Topilmadi'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': rel.startsWith('/vendor/') ? 'public, max-age=2592000' : 'no-cache' });
    res.end(buf);
  });
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const ch = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { reject(new Error('Fayl juda katta')); req.destroy(); return; } ch.push(c); });
    req.on('end', () => resolve(Buffer.concat(ch)));
    req.on('error', reject);
  });
}
function userFrom(req, url) {
  const t = (req.headers.authorization || '').replace(/^Bearer /, '') || url.searchParams.get('token') || '';
  return db.users[db.sessions[t]];
}

/* ---------- qo'ng'iroqlar (signalizatsiya) ---------- */
const activeCalls = new Map(); // callId -> qo'ng'iroq (xotirada)
const busy = new Map();        // userId -> callId
function logCall(c, status, dur = 0) {
  db.calls.push({ id: c.id, from: c.from, to: c.to, video: c.video, status, ts: c.ts, dur });
  if (db.calls.length > 1000) db.calls = db.calls.slice(-500);
  save();
}
function finishCall(call, status, byId) {
  if (!activeCalls.has(call.id)) return;
  clearTimeout(call.timer);
  activeCalls.delete(call.id);
  if (busy.get(call.from) === call.id) busy.delete(call.from);
  if (busy.get(call.to) === call.id) busy.delete(call.to);
  const dur = call.answeredAt ? Math.round((Date.now() - call.answeredAt) / 1000) : 0;
  const st = call.answeredAt ? 'ended' : status;
  logCall(call, st, dur);
  [call.from, call.to].forEach(id => push(id, 'call', id === byId ? { type: 'taken', id: call.id } : { type: 'ended', id: call.id, reason: st }));
}

/* ---------- OTP ---------- */
/* ---------- Kirish: kod akkaunt ichiga yoki SMS orqali, parol bilan kirish ---------- */
const SYS_ID = '0000000000000001'; // "Kodchat" rasmiy hisobi
const sysUser = () => {
  if (!db.users[SYS_ID]) {
    db.users[SYS_ID] = { id: SYS_ID, phone: '', name: 'Kodchat', about: 'Rasmiy xabarlar', createdAt: Date.now(), isAdmin: false, system: true };
    save();
  }
  return db.users[SYS_ID];
};
function sendInApp(userId, text) {
  const sys = sysUser();
  let c = Object.values(db.chats).find(q => q.type === 'private' && q.members.includes(sys.id) && q.members.includes(userId));
  if (!c) { c = { id: rid(), type: 'private', title: '', ownerId: sys.id, members: [sys.id, userId], createdAt: Date.now(), last: null }; db.chats[c.id] = c; }
  const doc = { id: rid(), chatId: c.id, userId: sys.id, kind: 'text', text, ts: Date.now() };
  db.messages.push(doc);
  c.last = { kind: 'text', text: text.slice(0, 80), ts: doc.ts, by: sys.name };
  save();
  pushChat(c, 'message', { msg: msgView(doc) });
  push(userId, 'chat', {});
}
const hashPw = pw => { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex'); };
const checkPw = (pw, stored) => {
  const [salt, hx] = String(stored || '').split(':');
  if (!salt || !hx) return false;
  const want = Buffer.from(hx, 'hex'), got = crypto.scryptSync(String(pw), salt, 64);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
};
// .env dagi PASSWORD_PHONE raqamiga ACCOUNT_PASSWORD parolini bir marta o'rnatadi
const pwPhone = () => normPhone(E.PASSWORD_PHONE || '');
function applyPw(u) {
  if (u && E.ACCOUNT_PASSWORD && !u.pw && u.phone === pwPhone()) { u.pw = hashPw(E.ACCOUNT_PASSWORD); save(); }
  return u;
}
const GMAIL_RE = /^[a-z0-9._%+-]+@gmail\.com$/i;
const normEmail = e => String(e || '').trim().toLowerCase();
let mailer = null;
async function sendMail(to, subject, text) {
  if (!E.GMAIL_USER || !E.GMAIL_APP_PASSWORD) return false; // sozlanmagan: sinov rejimi
  if (!mailer) {
    const nodemailer = require('nodemailer');
    mailer = nodemailer.createTransport({ service: 'gmail', auth: { user: E.GMAIL_USER, pass: E.GMAIL_APP_PASSWORD } });
  }
  await mailer.sendMail({ from: `Kodchat <${E.GMAIL_USER}>`, to, subject, text });
  return true;
}
const otps = new Map(); // phone -> {code, email, exp, tries, sent}

/* ---------- asosiy router ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method;

  try {
    /* Live sahifa: kod xabarini alohida, izolyatsiyalangan sahifa sifatida ochadi */
    let m = p.match(/^\/live\/([a-f0-9]{16})$/);
    if (m && method === 'GET') {
      const msg = db.messages.find(x => x.id === m[1] && x.kind === 'code');
      if (!msg || !LIVE_LANGS.has(msg.lang)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Topilmadi'); }
      const page = (msg.lang === 'js' || msg.lang === 'javascript') ? wrapJs(msg.code) : msg.code;
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        // sandbox: foydalanuvchi kodi sayt sessiyasiga (localStorage) kira olmaydi
        'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock',
        'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      });
      return res.end(page);
    }

    /* Ovozli / video xabar fayllari (a'zolarga, Range bilan) */
    m = p.match(/^\/smedia\/([a-f0-9]{16})$/);
    if (m && method === 'GET') {
      const u = userFrom(req, url);
      const x = u && liveStories().find(y => y.id === m[1] && y.media);
      if (!x || !contactIds(u.id).has(x.userId)) { res.writeHead(404); return res.end(); }
      return sendFileRange(req, res, path.join(MEDIA_DIR, x.media.file), x.media.mime);
    }
    const zs = p.match(/^\/zsite\/([a-f0-9]{16})\/([0-9]+\.[0-9a-f]+)(\/.*)?$/);
    if (zs && method === 'GET') {
      const deny = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(text); };
      const msg = db.messages.find(x => x.id === zs[1] && x.kind === 'file' && x.locked);
      if (!msg || !checkTicket(msg.id, zs[2])) return deny(403, 'Ruxsat yo\'q yoki muddat tugagan');
      let rel;
      try { rel = decodeURIComponent(zs[3] || '/').replace(/^\/+/, ''); } catch (e) { return deny(400, 'Noto\'g\'ri manzil'); }
      if (rel === '' || rel.endsWith('/')) rel += 'index.html';
      if (rel.split('/').includes('..')) return deny(400, 'Noto\'g\'ri manzil');
      let z;
      try { z = readZip(path.join(MEDIA_DIR, msg.mediaId)); } catch (e) { return deny(404, 'Fayl topilmadi'); }
      let data = null;
      try { data = zipEntryData(z, siteBase(z) + rel) || zipEntryData(z, rel); } catch (e) { data = null; }
      if (!data) return deny(404, 'Topilmadi');
      const ext = (rel.split('.').pop() || '').toLowerCase();
      res.writeHead(200, {
        'Content-Type': SITE_MIME[ext] || 'application/octet-stream',
        'Content-Length': data.length,
        'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-modals allow-popups',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      });
      return res.end(data);
    }

    m = p.match(/^\/media\/([a-f0-9]{16})$/);
    if (m && method === 'GET') {
      const u = userFrom(req, url);
      const msg = u && db.messages.find(x => x.id === m[1] && x.mediaId);
      const chat = msg && db.chats[msg.chatId];
      if (!chat || !chat.members.includes(u.id)) { res.writeHead(404); return res.end(); }
      if (msg.locked && !canOpenLocked(chat, u.id)) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Qulflangan fayl'); }
      const file = path.join(MEDIA_DIR, msg.mediaId);
      let st; try { st = fs.statSync(file); } catch (e) { res.writeHead(404); return res.end(); }
      const hd = { 'Content-Type': msg.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" };
      if (msg.kind === 'file') hd['Content-Disposition'] = "attachment; filename*=UTF-8''" + encodeURIComponent(msg.name || 'fayl');
      let start = 0, end = st.size - 1, status = 200;
      const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (rg && (rg[1] || rg[2])) {
        if (rg[1] === '') { start = Math.max(0, st.size - +rg[2]); }
        else { start = +rg[1]; if (rg[2] !== '') end = Math.min(+rg[2], end); }
        if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
        status = 206; hd['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
      }
      hd['Content-Length'] = end - start + 1;
      res.writeHead(status, hd);
      return fs.createReadStream(file, { start, end }).pipe(res);
    }

    if (!p.startsWith('/api/')) return serveStatic(req, res, p);

    /* ----- ochiq API: kirish ----- */
    if (p === '/api/auth/request' && method === 'POST') {
      const b = await readBody(req);
      const phone = normPhone(b.phone);
      if (!phone) return fail(res, 400, "Telefon raqam noto'g'ri");
      const u = applyPw(findByPhone(phone));
      // shaxsiy raqam: Gmail kerak emas, faqat o'zi qo'ygan 5 xonali kod
      if (phone === pwPhone() || (u && u.pw)) return sendJson(res, 200, { ok: true, phone, needPassword: true, exists: !!u });
      const email = normEmail(b.email);
      if (!email) return sendJson(res, 200, { ok: true, phone, needEmail: true, exists: !!u });
      if (!GMAIL_RE.test(email)) return fail(res, 400, "Faqat Gmail manzil (…@gmail.com) qabul qilinadi");
      if (u && u.email && u.email !== email) return fail(res, 400, "Bu raqam boshqa Gmail manzil bilan bog'langan");
      const old = otps.get(phone);
      if (old && Date.now() - old.sent < 30000) return fail(res, 429, "30 soniyadan keyin qayta urinib ko'ring");
      const code = String(crypto.randomInt(10000, 100000));
      let devSent = false;
      try {
        const sent = await sendMail(email, 'Kodchat kirish kodi', `Kodchat kirish kodi: ${code}\nBu kodni hech kimga bermang.`);
        if (!sent) { devSent = true; console.log(`[SINOV KODI] ${phone} ${email} -> ${code}  (Gmail sozlanmagan, faqat shu terminalda)`); }
      } catch (e) {
        console.error('[GMAIL XATO]', e.code || '', e.message);
        let why = "Gmail'ga yuborib bo'lmadi.";
        if (e.code === 'MODULE_NOT_FOUND') why = "Serverda nodemailer o'rnatilmagan. Server papkasida 'npm install' buyrug'ini bajaring.";
        else if (/Invalid login|535|Username and Password|EAUTH/i.test(e.message || '') || e.code === 'EAUTH') why = "Gmail login yoki App Password noto'g'ri. .env dagi GMAIL_USER va GMAIL_APP_PASSWORD ni tekshiring.";
        return fail(res, 502, why);
      }
      otps.set(phone, { code, email, exp: Date.now() + 5 * 60000, tries: 0, sent: Date.now() });
      return sendJson(res, 200, { ok: true, phone, devSent });
    }

    if (p === '/api/auth/verify' && method === 'POST') {
      const b = await readBody(req);
      const phone = normPhone(b.phone);
      if (!phone) return fail(res, 400, "Telefon raqam noto'g'ri");
      let u = applyPw(findByPhone(phone));
      let email = null;
      if (phone === pwPhone()) {
        if (!E.ACCOUNT_PASSWORD) return fail(res, 503, "Bu raqam uchun parol .env da (ACCOUNT_PASSWORD) yozilmagan");
        const pa = Buffer.from(String(b.code || '')), pb = Buffer.from(String(E.ACCOUNT_PASSWORD));
        if (pa.length !== pb.length || !crypto.timingSafeEqual(pa, pb)) return fail(res, 400, "Parol noto'g'ri");
      } else if (u && u.pw) {
        if (!checkPw(String(b.code || ''), u.pw)) return fail(res, 400, "Parol noto'g'ri");
      } else {
        const o = otps.get(phone);
        if (!o || o.exp < Date.now()) return fail(res, 400, "Kod muddati tugagan, qaytadan so'rang");
        if (++o.tries > 6) { otps.delete(phone); return fail(res, 429, "Juda ko'p urinish, qaytadan kod so'rang"); }
        if (String(b.code || '').trim() !== o.code) return fail(res, 400, "Kod noto'g'ri");
        email = o.email;
        otps.delete(phone);
      }
      let isNew = false;
      if (!u) {
        // yangi akkaunt: ism va login parol kerak
        const name = String(b.name || '').trim().slice(0, 40);
        const npw = String(b.newpw || '');
        if (!name || npw.length < 6) return sendJson(res, 200, { needName: true });
        u = { id: rid(), phone, name, email, pw: hashPw(npw), about: '', createdAt: Date.now(), isAdmin: phone === ADMIN_PHONE };
        db.users[u.id] = u; isNew = true;
      } else if (!u.email && email) {
        u.email = email;
      }
      const token = crypto.randomBytes(24).toString('hex');
      db.sessions[token] = u.id;
      save();
      return sendJson(res, 200, { token, me: meView(u), isNew });
    }

    /* ----- to'lov provayderlari (webhook). Karta ma'lumoti bu yerga kelmaydi ----- */
    if (p === '/api/pay/payme' && method === 'POST') {
      const rpc = (id, error, result) => sendJson(res, 200, error ? { error, id } : { result, id });
      let b; try { b = await readBody(req); } catch (e) { return rpc(null, { code: -32700, message: 'Parse error' }); }
      const want = 'Basic ' + Buffer.from('Paycom:' + PAY.paymeKey).toString('base64');
      if (!PAY.paymeKey || req.headers.authorization !== want) return rpc(b.id ?? null, { code: -32504, message: 'Insufficient privilege' });
      return paymeRpc(b, rpc);
    }
    if ((p === '/api/pay/click/prepare' || p === '/api/pay/click/complete') && method === 'POST') {
      const f = Object.fromEntries(new URLSearchParams((await readRaw(req, 20000)).toString()));
      return clickHandle(p.endsWith('/prepare') ? 'prepare' : 'complete', f, res);
    }

    /* ----- autentifikatsiya ----- */
    const auth = (req.headers.authorization || '').replace(/^Bearer /, '') || url.searchParams.get('token') || '';
    const me = db.users[db.sessions[auth]];
    if (!me) return fail(res, 401, 'Kirish kerak');

    const mm = p.match(/^\/api\/messages\/([a-f0-9]{16})\/(edit|delete|react)$/);
    if (mm && method === 'POST') {
      const msg = db.messages.find(x => x.id === mm[1]);
      const chat = msg && db.chats[msg.chatId];
      if (!chat || !chat.members.includes(me.id)) return fail(res, 404, 'Topilmadi');
      const b = await readBody(req);
      if (mm[2] === 'react') {
        const e = String(b.emoji || '').slice(0, 8);
        if (!e) return fail(res, 400, 'Emoji kerak');
        if (!emojiOk(me, e)) return fail(res, 403, "Animatsion emojilar Premium uchun");
        const r = msg.reactions || (msg.reactions = {});
        setReaction(me, r, e);
      } else if (mm[2] === 'delete' && b.forAll === false) {
        // faqat o'zim uchun o'chirish (xabar boshqalarda qoladi)
        msg.hiddenFor = msg.hiddenFor || [];
        if (!msg.hiddenFor.includes(me.id)) msg.hiddenFor.push(me.id);
        save();
        return sendJson(res, 200, { ok: true });
      } else if (msg.userId !== me.id && !(mm[2] === 'delete' && chat.ownerId === me.id)) {
        return fail(res, 403, "Faqat o'z xabaringiz");
      } else if (mm[2] === 'edit') {
        const t = String(b.text || '').trim();
        if (msg.kind !== 'text' || !t || t.length > 4000) return fail(res, 400, "Tahrirlab bo'lmaydi");
        msg.text = t; msg.edited = true;
      } else {
        if (msg.mediaId) fs.unlink(path.join(MEDIA_DIR, msg.mediaId), () => {});
        db.messages = db.messages.filter(x => x !== msg);
        const last = db.messages.filter(x => x.chatId === chat.id).pop();
        chat.last = last ? { kind: last.kind, text: last.kind === 'text' ? last.text.slice(0, 80) : last.lang || last.kind, ts: last.ts, by: (db.users[last.userId] || {}).name } : null;
        save(); pushChat(chat, 'msgdel', { id: msg.id, chatId: chat.id });
        return sendJson(res, 200, { ok: true });
      }
      save(); const v = msgView(msg);
      pushChat(chat, 'msgupdate', { msg: v });
      return sendJson(res, 200, { message: v });
    }

    const bm = p.match(/^\/api\/users\/([a-f0-9]{16})\/block$/);
    if (bm && method === 'POST') {
      if (bm[1] === me.id) return fail(res, 400, "O'zingizni bloklay olmaysiz");
      if (!db.users[bm[1]]) return fail(res, 404, 'Foydalanuvchi topilmadi');
      const b = await readBody(req);
      db.blocks = db.blocks || {};
      const list = db.blocks[me.id] = db.blocks[me.id] || [];
      const i = list.indexOf(bm[1]);
      if (b.on && i < 0) list.push(bm[1]);
      if (!b.on && i >= 0) list.splice(i, 1);
      save();
      return sendJson(res, 200, { blocked: list.includes(bm[1]) });
    }

    // kod faylini yuklash (faqat kod fayllari)
    const cfm = p.match(/^\/api\/chats\/([a-f0-9]{16})\/codefile$/);
    if (cfm && method === 'POST') {
      const chat = db.chats[cfm[1]];
      if (!chat || !chat.members.includes(me.id)) return fail(res, 404, 'Topilmadi');
      if (!canPost(chat, me.id)) return fail(res, 403, "Bu chatga yozish huquqingiz yo'q");
      const name = String(url.searchParams.get('name') || 'kod.txt').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 80);
      const ext = (name.split('.').pop() || '').toLowerCase();
      const lang = CODE_EXT[ext];
      if (!lang) return fail(res, 415, "Faqat kod fayllari yuklash mumkin (html, css, js, py, json va boshqalar)");
      const max = Math.min(tierOf(me).bytes, 2e6);
      if (+req.headers['content-length'] > max) return fail(res, 413, 'Kod fayli juda katta (2 MB gacha)');
      const buf = await readRaw(req, max);
      if (!buf.length) return fail(res, 400, "Fayl bo'sh");
      if (buf.includes(0)) return fail(res, 415, "Ikkilik fayl qabul qilinmaydi, faqat matnli kod");
      const file = rid() + '.' + ext;
      fs.writeFileSync(path.join(MEDIA_DIR, file), buf);
      const doc = { id: rid(), chatId: chat.id, userId: me.id, kind: 'codefile', cfName: name, cfLang: lang, cfSize: buf.length, mediaId: file, ts: Date.now() };
      db.messages.push(doc);
      chat.last = { kind: 'codefile', text: 'Kod fayli', ts: doc.ts, by: me.name };
      save();
      pushChat(chat, 'message', { msg: msgView(doc) });
      return sendJson(res, 200, { message: msgView(doc) });
    }

    // kod faylini o'qish (ruxsat bo'lsa)
    const sitem = p.match(/^\/api\/codesite\/([a-f0-9]{16})$/);
    if (sitem && method === 'GET') {
      const msg = db.messages.find(x => x.id === sitem[1] && x.kind === 'file' && x.locked);
      const chat = msg && db.chats[msg.chatId];
      if (!chat || !chat.members.includes(me.id) || !canOpenLocked(chat, me.id)) return fail(res, 403, "Ruxsat yo'q");
      if (!/\.zip$/i.test(msg.name || '')) return fail(res, 400, 'Bu zip emas');
      return sendJson(res, 200, { url: `/zsite/${msg.id}/${siteTicket(msg.id)}/` });
    }
    const cfr = p.match(/^\/api\/codefile\/([a-f0-9]{16})$/);
    if (cfr && method === 'GET') {
      const msg = db.messages.find(x => x.id === cfr[1] && x.kind === 'codefile');
      const chat = msg && db.chats[msg.chatId];
      if (!chat || !chat.members.includes(me.id)) return fail(res, 404, 'Topilmadi');
      if (!canOpenCode(chat, me.id, msg)) return fail(res, 403, "Bu faylni faqat egasi, admin yoki o'qituvchi ochishi mumkin");
      let text;
      try { text = fs.readFileSync(path.join(MEDIA_DIR, msg.mediaId), 'utf8'); }
      catch (e) { return fail(res, 404, 'Fayl topilmadi'); }
      return sendJson(res, 200, { name: msg.cfName, lang: msg.cfLang, text });
    }

    // teglar: faqat chat egasi belgilaydi (o'qituvchi, admin va boshqalar)
    const tgm = p.match(/^\/api\/chats\/([a-f0-9]{16})\/tags$/);
    if (tgm && method === 'POST') {
      const chat = db.chats[tgm[1]];
      if (!chat || !chat.members.includes(me.id)) return fail(res, 404, 'Topilmadi');
      if (chat.ownerId !== me.id) return fail(res, 403, "Teglarni faqat egasi belgilaydi");
      const b = await readBody(req);
      if (!chat.members.includes(b.userId)) return fail(res, 404, "A'zo topilmadi");
      const tags = [...new Set((Array.isArray(b.tags) ? b.tags : []).map(t => String(t).trim().slice(0, 30)).filter(Boolean))].slice(0, 5);
      chat.tags = chat.tags || {};
      if (tags.length) chat.tags[b.userId] = tags; else delete chat.tags[b.userId];
      save();
      return sendJson(res, 200, { tags });
    }

    const rdm = p.match(/^\/api\/chats\/([a-f0-9]{16})\/read$/);
    if (rdm && method === 'POST') {
      const chat = db.chats[rdm[1]];
      if (!chat || !chat.members.includes(me.id)) return fail(res, 404, 'Topilmadi');
      markChatRead(chat, me.id).forEach(x => pushChat(chat, 'msgupdate', { msg: msgView(x) }));
      return sendJson(res, 200, { ok: true });
    }

    const hm2 = p.match(/^\/api\/chats\/([a-f0-9]{16})\/hide$/);
    if (hm2 && method === 'POST') {
      const c = db.chats[hm2[1]];
      if (!c || !c.members.includes(me.id)) return fail(res, 404, 'Topilmadi');
      c.hiddenAt = c.hiddenAt || {};
      c.hiddenAt[me.id] = Date.now();
      save();
      return sendJson(res, 200, { ok: true });
    }

    const um = p.match(/^\/api\/users\/([a-f0-9]{16})\/stories$/);
    if (um && method === 'GET') {
      if (um[1] !== me.id && !contactIds(me.id).has(um[1])) return sendJson(res, 200, { stories: [] });
      return sendJson(res, 200, { stories: liveStories().filter(x => x.userId === um[1]).map(x => storyView(x, me.id)) });
    }
    if (p === '/api/folders' && method === 'GET') {
      return sendJson(res, 200, { folders: myFolders(me.id) });
    }
    if (p === '/api/folders' && method === 'POST') {
      const b = await readBody(req);
      const list = myFolders(me.id);
      if (list.length >= 10) return fail(res, 400, "Papkalar soni 10 tadan oshmasin");
      const name = String(b.name || '').trim().slice(0, 24);
      if (!name) return fail(res, 400, 'Papka nomi kerak');
      const f = { id: rid(), name, chatIds: folderChats(me, b.chatIds) };
      list.push(f); save();
      return sendJson(res, 200, { folder: f });
    }
    const fdm = p.match(/^\/api\/folders\/([a-f0-9]{16})\/(update|delete)$/);
    if (fdm && method === 'POST') {
      const list = myFolders(me.id);
      const f = list.find(x => x.id === fdm[1]);
      if (!f) return fail(res, 404, 'Papka topilmadi');
      if (fdm[2] === 'delete') {
        db.folders[me.id] = list.filter(x => x !== f); save();
        return sendJson(res, 200, { ok: true });
      }
      const b = await readBody(req);
      const name = String(b.name || '').trim().slice(0, 24);
      if (!name) return fail(res, 400, 'Papka nomi kerak');
      f.name = name; f.chatIds = folderChats(me, b.chatIds); save();
      return sendJson(res, 200, { folder: f });
    }

    if (p === '/api/blocked' && method === 'GET') {
      return sendJson(res, 200, { users: blocksOf(me.id).map(id => ({ id, name: (db.users[id] || {}).name || "Noma'lum" })) });
    }
    if (p === '/api/ai/history' && method === 'GET') {
      return sendJson(res, 200, { messages: ((db.aiHistory || {})[me.id] || []).slice(-40) });
    }
    if (p === '/api/ai/clear' && method === 'POST') {
      if (db.aiHistory) delete db.aiHistory[me.id];
      save();
      return sendJson(res, 200, { ok: true });
    }
    if (p === '/api/ai/chat' && method === 'POST') {
      if (!AI_KEY) return fail(res, 503, "Kodchat AI hali sozlanmagan (.env da XAI_API_KEY kerak)");
      const now = Date.now();
      const hits = (aiHits.get(me.id) || []).filter(t => now - t < 3600e3);
      if (hits.length >= 30) return fail(res, 429, "Soatlik limit tugadi (30 ta savol). Keyinroq urinib ko'ring.");
      const b = await readBody(req);
      const text = String(b.text || '').trim();
      if (!text || text.length > 2000) return fail(res, 400, "Savol bo'sh yoki juda uzun");
      hits.push(now); aiHits.set(me.id, hits);
      db.aiHistory = db.aiHistory || {};
      const hist = db.aiHistory[me.id] = db.aiHistory[me.id] || [];
      hist.push({ role: 'user', content: text, ts: now });
      const convo = hist.slice(-12).map(x => ({ role: x.role, content: x.content }));
      while (convo.length && convo[0].role !== 'user') convo.shift();
      let reply;
      const t0 = Date.now();
      try { reply = await askGemini(aiSystem(), convo); console.log('[AI] javob', Date.now() - t0, 'ms'); }
      catch (e) { hist.pop(); save(); return fail(res, 502, e.message || 'AI xatosi'); }
      hist.push({ role: 'assistant', content: reply, ts: Date.now() });
      if (hist.length > 60) hist.splice(0, hist.length - 60);
      save();
      return sendJson(res, 200, { reply });
    }

    if (p === '/api/stories' && method === 'GET') {
      const ids = contactIds(me.id), groups = new Map();
      for (const x of liveStories().filter(x => ids.has(x.userId)).sort((a, b) => a.ts - b.ts)) {
        if (!groups.has(x.userId)) {
          const u = db.users[x.userId];
          groups.set(x.userId, { userId: x.userId, name: u ? u.name : "Noma'lum", avatar: u ? avatarUrl(u) : null, items: [] });
        }
        groups.get(x.userId).items.push(storyView(x, me.id));
      }
      const arr = [...groups.values()].sort((a, b) => (b.userId === me.id) - (a.userId === me.id) || b.items.at(-1).ts - a.items.at(-1).ts);
      return sendJson(res, 200, { groups: arr });
    }

    const publishStory = (text, bg, media) => {
      const x = { id: rid(), userId: me.id, text, bg, ts: Date.now(), views: [], reactions: {}, likes: [], media };
      storyList().push(x); save();
      contactIds(me.id).forEach(id => { if (id !== me.id) push(id, 'story', {}); });
      return x;
    };
    const storyBg = v => (/^#[0-9a-f]{6}$/i.test(v) ? v : '#2f6bea');

    if (p === '/api/stories' && method === 'POST') {
      const b = await readBody(req);
      const text = String(b.text || '').trim();
      if (text.length > 280) return fail(res, 413, 'Hikoya 280 belgidan oshmasin');
      let media = null;
      if (typeof b.ref === 'string') {
        const [type, id] = b.ref.split(':');
        let srcFile, kind, mime;
        if (type === 'msg') {
          const src = db.messages.find(x => x.id === id && x.mediaId);
          if (!src || !(db.chats[src.chatId] || { members: [] }).members.includes(me.id) || !['photo', 'video'].includes(src.kind)) return fail(res, 404, 'Media topilmadi');
          srcFile = src.mediaId; kind = src.kind; mime = src.mime;
        } else if (type === 'story') {
          const src = liveStories().find(x => x.id === id && x.userId === me.id && x.media);
          if (!src) return fail(res, 404, 'Media topilmadi');
          srcFile = src.media.file; kind = src.media.kind; mime = src.media.mime;
        } else return fail(res, 400, "Noto'g'ri so'rov");
        const file = rid() + '.' + srcFile.split('.').pop();
        fs.copyFileSync(path.join(MEDIA_DIR, srcFile), path.join(MEDIA_DIR, file));
        media = { file, mime, kind };
      }
      if (!text && !media) return fail(res, 400, "Matn yoki rasm/video kerak");
      const x = publishStory(text, storyBg(b.bg), media);
      return sendJson(res, 200, { story: storyView(x, me.id) });
    }

    if (p === '/api/stories/upload' && method === 'POST') {
      const kind = url.searchParams.get('kind');
      if (!['photo', 'video'].includes(kind)) return fail(res, 400, "Tur noto'g'ri");
      const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const ext = kind === 'photo' ? IMG_MIME[mime] : (mime.startsWith('video/') ? MEDIA_MIME[mime] : null);
      if (!ext) return fail(res, 415, "Format qo'llanmaydi");
      const text = String(url.searchParams.get('text') || '').trim().slice(0, 280);
      const file = rid() + '.' + ext, full = path.join(MEDIA_DIR, file);
      // katta video xotirani to'ldirmasligi uchun to'g'ridan-to'g'ri diskka yozamiz
      let size = 0;
      try {
        await require('stream').promises.pipeline(req, async function* (src) {
          for await (const c of src) { size += c.length; if (size > STORY_MAX) throw new Error('Fayl juda katta'); yield c; }
        }, fs.createWriteStream(full));
      } catch (e) { fs.unlink(full, () => {}); return fail(res, 413, "Yuklab bo'lmadi"); }
      if (size < 200) { fs.unlink(full, () => {}); return fail(res, 400, "Fayl bo'sh"); }
      const x = publishStory(text, storyBg(url.searchParams.get('bg')), { file, mime, kind });
      return sendJson(res, 200, { story: storyView(x, me.id) });
    }

    if (p === '/api/gallery' && method === 'GET') {
      const items = [];
      db.messages.filter(x => x.mediaId && ['photo', 'video'].includes(x.kind) && (db.chats[x.chatId] || { members: [] }).members.includes(me.id))
        .slice(-120).reverse().forEach(x => items.push({ ref: 'msg:' + x.id, kind: x.kind, url: '/media/' + x.id }));
      liveStories().filter(x => x.userId === me.id && x.media).forEach(x => items.unshift({ ref: 'story:' + x.id, kind: x.media.kind, url: '/smedia/' + x.id }));
      return sendJson(res, 200, { items });
    }

    const sm = p.match(/^\/api\/stories\/([a-f0-9]{16})\/(view|react|like|reply|delete|viewers)$/);
    if (sm && method === 'POST') {
      const x = storyById(sm[1]);
      if (!x || !contactIds(me.id).has(x.userId)) return fail(res, 404, 'Topilmadi');
      const act = sm[2], b = await readBody(req);
      const author = db.users[x.userId] || {};
      if (act === 'view') {
        if (x.userId !== me.id && !x.views.includes(me.id)) { x.views.push(me.id); save(); push(x.userId, 'story', {}); }
        return sendJson(res, 200, { ok: true });
      }
      if (act === 'viewers') {
        if (x.userId !== me.id) return fail(res, 403, "Faqat o'z hikoyangiz");
        return sendJson(res, 200, { viewers: x.views.map(id => ({ id, name: (db.users[id] || {}).name || "Noma'lum" })) });
      }
      if (act === 'delete') {
        if (x.userId !== me.id) return fail(res, 403, "Faqat o'z hikoyangiz");
        if (x.media) fs.unlink(path.join(MEDIA_DIR, x.media.file), () => {});
        db.stories = storyList().filter(y => y !== x); save();
        contactIds(me.id).forEach(id => { if (id !== me.id) push(id, 'story', {}); });
        return sendJson(res, 200, { ok: true });
      }
      if (act === 'like') {
        x.likes = x.likes || [];
        const i = x.likes.indexOf(me.id);
        if (i >= 0) x.likes.splice(i, 1);
        else {
          x.likes.push(me.id);
          if (x.userId !== me.id) push(x.userId, 'storyreact', { name: me.name, emoji: '❤️' });
        }
        save();
        return sendJson(res, 200, { liked: i < 0, likes: x.likes.length });
      }
      if (act === 'react') {
        const e = String(b.emoji || '').slice(0, 8);
        if (!e) return fail(res, 400, 'Emoji kerak');
        if (!emojiOk(me, e)) return fail(res, 403, "Animatsion emojilar Premium uchun");
        const r = x.reactions || (x.reactions = {});
        setReaction(me, r, e); save();
        if (x.userId !== me.id) push(x.userId, 'storyreact', { name: me.name, emoji: e });
        return sendJson(res, 200, { ok: true });
      }
      // reply: shaxsiy chatga hikoya iqtibosi bilan xabar
      const t = String(b.text || '').trim();
      if (!t || t.length > 4000) return fail(res, 400, "Xabar bo'sh");
      if (x.userId === me.id) return fail(res, 400, "O'zingizning hikoyangizga javob yozib bo'lmaydi");
      let c = Object.values(db.chats).find(q => q.type === 'private' && q.members.includes(me.id) && q.members.includes(x.userId));
      const created = !c;
      if (!c) { c = { id: rid(), type: 'private', title: '', ownerId: me.id, members: [me.id, x.userId], createdAt: Date.now(), last: null }; db.chats[c.id] = c; }
      const doc = { id: rid(), chatId: c.id, userId: me.id, kind: 'text', text: t, ts: Date.now(), story: { id: x.id, name: author.name || '', text: x.text, bg: x.bg } };
      db.messages.push(doc);
      c.last = { kind: 'text', text: t.slice(0, 80), ts: doc.ts, by: me.name };
      save();
      pushChat(c, 'message', { msg: msgView(doc) });
      if (created) notifyContacts(me.id);
      return sendJson(res, 200, { chat: chatView(c, me.id), message: msgView(doc) });
    }

    const profM = p.match(/^\/api\/users\/([\w-]+)$/);
    if (profM && method === 'GET') {
      const u = db.users[profM[1]];
      const shares = u && (u.id === me.id || Object.values(db.chats).some(c => c.members.includes(me.id) && c.members.includes(u.id)));
      if (!shares) return fail(res, 404, 'Foydalanuvchi topilmadi');
      return sendJson(res, 200, { user: { id: u.id, name: u.name, about: u.about || '', avatar: avatarUrl(u), ...presence(u) } });
    }
    if (p === '/api/me' && method === 'GET') return sendJson(res, 200, { me: meView(me) });

    if (p === '/api/me' && method === 'PATCH') {
      const b = await readBody(req);
      if (typeof b.name === 'string') { const n = b.name.trim().slice(0, 40); if (!n) return fail(res, 400, 'Ism kiriting'); me.name = n; }
      if (typeof b.about === 'string') me.about = b.about.trim().slice(0, 100);
      if (typeof b.hideSeen === 'boolean') me.hideSeen = b.hideSeen;
      save();
      const ids = new Set();
      Object.values(db.chats).filter(c => c.members.includes(me.id)).forEach(c => c.members.forEach(id => ids.add(id)));
      ids.forEach(id => push(id, 'chat', {}));
      return sendJson(res, 200, { me: meView(me) });
    }

    /* ----- profil rasmi ----- */
    if (p === '/api/me/avatar' && method === 'POST') {
      const ext = AV_MIME[String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()];
      if (!ext) return fail(res, 415, 'Rasm formati: PNG, JPG yoki WebP');
      if (+req.headers['content-length'] > 2e6) return fail(res, 413, 'Rasm 2 MB dan oshmasin');
      const buf = await readRaw(req, 2e6).catch(() => null);
      if (!buf || buf.length < 100) return fail(res, 400, "Rasm bo'sh yoki juda katta");
      const magic = ext === 'png' ? buf.slice(0, 4).toString('hex') === '89504e47'
        : ext === 'jpg' ? buf[0] === 0xff && buf[1] === 0xd8
        : buf.slice(8, 12).toString() === 'WEBP';
      if (!magic) return fail(res, 415, 'Fayl haqiqiy rasm emas');
      removeAvatarFiles(me.id);
      fs.writeFileSync(path.join(AVATAR_DIR, me.id + '.' + ext), buf);
      me.avatarExt = ext; me.avatarV = Date.now(); save(); notifyContacts(me.id);
      return sendJson(res, 200, { me: meView(me) });
    }
    if (p === '/api/me/avatar' && method === 'DELETE') {
      removeAvatarFiles(me.id); delete me.avatarExt; delete me.avatarV; save(); notifyContacts(me.id);
      return sendJson(res, 200, { me: meView(me) });
    }
    const avm = p.match(/^\/api\/avatar\/([a-f0-9]{16})$/);
    if (avm && method === 'GET') {
      const u = db.users[avm[1]];
      if (!u || !u.avatarExt) { res.writeHead(404); return res.end(); }
      return fs.readFile(path.join(AVATAR_DIR, u.id + '.' + u.avatarExt), (err, buf) => {
        if (err) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'image/' + (u.avatarExt === 'jpg' ? 'jpeg' : u.avatarExt), 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
        res.end(buf);
      });
    }

    /* ----- premium: so'rov -> admin tasdiqlaydi -> to'lov -> faollashadi ----- */
    if (p === '/api/premium/status' && method === 'GET') {
      const last = db.orders.filter(o => o.userId === me.id).slice(-1)[0] || null;
      return sendJson(res, 200, { plans: PLANS, payment: PAY.provider || null, me: meView(me), lastOrder: last ? { id: last.id, status: last.status } : null });
    }
    if (p === '/api/premium/request' && method === 'POST') {
      const b = await readBody(req);
      if (isPremium(me)) return fail(res, 400, 'Siz allaqachon premiumdasiz');
      if (!PLANS[b.plan]) return fail(res, 400, "Reja noto'g'ri");
      if (me.premiumReq === 'pending') return fail(res, 400, "So'rov allaqachon yuborilgan");
      me.premiumReq = 'pending'; me.premiumPlan = b.plan; save();
      Object.values(db.users).filter(u => u.isAdmin).forEach(a => push(a.id, 'admin', {}));
      return sendJson(res, 200, { me: meView(me) });
    }
    if (p === '/api/premium/checkout' && method === 'POST') {
      const b = await readBody(req);
      if (me.premiumReq !== 'approved') return fail(res, 403, "Avval admin so'rovingizni tasdiqlashi kerak");
      const planId = b.plan || me.premiumPlan, plan = PLANS[planId];
      if (!plan) return fail(res, 400, "Reja noto'g'ri");
      if (!PAY.provider) return fail(res, 503, "To'lov tizimi hali sozlanmagan. Administratorga murojaat qiling.");
      if (PAY.provider === 'payme' && (!PAY.paymeId || !PAY.paymeKey)) return fail(res, 503, "Payme sozlanmagan");
      if (PAY.provider === 'click' && (!PAY.clickServiceId || !PAY.clickMerchantId || !PAY.clickSecret)) return fail(res, 503, 'Click sozlanmagan');
      const order = { id: rid(), userId: me.id, plan: planId, amount: plan.price, status: 'pending', provider: PAY.provider, createdAt: Date.now() };
      db.orders.push(order); save();
      return sendJson(res, 200, { orderId: order.id, url: checkoutUrl(order, `${publicBase(req)}/?pay=${order.id}`) });
    }
    if (p === '/api/premium/order' && method === 'GET') {
      const o = db.orders.find(x => x.id === url.searchParams.get('id') && x.userId === me.id);
      if (!o) return fail(res, 404, 'Buyurtma topilmadi');
      return sendJson(res, 200, { status: o.status, me: meView(me) });
    }
    if (p === '/api/ads' && method === 'GET') return sendJson(res, 200, { ads: isPremium(me) ? [] : ADS });

    /* ----- admin: premium so'rovlari ----- */
    if (p === '/api/admin/requests' && method === 'GET') {
      if (!me.isAdmin) return fail(res, 403, "Ruxsat yo'q");
      const list = Object.values(db.users).filter(u => u.premiumReq === 'pending').map(u => ({ id: u.id, name: u.name, phone: u.phone, plan: u.premiumPlan }));
      return sendJson(res, 200, { requests: list });
    }
    if (p === '/api/admin/premium' && method === 'POST') {
      if (!me.isAdmin) return fail(res, 403, "Ruxsat yo'q");
      const b = await readBody(req);
      const u = db.users[b.userId];
      if (!u) return fail(res, 404, 'Foydalanuvchi topilmadi');
      if (u.premiumReq !== 'pending') return fail(res, 400, "So'rov topilmadi");
      u.premiumReq = b.approve ? 'approved' : 'rejected';
      if (!b.approve) u.premiumPlan = null;
      save(); push(u.id, 'me', { me: meView(u) });
      return sendJson(res, 200, { ok: true });
    }

    if (p === '/api/admin/users' && method === 'GET') {
      if (!me.isAdmin) return fail(res, 403, "Ruxsat yo'q");
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      if (!q) return sendJson(res, 200, { users: [] });
      const users = Object.values(db.users)
        .filter(u => (u.name || '').toLowerCase().includes(q) || String(u.phone || '').includes(q))
        .slice(0, 30)
        .map(u => ({ id: u.id, name: u.name, phone: u.phone, premium: isPremium(u), premiumUntil: u.premiumUntil || 0 }));
      return sendJson(res, 200, { users });
    }
    if (p === '/api/admin/grant' && method === 'POST') {
      if (!me.isAdmin) return fail(res, 403, "Ruxsat yo'q");
      const b = await readBody(req);
      const u = db.users[b.userId];
      if (!u) return fail(res, 404, 'Foydalanuvchi topilmadi');
      if (!PLANS[b.plan]) return fail(res, 400, "Tarif noto'g'ri");
      activatePremium({ userId: u.id, plan: b.plan });
      return sendJson(res, 200, { ok: true });
    }
    if (p === '/api/admin/revoke' && method === 'POST') {
      if (!me.isAdmin) return fail(res, 403, "Ruxsat yo'q");
      const b = await readBody(req);
      const u = db.users[b.userId];
      if (!u) return fail(res, 404, 'Foydalanuvchi topilmadi');
      revokePremium(u);
      return sendJson(res, 200, { ok: true });
    }

    if (p === '/api/logout-all' && method === 'POST') {
      for (const [t, uid] of Object.entries(db.sessions)) if (uid === me.id) delete db.sessions[t];
      save();
      return sendJson(res, 200, { ok: true });
    }

    if (p === '/api/logout' && method === 'POST') { delete db.sessions[auth]; save(); return sendJson(res, 200, { ok: true }); }

    /* SSE oqim */
    if (p === '/api/stream' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 2000\n\n');
      const first = !streams.has(me.id);
      if (first) streams.set(me.id, new Set());
      streams.get(me.id).add(res);
      if (first) { me.lastSeen = Date.now(); save(); announce(me.id); }
      const hb = setInterval(() => { me.lastSeen = Date.now(); res.write(': ping\n\n'); }, 25000);
      req.on('close', () => {
        clearInterval(hb);
        const s = streams.get(me.id);
        if (s) { s.delete(res); if (!s.size) streams.delete(me.id); }
        me.lastSeen = Date.now(); save();
        if (!streams.has(me.id)) setTimeout(() => { if (!streams.has(me.id)) announce(me.id); }, 4000);
        // qo'ng'iroq paytida aloqa uzilsa (sahifa yopildi), 10 soniyadan keyin tugatiladi
        if (busy.has(me.id)) setTimeout(() => {
          const call = activeCalls.get(busy.get(me.id));
          if (call && !streams.has(me.id)) finishCall(call, 'disconnected', me.id);
        }, 10000);
      });
      return;
    }

    /* ----- qo'ng'iroqlar ----- */
    if (p === '/api/ice' && method === 'GET') {
      const iceServers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
      if (E.TURN_URL) iceServers.push({ urls: E.TURN_URL.split(',').map(x => x.trim()), username: E.TURN_USER || '', credential: E.TURN_PASS || '' });
      return sendJson(res, 200, { iceServers });
    }

    if (p === '/api/calls' && method === 'GET') {
      const list = db.calls.filter(c => c.from === me.id || c.to === me.id).slice(-50).reverse().map(c => {
        const o = db.users[c.from === me.id ? c.to : c.from];
        return { id: c.id, other: o ? { id: o.id, name: o.name } : { id: '', name: "Noma'lum" }, video: c.video, outgoing: c.from === me.id, status: c.status, ts: c.ts, dur: c.dur };
      });
      return sendJson(res, 200, { calls: list });
    }

    if (p === '/api/calls/invite' && method === 'POST') {
      const b = await readBody(req);
      const other = db.users[b.userId];
      const shares = other && Object.values(db.chats).some(c => c.members.includes(me.id) && c.members.includes(other.id));
      if (!shares || other.id === me.id) return fail(res, 404, 'Foydalanuvchi topilmadi');
      if (busy.has(me.id)) return fail(res, 409, "Siz allaqachon qo'ng'iroqdasiz");
      const base = { id: rid(), from: me.id, to: other.id, video: !!b.video, ts: Date.now() };
      if (busy.has(other.id)) { logCall(base, 'busy'); return fail(res, 409, 'Foydalanuvchi band'); }
      if (!streams.has(other.id)) { logCall(base, 'missed'); return fail(res, 409, "Foydalanuvchi hozir onlayn emas"); }
      const call = { ...base, status: 'ringing', answeredAt: 0 };
      activeCalls.set(call.id, call); busy.set(me.id, call.id); busy.set(other.id, call.id);
      call.timer = setTimeout(() => finishCall(call, 'missed'), 45000);
      push(other.id, 'call', { type: 'incoming', call: { id: call.id, from: { id: me.id, name: me.name }, video: call.video } });
      return sendJson(res, 200, { call: { id: call.id } });
    }

    m = p.match(/^\/api\/calls\/([a-f0-9]{16})\/(signal|accept|end)$/);
    if (m && method === 'POST') {
      const call = activeCalls.get(m[1]);
      if (!call || (call.from !== me.id && call.to !== me.id)) return fail(res, 404, "Qo'ng'iroq topilmadi");
      const other = call.from === me.id ? call.to : call.from;
      if (m[2] === 'signal') {
        const b = await readBody(req, 60000);
        if (b.data == null || JSON.stringify(b.data).length > 30000) return fail(res, 400, "Noto'g'ri so'rov");
        push(other, 'call', { type: 'signal', id: call.id, data: b.data });
        return sendJson(res, 200, { ok: true });
      }
      if (m[2] === 'accept') {
        if (call.to !== me.id || call.status !== 'ringing') return fail(res, 400, "Qabul qilib bo'lmaydi");
        call.status = 'active'; call.answeredAt = Date.now(); clearTimeout(call.timer);
        push(call.from, 'call', { type: 'accepted', id: call.id });
        push(me.id, 'call', { type: 'taken', id: call.id }); // boshqa oynalarda qo'ng'iroq oynasi yopiladi
        return sendJson(res, 200, { ok: true });
      }
      finishCall(call, call.status === 'ringing' ? (call.from === me.id ? 'cancelled' : 'declined') : 'ended', me.id);
      return sendJson(res, 200, { ok: true });
    }

    /* Kontaktlar: men bilan bitta chatda bo'lgan odamlar (telefon raqamsiz) */
    if (p === '/api/contacts' && method === 'GET') {
      const ids = new Set();
      for (const c of Object.values(db.chats)) if (c.members.includes(me.id)) c.members.forEach(id => { if (id !== me.id) ids.add(id); });
      const list = [...ids].map(id => db.users[id]).filter(Boolean)
        .map(u => ({ id: u.id, name: u.name, about: u.about || '', ...presence(u) }))
        .sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name));
      return sendJson(res, 200, { contacts: list });
    }

    /* Saqlangan xabarlar: faqat o'zingiz uchun chat */
    if (p === '/api/chats/saved' && method === 'POST') {
      let c = Object.values(db.chats).find(x => x.type === 'saved' && x.ownerId === me.id);
      if (!c) { c = { id: rid(), type: 'saved', title: '', ownerId: me.id, members: [me.id], createdAt: Date.now(), last: null }; db.chats[c.id] = c; save(); }
      return sendJson(res, 200, { chat: chatView(c, me.id) });
    }

    /* Chatlar ro'yxati */
    if (p === '/api/chats' && method === 'GET') {
      const list = Object.values(db.chats)
        .filter(c => c.members.includes(me.id) && (!(c.hiddenAt || {})[me.id] || ((c.last && c.last.ts) || 0) > c.hiddenAt[me.id]))
        .map(c => chatView(c, me.id));
      return sendJson(res, 200, { chats: list });
    }

    /* Guruh / kanal yaratish */
    if (p === '/api/chats' && method === 'POST') {
      const b = await readBody(req);
      if (!['group', 'channel'].includes(b.type)) return fail(res, 400, 'Tur noto\'g\'ri');
      const title = String(b.title || '').trim().slice(0, 60);
      if (!title) return fail(res, 400, 'Nom kiriting');
      const owned = Object.values(db.chats).filter(c => c.ownerId === me.id).length;
      const lim = tierOf(me);
      if (owned >= lim.chats) return fail(res, 403, `${lim.chats} tadan ortiq guruh/kanal ochib bo'lmaydi${isPremium(me) ? '' : ' (premiumda 100 ta)'}`);
      const c = { id: rid(), type: b.type, title, about: String(b.about || '').trim().slice(0, 200), ownerId: me.id, members: [me.id], isPublic: !!b.isPublic, createdAt: Date.now(), last: null };
      db.chats[c.id] = c; save();
      return sendJson(res, 200, { chat: chatView(c, me.id) });
    }

    /* Shaxsiy chat */
    if (p === '/api/chats/private' && method === 'POST') {
      const b = await readBody(req);
      let other;
      if (b.userId) {
        other = db.users[b.userId];
        const shares = other && Object.values(db.chats).some(c => c.members.includes(me.id) && c.members.includes(other.id));
        if (!shares) return fail(res, 404, 'Foydalanuvchi topilmadi');
      } else {
        const phone = normPhone(b.phone);
        if (!phone) return fail(res, 400, "Telefon raqam noto'g'ri");
        other = findByPhone(phone);
        if (!other) return fail(res, 404, "Bu raqam Kodchat'da ro'yxatdan o'tmagan");
      }
      if (other.id === me.id) return fail(res, 400, "O'zingiz bilan chat ochib bo'lmaydi");
      let c = Object.values(db.chats).find(x => x.type === 'private' && x.members.includes(me.id) && x.members.includes(other.id));
      if (!c) {
        c = { id: rid(), type: 'private', title: '', ownerId: me.id, members: [me.id, other.id], createdAt: Date.now(), last: null };
        db.chats[c.id] = c; save();
        push(other.id, 'chat', { id: c.id });
      }
      return sendJson(res, 200, { chat: chatView(c, me.id) });
    }

    /* Topish */
    if (p === '/api/discover' && method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      const list = Object.values(db.chats)
        .filter(c => c.type !== 'private' && c.isPublic && !c.members.includes(me.id) && (!q || c.title.toLowerCase().includes(q)))
        .slice(0, 30).map(c => chatView(c, me.id));
      return sendJson(res, 200, { chats: list });
    }

    /* Chat bilan bog'liq yo'llar */
    m = p.match(/^\/api\/chats\/([a-f0-9]{16})$/);
    if (m && method === 'PATCH') {
      const chat = db.chats[m[1]];
      if (!chat || !chat.members.includes(me.id)) return fail(res, 404, 'Chat topilmadi');
      if (chat.type !== 'group' && !(chat.type === 'channel' && chat.ownerId === me.id)) return fail(res, 403, "Ruxsat yo'q");
      const b = await readBody(req);
      if (typeof b.title === 'string') { const t = b.title.trim().slice(0, 60); if (!t) return fail(res, 400, 'Nom kiriting'); chat.title = t; }
      if (typeof b.about === 'string') chat.about = b.about.trim().slice(0, 200);
      if (typeof b.isPublic === 'boolean' && chat.ownerId === me.id) chat.isPublic = b.isPublic;
      save(); pushChat(chat, 'chat', { id: chat.id });
      return sendJson(res, 200, { chat: chatView(chat, me.id) });
    }

    m = p.match(/^\/api\/chats\/([a-f0-9]{16})\/(messages|join|members|media|info|shared|leave|admins|typing)$/);
    if (m) {
      const chat = db.chats[m[1]];
      if (!chat) return fail(res, 404, 'Chat topilmadi');
      const action = m[2];

      if (action === 'join' && method === 'POST') {
        if (chat.type === 'private' || !chat.isPublic) return fail(res, 403, "Qo'shilib bo'lmaydi");
        if (!chat.members.includes(me.id)) { chat.members.push(me.id); save(); pushChat(chat, 'chat', { id: chat.id }); }
        return sendJson(res, 200, { chat: chatView(chat, me.id) });
      }

      if (!chat.members.includes(me.id)) return fail(res, 403, "Siz bu chat a'zosi emassiz");

      if (action === 'members' && method === 'POST') {
        if (chat.type !== 'group' && !(chat.type === 'channel' && chat.ownerId === me.id)) return fail(res, 403, "A'zo qo'shishga ruxsat yo'q");
        const u = findByPhone(normPhone((await readBody(req)).phone));
        if (!u) return fail(res, 404, "Bu raqam ro'yxatdan o'tmagan");
        if (!chat.members.includes(u.id)) { chat.members.push(u.id); save(); push(u.id, 'chat', { id: chat.id }); }
        return sendJson(res, 200, { chat: chatView(chat, me.id) });
      }

      if (action === 'info' && method === 'GET') {
        const stats = { photos: 0, videos: 0, files: 0, links: 0, voice: 0, code: 0 };
        for (const x of db.messages) {
          if (x.chatId !== chat.id) continue;
          if (x.kind === 'photo') stats.photos++;
          else if (x.kind === 'video') stats.videos++;
          else if (x.kind === 'file') stats.files++;
          else if (x.kind === 'voice') stats.voice++;
          else if (x.kind === 'code') stats.code++;
          else if (x.kind === 'text') stats.links += (x.text.match(LINK_RE) || []).length;
        }
        const members = chat.members.map(id => db.users[id]).filter(Boolean)
          .map(u => ({ id: u.id, name: u.name, avatar: avatarUrl(u), ...presence(u), owner: u.id === chat.ownerId, admin: (chat.admins || []).includes(u.id), tags: (chat.tags || {})[u.id] || [] }))
          .sort((a, b) => (b.owner - a.owner) || (b.online - a.online) || a.name.localeCompare(b.name));
        const peer = chat.type === 'private' ? members.find(u => u.id !== me.id) : null;
        const can = chat.type === 'group' || (chat.type === 'channel' && chat.ownerId === me.id);
        return sendJson(res, 200, { info: {
          chat: chatView(chat, me.id), stats, online: members.filter(u => u.online).length,
          peerOnline: !!(peer && peer.online), peerLastSeen: peer ? peer.lastSeen : null, members: (chat.type === 'group' || chat.type === 'channel') ? members.slice(0, 200) : [],
          canManage: can, canAdd: can, canLeave: chat.type === 'group' || chat.type === 'channel', isOwner: chat.ownerId === me.id,
          canAdmins: chat.type === 'channel' && chat.ownerId === me.id,
        } });
      }

      if (action === 'shared' && method === 'GET') {
        const type = url.searchParams.get('type');
        const kinds = { photos: 'photo', videos: 'video', files: 'file', voice: 'voice', code: 'code' };
        if (type === 'links') {
          const out = [];
          for (const x of db.messages) {
            if (x.chatId !== chat.id || x.kind !== 'text') continue;
            for (const l of (x.text.match(LINK_RE) || [])) out.push({ id: x.id, url: l, ts: x.ts, userName: (db.users[x.userId] || {}).name || '' });
          }
          return sendJson(res, 200, { links: out.slice(-200).reverse() });
        }
        if (!kinds[type]) return fail(res, 400, "Tur noto'g'ri");
        const list = db.messages.filter(x => x.chatId === chat.id && x.kind === kinds[type]).slice(-200).reverse().map(msgView);
        return sendJson(res, 200, { messages: list });
      }

      if (action === 'admins' && method === 'POST') {
        if (chat.type !== 'channel' || chat.ownerId !== me.id) return fail(res, 403, 'Adminlarni faqat kanal egasi boshqaradi');
        const b = await readBody(req);
        const target = db.users[b.userId];
        if (!target) return fail(res, 404, 'Foydalanuvchi topilmadi');
        if (target.id === chat.ownerId) return fail(res, 400, 'Egani admin qilib bo\'lmaydi');
        if (!chat.members.includes(target.id)) chat.members.push(target.id);
        chat.admins = chat.admins || [];
        if (b.op === 'remove') chat.admins = chat.admins.filter(x => x !== target.id);
        else if (!chat.admins.includes(target.id)) chat.admins.push(target.id);
        save(); pushChat(chat, 'chat', { id: chat.id });
        return sendJson(res, 200, { chat: chatView(chat, me.id) });
      }

      if (action === 'leave' && method === 'POST') {
        if (chat.type !== 'group' && chat.type !== 'channel') return fail(res, 400, "Bu chatdan chiqib bo'lmaydi");
        chat.members = chat.members.filter(x => x !== me.id);
        chat.admins = (chat.admins || []).filter(x => x !== me.id);
        if (!chat.members.length) purgeChat(chat.id);
        else { if (chat.ownerId === me.id) chat.ownerId = chat.members[0]; pushChat(chat, 'chat', { id: chat.id }); }
        save();
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'media' && method === 'POST') {
        if (!canPost(chat, me.id)) return fail(res, 403, 'Kanalga faqat egasi va adminlar yozadi');
        const kind = url.searchParams.get('kind');
        if (!['voice', 'video', 'photo', 'file'].includes(kind)) return fail(res, 400, "Tur noto'g'ri");
        const lim = tierOf(me);
        const maxBytes = kind === 'file' ? lim.file : lim.bytes;
        let mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        let ext, dur = 0, name = '', wave = '';
        if (kind === 'voice' || kind === 'video') {
          dur = Math.max(0, Math.min(+url.searchParams.get('dur') || 0, 3600));
          if (dur > lim[kind] + 2) return fail(res, 413, `${kind === 'voice' ? 'Ovozli xabar' : 'Video'} ${lim[kind]} soniyadan oshmasligi kerak`);
          if (kind === 'voice') wave = String(url.searchParams.get('wave') || '').replace(/[^0-9,]/g, '').slice(0, 200);
          ext = MEDIA_MIME[mime];
          if (!ext || !mime.startsWith(kind === 'voice' ? 'audio/' : 'video/')) return fail(res, 415, "Format qo'llanmaydi");
        } else if (kind === 'photo') {
          ext = IMG_MIME[mime];
          if (!ext) return fail(res, 415, 'Rasm formati: PNG, JPG, GIF yoki WebP');
          name = cleanName(url.searchParams.get('name') || 'rasm.' + ext);
        } else {
          ext = 'bin'; mime = 'application/octet-stream';
          name = cleanName(url.searchParams.get('name'));
        }
        if (+req.headers['content-length'] > maxBytes) return fail(res, 413, `Fayl juda katta (${Math.round(maxBytes / 1e6)} MB gacha)`);
        const buf = await readRaw(req, maxBytes);
        if (buf.length < (kind === 'file' ? 1 : 200)) return fail(res, 400, "Yozuv bo'sh");
        const id = rid(), mediaId = id + '.' + ext;
        fs.writeFileSync(path.join(MEDIA_DIR, mediaId), buf);
        const doc = { id, chatId: chat.id, userId: me.id, kind, mediaId, mime, dur, name, wave, size: buf.length, ts: Date.now(), locked: kind === 'file' && url.searchParams.get('locked') === '1' };
        db.messages.push(doc);
        const label = { voice: 'Ovozli xabar', video: 'Dumaloq video', photo: 'Rasm', file: name }[kind];
        chat.last = { kind, text: label, ts: doc.ts, by: me.name };
        save();
        const view = msgView(doc);
        pushChat(chat, 'message', { msg: view });
        return sendJson(res, 200, { message: view });
      }

      if (action === 'typing' && method === 'POST') {
        chat.members.forEach(id => { if (id !== me.id) push(id, 'typing', { chatId: chat.id, userId: me.id, name: me.name }); });
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'messages' && method === 'GET') {
        markChatRead(chat, me.id).forEach(x => pushChat(chat, 'msgupdate', { msg: msgView(x) }));
        const list = db.messages.filter(x => x.chatId === chat.id && !(x.hiddenFor || []).includes(me.id)).slice(-200).map(msgView);
        return sendJson(res, 200, { messages: list });
      }

      if (action === 'messages' && method === 'POST') {
        if (!canPost(chat, me.id)) return fail(res, 403, 'Kanalga faqat egasi va adminlar yozadi');
        const b = await readBody(req);
        let kind = b.kind === 'code' ? 'code' : 'text';
        let text = typeof b.text === 'string' ? b.text : '';
        let code = typeof b.code === 'string' ? b.code : '';
        if (chat.type === 'private') {
          const other = chat.members.find(x => x !== me.id);
          if (other && blockedBetween(me.id, other)) return fail(res, 403, "Bu foydalanuvchi bilan yozishib bo'lmaydi (bloklangan)");
        }
        let lang = String(b.lang || '').toLowerCase().replace(/[^a-z0-9+#]/g, '').slice(0, 12);
        let fwdName = null;
        if (b.fwd && typeof b.fwd.id === 'string') {
          if (b.fwd.type === 'story') {
            const st = storyById(b.fwd.id);
            if (!st || !contactIds(me.id).has(st.userId)) return fail(res, 404, 'Hikoya topilmadi');
            kind = 'text'; text = st.text; code = '';
            fwdName = (db.users[st.userId] || {}).name || "Noma'lum";
          } else {
            const src = db.messages.find(x => x.id === b.fwd.id);
            const sc = src && db.chats[src.chatId];
            if (!sc || !sc.members.includes(me.id)) return fail(res, 404, 'Xabar topilmadi');
            if (src.kind !== 'text' && src.kind !== 'code') return fail(res, 400, "Bu xabarni yo'naltirib bo'lmaydi");
            kind = src.kind; text = src.text || ''; code = src.code || ''; lang = src.lang || '';
            fwdName = (db.users[src.userId] || {}).name || "Noma'lum";
          }
        }

        if (kind === 'text') {
          // ```html ... ``` yoki to'liq HTML hujjat avtomatik kod deb olinadi
          const fence = text.trim().match(/^```([\w+#]*)[ \t]*\r?\n([\s\S]*?)\r?\n?```$/);
          if (fence) { kind = 'code'; lang = (fence[1] || 'html').toLowerCase(); code = fence[2]; text = ''; }
          else if (/^\s*(<!doctype html|<html[\s>])/i.test(text)) { kind = 'code'; lang = 'html'; code = text; text = ''; }
        }

        let doc;
        if (kind === 'code') {
          if (!code.trim()) return fail(res, 400, "Kod bo'sh");
          const max = tierOf(me).code;
          if (code.length > max) return fail(res, 413, `Kod hajmi ${Math.round(max / 1000)} KB dan oshmasligi kerak`);
          if (!lang) lang = 'html';
          doc = { id: rid(), chatId: chat.id, userId: me.id, kind: 'code', lang, code, ts: Date.now() };
        } else {
          text = text.trim();
          if (!text) return fail(res, 400, "Xabar bo'sh");
          if (text.length > 4000) return fail(res, 413, 'Xabar juda uzun');
          doc = { id: rid(), chatId: chat.id, userId: me.id, kind: 'text', text, ts: Date.now() };
        }
        if (fwdName) doc.fwd = fwdName;
        const rt = typeof b.replyTo === 'string' && db.messages.find(x => x.id === b.replyTo && x.chatId === chat.id);
        if (rt) doc.replyTo = rt.id;
        db.messages.push(doc);
        chat.last = { kind: doc.kind, text: doc.kind === 'code' ? doc.lang : doc.text.slice(0, 80), ts: doc.ts, by: me.name };
        save();
        const view = msgView(doc);
        pushChat(chat, 'message', { msg: view });
        return sendJson(res, 200, { message: view });
      }
    }

    return fail(res, 404, 'Topilmadi');
  } catch (e) {
    if (!res.headersSent) return fail(res, 400, e.message || 'Xatolik');
    res.end();
  }
});

// Muddati tugagan premiumni o'chirish (har daqiqada)
setInterval(() => {
  const now = Date.now();
  for (const u of Object.values(db.users)) {
    if (u.premium && u.premiumUntil && now >= u.premiumUntil) revokePremium(u);
  }
}, 60000).unref();

server.requestTimeout = 3600e3; // katta video sekin internetda ham yuklanib ulgursin
server.listen(PORT, () => {
  console.log(`\n  Kodchat ishga tushdi:  http://localhost:${PORT}`);
  console.log(SHOW_CODE ? "  Demo rejim: tasdiqlash kodi ekranda va shu oynada ko'rinadi.\n" : `  SMS rejimi: ${SMS_PROVIDER}\n`);
});
