(() => {
'use strict';
const { S, $, h, api, toast, guard, icon, fmt, modal, body, onMessage } = window.KC;
const KC = window.KC;

/* =====================================================================
 *  Ijro qilish: ovozli xabar, dumaloq video, rasm, fayl
 * ===================================================================== */
let playing = null;
const only = el => { if (playing && playing !== el) playing.pause(); playing = el; };

function waveBars(m) {
  const w = (m.media.wave || '').split(',').filter(Boolean).map(Number);
  if (w.length >= 8) return w;
  let seed = parseInt(m.id.slice(0, 8), 16) || 1; // yozuvda to'lqin bo'lmasa, id'dan chiroyli naqsh
  return Array.from({ length: 32 }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return 22 + (seed % 70); });
}

KC.nodes.voice = m => {
  const dur = m.media.dur || 0;
  const a = h('audio', { preload: 'none', src: KC.mediaUrl(m) });
  const vals = waveBars(m);
  const bars = vals.map(v => h('i', { style: `height:${Math.max(14, Math.min(100, v))}%` }));
  const time = h('span', { class: 'vt' }, fmt(dur));
  const btn = h('button', { class: 'vplay', type: 'button', 'aria-label': 'Ijro etish' }, icon('play', 18));
  const wave = h('div', { class: 'wave', role: 'slider', 'aria-label': 'Ovozli xabar', onclick: e => {
    const r = e.currentTarget.getBoundingClientRect();
    if (dur) { try { a.currentTime = ((e.clientX - r.left) / r.width) * dur; } catch (err) { /* seek mumkin emas */ } }
  } }, bars);
  const paint = p => bars.forEach((b, i) => b.classList.toggle('on', i / bars.length < p));
  btn.addEventListener('click', () => { if (a.paused) { only(a); a.play().catch(() => toast('Ijro etib bo\'lmadi')); } else a.pause(); });
  a.addEventListener('play', () => btn.replaceChildren(icon('pause', 18)));
  a.addEventListener('pause', () => btn.replaceChildren(icon('play', 18)));
  a.addEventListener('timeupdate', () => { paint(dur ? a.currentTime / dur : 0); time.textContent = fmt(a.currentTime); });
  a.addEventListener('ended', () => { paint(0); time.textContent = fmt(dur); btn.replaceChildren(icon('play', 18)); });
  return h('div', { class: 'bub voice' }, btn, h('div', { class: 'vbody' }, wave, time), a);
};

KC.nodes.video = m => {
  const dur = m.media.dur || 0;
  const v = h('video', { class: 'vnote', playsinline: true, preload: 'metadata', src: KC.mediaUrl(m) + '#t=0.1' });
  const tm = h('span', { class: 'vdur' }, fmt(dur));
  const wrap = h('div', { class: 'vwrap', role: 'button', tabindex: 0, 'aria-label': 'Dumaloq video', onclick: () => {
    if (v.paused) { only(v); v.play().catch(() => toast('Ijro etib bo\'lmadi')); } else v.pause();
  } }, v, h('span', { class: 'vico' }, icon('play', 34)), tm);
  v.addEventListener('play', () => wrap.classList.add('on'));
  v.addEventListener('pause', () => wrap.classList.remove('on'));
  v.addEventListener('timeupdate', () => { wrap.style.setProperty('--p', Math.min(100, (v.currentTime / (dur || v.duration || 1)) * 100)); tm.textContent = fmt(v.currentTime); });
  v.addEventListener('ended', () => { v.currentTime = 0.1; wrap.style.setProperty('--p', 0); tm.textContent = fmt(dur); wrap.classList.remove('on'); });
  wrap.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); wrap.click(); } });
  return wrap;
};

KC.nodes.photo = m => h('img', {
  class: 'photo', loading: 'lazy', alt: m.media.name || 'Rasm', src: KC.mediaUrl(m),
  onclick: () => modal(m.media.name || 'Rasm', h('img', { class: 'photo-big', src: KC.mediaUrl(m), alt: '' }),
    { wide: true, dark: true, actions: h('a', { class: 'tool', href: KC.mediaUrl(m), target: '_blank', rel: 'noopener', title: 'Yangi tabda ochish' }, icon('external', 18)) }),
});

KC.nodes.file = m => {
  const sz = m.media.size > 1e6 ? (m.media.size / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(m.media.size / 1e3)) + ' KB';
  const ext = (m.media.name.split('.').pop() || 'fayl').slice(0, 4).toUpperCase();
  return h('a', { class: 'bub file', href: KC.mediaUrl(m), download: m.media.name || 'fayl' },
    h('span', { class: 'file-ic' }, ext), h('span', { class: 'fn' }, h('b', {}, m.media.name || 'Fayl'), h('small', {}, sz)));
};

/* =====================================================================
 *  Yuklash
 * ===================================================================== */
async function uploadMedia(chatId, kind, blob, dur, name, wave) {
  const base = (blob.type || 'application/octet-stream').split(';')[0];
  const q = `kind=${kind}&dur=${(dur || 0).toFixed(1)}${name ? '&name=' + encodeURIComponent(name) : ''}${wave ? '&wave=' + wave : ''}`;
  const r = await fetch(`/api/chats/${chatId}/media?${q}`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + S.token, 'Content-Type': base }, body: blob });
  let j = {}; try { j = await r.json(); } catch (e) { /* bo'sh */ }
  if (!r.ok) throw new Error(j.error || 'Yuborib bo\'lmadi');
  onMessage(j.message);
}
const IMG_OK = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const sendFile = guard(async f => {
  if (!f || !S.active) return;
  toast('Yuborilmoqda...');
  await uploadMedia(S.active, IMG_OK.includes(f.type) ? 'photo' : 'file', f, 0, f.name);
  $('#toast').hidden = true;
});
$('#b-attach').addEventListener('click', () => { if (S.active) $('#f-attach').click(); });
$('#f-attach').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; sendFile(f); });
$('#t-msg').addEventListener('paste', e => {
  const f = [...(e.clipboardData ? e.clipboardData.files : [])].find(x => IMG_OK.includes(x.type));
  if (f) { e.preventDefault(); sendFile(f); }
});
$('#msgs').addEventListener('dragover', e => e.preventDefault());
$('#msgs').addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) sendFile(f); });

/* =====================================================================
 *  Yozish: ovozli xabar
 * ===================================================================== */
const A_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
const V_TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
const pickMime = list => (window.MediaRecorder ? list.find(t => MediaRecorder.isTypeSupported(t)) || '' : '');
function mediaOk() {
  if (!window.isSecureContext) { toast('Mikrofon va kamera uchun HTTPS yoki localhost kerak'); return false; }
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('Brauzeringiz yozishni qo\'llamaydi'); return false; }
  return true;
}

let voice = null;
const startVoice = guard(async () => {
  if (voice || !S.active || !mediaOk()) return;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { toast('Mikrofonga ruxsat berilmadi'); return; }
  const mime = pickMime(A_TYPES);
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [], samples = [], chatId = S.active, t0 = Date.now(), max = 600;
  const cur = voice = { rec, cancel: false };

  // jonli to'lqin
  let ctx = null, an = null, buf = null;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    an = ctx.createAnalyser(); an.fftSize = 512; ctx.createMediaStreamSource(stream).connect(an);
    buf = new Uint8Array(an.fftSize);
  } catch (e) { ctx = null; }
  const cv = $('#rec-wave'), g = cv.getContext('2d');
  const draw = () => {
    const w = cv.width, hgt = cv.height, n = 40, bw = w / n;
    g.clearRect(0, 0, w, hgt);
    g.fillStyle = getComputedStyle(cv).color || '#e5484d';
    const tail = samples.slice(-n);
    tail.forEach((v, i) => {
      const bh = Math.max(3, Math.min(hgt, v * hgt * 3.2));
      g.beginPath(); (g.roundRect || g.rect).call(g, w - (tail.length - i) * bw + 1, (hgt - bh) / 2, bw - 3, bh, 2); g.fill();
    });
  };
  const tick = setInterval(() => {
    const sec = (Date.now() - t0) / 1000;
    $('#rec-t').textContent = fmt(sec);
    if (an) {
      an.getByteTimeDomainData(buf);
      let sum = 0; for (const v of buf) { const d = (v - 128) / 128; sum += d * d; }
      samples.push(Math.sqrt(sum / buf.length));
    } else samples.push(0.1 + Math.random() * 0.1);
    draw();
    if (sec >= max && rec.state !== 'inactive') rec.stop();
  }, 100);

  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = guard(async () => {
    clearInterval(tick); stream.getTracks().forEach(t => t.stop()); if (ctx) ctx.close().catch(() => {});
    $('#rec').hidden = true; $('#comp-row').hidden = false; voice = null;
    const dur = (Date.now() - t0) / 1000;
    if (cur.cancel) return;
    if (dur < 0.8) { toast('Juda qisqa'); return; }
    // 32 ta ustunga siqish
    const N = 32, out = [];
    for (let i = 0; i < N; i++) {
      const a = Math.floor(i * samples.length / N), b = Math.max(a + 1, Math.floor((i + 1) * samples.length / N));
      out.push(Math.max(...samples.slice(a, b), 0));
    }
    const top = Math.max(...out, 0.02);
    const wave = out.map(v => Math.max(10, Math.round((v / top) * 99))).join(',');
    await uploadMedia(chatId, 'voice', new Blob(chunks, { type: rec.mimeType }), dur, '', wave);
  });
  $('#rec-t').textContent = '0:00'; $('#rec').hidden = false; $('#comp-row').hidden = true;
  rec.start(250);
});
$('#b-mic').addEventListener('click', startVoice);
$('#b-rec-send').addEventListener('click', () => { if (voice && voice.rec.state !== 'inactive') voice.rec.stop(); });
$('#b-rec-cancel').addEventListener('click', () => { if (voice && voice.rec.state !== 'inactive') { voice.cancel = true; voice.rec.stop(); } });

/* =====================================================================
 *  Yozish: dumaloq video
 * ===================================================================== */
const startVideo = guard(async () => {
  if (!S.active || !mediaOk()) return;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } }, audio: true });
  } catch (e) { toast('Kamera yoki mikrofonga ruxsat berilmadi'); return; }
  const mime = pickMime(V_TYPES), chatId = S.active, max = 60;
  let rec = null, t0 = 0, tick = null, cancel = true;
  const chunks = [];
  const vid = h('video', { class: 'vprev', playsinline: true });
  vid.muted = true; vid.srcObject = stream; vid.play().catch(() => {});
  const stage = h('div', { class: 'vstage' }, vid);
  const info = h('div', { class: 'vinfo' }, `Eng ko'pi bilan ${max} soniya`);
  const go = h('button', { class: 'primary rec-go', type: 'button' }, h('i', { class: 'recdot' }), 'Yozishni boshlash');
  const close = modal('Dumaloq video', body(h('div', { class: 'vcenter' }, stage, info, go)), {
    onClose: () => { clearInterval(tick); stream.getTracks().forEach(t => t.stop()); if (rec && rec.state !== 'inactive') rec.stop(); },
  });
  const finish = () => { cancel = false; if (rec && rec.state !== 'inactive') rec.stop(); close(); };
  go.addEventListener('click', () => {
    if (rec) { finish(); return; }
    rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = guard(async () => {
      if (cancel) return;
      const dur = (Date.now() - t0) / 1000;
      if (dur < 0.8) { toast('Juda qisqa'); return; }
      await uploadMedia(chatId, 'video', new Blob(chunks, { type: rec.mimeType }), dur);
    });
    t0 = Date.now(); rec.start(250);
    go.classList.add('live'); go.replaceChildren(icon('send', 20), 'Yuborish');
    tick = setInterval(() => {
      const sec = (Date.now() - t0) / 1000;
      stage.style.setProperty('--p', Math.min(100, (sec / max) * 100));
      info.textContent = fmt(sec) + ' / ' + fmt(max);
      if (sec >= max) finish();
    }, 200);
  });
});
$('#b-cam').addEventListener('click', startVideo);
})();
