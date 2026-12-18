/* Video qo'ng'iroq: old/orqa kamera, fon va yuz effektlari.
   Kamera -> canvas (effekt) -> suhbatdoshga yuboriladigan video. */
(() => {
'use strict';
const BGS = [['none', 'Fonsiz'], ['blur', 'Xira'], ['sunset', 'Shafaq'], ['night', 'Tun'], ['office', 'Yashil'], ['image', 'Rasmim…']];
const FACES = [['none', 'Effektsiz'], ['glasses', '🕶 Ko\'zoynak'], ['mustache', '🥸 Mo\'ylov'], ['cat', '🐱 Mushuk'], ['crown', '👑 Toj'], ['warm', '✨ Iliq'], ['bw', '⚫ Oq-qora']];
const NEEDS_FACE = ['glasses', 'mustache', 'cat', 'crown'];
const fx = { bg: 'none', face: 'none' }; // tanlov keyingi qo'ng'iroqda ham saqlanadi
let run = null, seg = null, faceAI = null, bgImage = null, loading = Promise.resolve();

const $ = s => document.querySelector(s);
const loadScript = src => new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('Effekt yuklanmadi')); };
  document.head.append(s);
});
// modellar faqat kerak bo'lganda va navbat bilan yuklanadi
function need(kind) {
  const job = loading.then(async () => {
    if (kind === 'seg' && !seg) {
      await loadScript('/vendor/selfie_segmentation/selfie_segmentation.js');
      const m = new window.SelfieSegmentation({ locateFile: f => '/vendor/selfie_segmentation/' + f });
      m.setOptions({ modelSelection: 1 });
      m.onResults(r => { if (run) run.mask = r.segmentationMask; });
      await m.initialize(); seg = m;
    }
    if (kind === 'face' && !faceAI) {
      await loadScript('/vendor/face_detection/face_detection.js');
      const m = new window.FaceDetection({ locateFile: f => '/vendor/face_detection/' + f });
      m.setOptions({ model: 'short', minDetectionConfidence: 0.5 });
      m.onResults(r => { if (run) run.faces = r.detections || []; });
      await m.initialize(); faceAI = m;
    }
  });
  loading = job.catch(() => {});
  return job;
}

const active = () => fx.bg !== 'none' || fx.face !== 'none';

function cover(g, img, w, h) {
  const k = Math.max(w / img.width, h / img.height);
  g.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k);
}
function drawBg(r, g, w, h) {
  if (fx.bg === 'blur') { // ctx.filter hamma brauzerda yo'q: kichraytirib qayta kattalashtiramiz
    const s = r.small; s.width = Math.max(1, w >> 4); s.height = Math.max(1, h >> 4);
    s.getContext('2d').drawImage(r.video, 0, 0, s.width, s.height);
    g.imageSmoothingQuality = 'high'; g.drawImage(s, 0, 0, w, h); return;
  }
  if (fx.bg === 'image' && bgImage) return cover(g, bgImage, w, h);
  const colors = { sunset: ['#ff8a5c', '#6a3093'], night: ['#0f2027', '#2c5364'], office: ['#134e4a', '#86efac'] }[fx.bg] || ['#222', '#444'];
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, colors[0]); gr.addColorStop(1, colors[1]);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
}
function drawFace(g, d, w, h) {
  // nuqtalar: ko'z, ko'z, burun uchi, og'iz markazi, quloq, quloq
  const p = d.landmarks.map(q => ({ x: q.x * w, y: q.y * h }));
  const [a, b] = p[0].x < p[1].x ? [p[0], p[1]] : [p[1], p[0]];
  const eye = Math.hypot(b.x - a.x, b.y - a.y);
  g.save();
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
  g.rotate(Math.atan2(b.y - a.y, b.x - a.x));
  g.fillStyle = g.strokeStyle = '#111';
  if (fx.face === 'glasses') {
    g.lineWidth = eye * 0.09;
    for (const x of [-eye / 2, eye / 2]) { g.beginPath(); g.ellipse(x, 0, eye * 0.4, eye * 0.3, 0, 0, 7); g.fill(); }
    g.beginPath(); g.moveTo(-eye * 0.15, -eye * 0.08); g.lineTo(eye * 0.15, -eye * 0.08); g.stroke();
  } else if (fx.face === 'mustache') {
    const y = Math.hypot(p[3].x - (a.x + b.x) / 2, p[3].y - (a.y + b.y) / 2) - eye * 0.22;
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(0, y - eye * 0.08);
      g.quadraticCurveTo(s * eye * 0.35, y - eye * 0.22, s * eye * 0.7, y - eye * 0.05);
      g.quadraticCurveTo(s * eye * 0.35, y + eye * 0.24, 0, y + eye * 0.06); g.fill();
    }
  } else if (fx.face === 'cat') {
    for (const s of [-1, 1]) {
      const tri = (k, color) => { g.fillStyle = color; g.beginPath(); g.moveTo(s * eye * (1.1 - k), -eye * (0.9 + k)); g.lineTo(s * eye * 0.95, -eye * (1.9 - k)); g.lineTo(s * eye * (0.25 + k), -eye * (1.25 + k / 2)); g.fill(); };
      tri(0, '#3f2d26'); tri(0.14, '#f7a8b8');
    }
  } else if (fx.face === 'crown') {
    const y = -eye * 1.15, x = eye * 0.95;
    g.fillStyle = '#f7c948'; g.beginPath(); g.moveTo(-x, y); g.lineTo(-x, y - eye * 0.8); g.lineTo(-x / 2, y - eye * 0.4);
    g.lineTo(0, y - eye); g.lineTo(x / 2, y - eye * 0.4); g.lineTo(x, y - eye * 0.8); g.lineTo(x, y); g.fill();
  }
  g.restore();
}
function paint(r) {
  const { video, canvas, g } = r;
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw) return;
  const k = Math.min(1, 640 / Math.max(vw, vh)), w = Math.round(vw * k), h = Math.round(vh * k);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  g.save();
  g.clearRect(0, 0, w, h);
  if (fx.bg !== 'none') {
    // model hali tayyor bo'lmasa, haqiqiy fon ko'rinib qolmasligi uchun butun kadr xiralashadi
    if (!r.mask) { const keep = fx.bg; fx.bg = 'blur'; drawBg(r, g, w, h); fx.bg = keep; }
    else {
      g.drawImage(r.mask, 0, 0, w, h);
      g.globalCompositeOperation = 'source-in'; g.drawImage(video, 0, 0, w, h);
      g.globalCompositeOperation = 'destination-over'; drawBg(r, g, w, h);
      g.globalCompositeOperation = 'source-over';
    }
  } else g.drawImage(video, 0, 0, w, h);
  if (NEEDS_FACE.includes(fx.face)) r.faces.forEach(d => drawFace(g, d, w, h));
  if (fx.face === 'warm') { g.globalCompositeOperation = 'soft-light'; g.fillStyle = '#ff9d5c'; g.fillRect(0, 0, w, h); }
  if (fx.face === 'bw') { g.globalCompositeOperation = 'saturation'; g.fillStyle = '#000'; g.fillRect(0, 0, w, h); }
  g.restore();
}
async function loop(r) {
  if (run !== r) return;
  try {
    if (r.video.videoWidth && r.cam.enabled) {
      if (fx.bg !== 'none' && seg) await seg.send({ image: r.video });
      if (NEEDS_FACE.includes(fx.face) && faceAI) await faceAI.send({ image: r.video });
    }
    if (run === r) paint(r);
  } catch (e) { console.error('effekt xatosi', e); }
  if (run === r) r.timer = setTimeout(() => loop(r), 33);
}
function stop() {
  if (!run) return;
  clearTimeout(run.timer);
  run.out.stop(); run.video.srcObject = null;
  run = null;
}
// xom kamera trekidan yuboriladigan trekni beradi
function output(cam) {
  if (!active()) { stop(); return cam; }
  if (run && run.cam === cam) return run.out;
  stop();
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.srcObject = new MediaStream([cam]); video.play().catch(() => {});
  const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480;
  const g = canvas.getContext('2d');
  const out = canvas.captureStream(30).getVideoTracks()[0];
  run = { cam, video, canvas, g, out, small: document.createElement('canvas'), mask: null, faces: [], timer: 0 };
  loop(run);
  return out;
}

function panel(onChange, toast) {
  const old = $('#call-fxp');
  if (old) { old.remove(); return; }
  const box = document.createElement('div'); box.id = 'call-fxp'; box.className = 'fxp';
  const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/*'; file.hidden = true;
  const choose = async (group, id) => {
    const before = fx[group];
    fx[group] = id; mark(); onChange();
    try {
      if (group === 'bg' && id !== 'none') await need('seg');
      if (group === 'face' && NEEDS_FACE.includes(id)) await need('face');
    } catch (e) { fx[group] = before; mark(); onChange(); toast('Bu effekt bu qurilmada ishlamadi'); }
  };
  file.addEventListener('change', () => {
    if (!file.files[0]) return;
    const img = new Image();
    img.onload = () => { bgImage = img; choose('bg', 'image'); };
    img.onerror = () => toast("Rasmni o'qib bo'lmadi");
    img.src = URL.createObjectURL(file.files[0]);
  });
  const row = (group, list) => {
    const el = document.createElement('div'); el.className = 'fxr';
    list.forEach(([id, label]) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.dataset.g = group; b.dataset.id = id;
      b.onclick = () => (group === 'bg' && id === 'image' ? file.click() : choose(group, id));
      el.append(b);
    });
    return el;
  };
  const mark = () => box.querySelectorAll('button').forEach(b => b.classList.toggle('on', fx[b.dataset.g] === b.dataset.id));
  box.append(row('bg', BGS), row('face', FACES), file);
  $('#call').append(box); mark();
}
// oldingi qo'ng'iroqdan tanlov qolgan bo'lsa, modellarni tayyorlab qo'yamiz
function warm() {
  if (fx.bg !== 'none') need('seg').catch(() => {});
  if (NEEDS_FACE.includes(fx.face)) need('face').catch(() => {});
}
window.KCFx = { output, stop, panel, warm };
})();
