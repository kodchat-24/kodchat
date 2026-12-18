(() => {
'use strict';
const KC = window.KC;
const { S, $, h, api, toast, guard, icon, avatar, fmt, dt, modal, body, hue } = KC;

const REASONS = {
  missed: 'Javob berilmadi', declined: 'Qo\'ng\'iroq rad etildi', cancelled: 'Qo\'ng\'iroq bekor qilindi',
  ended: 'Qo\'ng\'iroq tugadi', disconnected: 'Aloqa uzildi', busy: 'Foydalanuvchi band',
};
let C = null, iceCfg = null, ac = null, ringT = null;

/* ---------- qo'ng'iroq ovozi ---------- */
function ringStart() {
  ringStop();
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    const beep = () => {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.frequency.value = 425; g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.07, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.95);
    };
    beep(); ringT = setInterval(beep, 3000);
  } catch (e) { /* ovoz bo'lmasa ham ishlayveradi */ }
}
function ringStop() { clearInterval(ringT); ringT = null; }

function callOk() {
  if (!window.isSecureContext) { toast('Qo\'ng\'iroq uchun HTTPS yoki localhost kerak'); return false; }
  if (!navigator.mediaDevices || !window.RTCPeerConnection) { toast('Brauzeringiz qo\'ng\'iroqni qo\'llamaydi'); return false; }
  return true;
}
const newCall = (id, peerId, peerName, video, outgoing, state) => ({
  id, peerId, peerName, video, outgoing, state, local: null, remote: null, pc: null,
  queue: [], pendingIce: [], chain: Promise.resolve(), micOn: true, camOn: video, t0: 0, timer: null, cam: null, facing: 'user', switching: false,
});
async function getCallMedia(video) {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: video ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false,
    });
  } catch (e) { throw new Error(video ? 'Kamera yoki mikrofonga ruxsat berilmadi' : 'Mikrofonga ruxsat berilmadi'); }
}
async function getIce() { if (!iceCfg) iceCfg = (await api('/ice')).iceServers; return iceCfg; }

/* ---------- kamera va effektlar ---------- */
function setLocal(c, stream) {
  c.local = stream; c.cam = stream.getVideoTracks()[0] || null;
  if (c.cam) { window.KCFx.warm(); applyVideo(c); }
}
// xom kamera yoki effektli trekni o'ziga va suhbatdoshga ulaydi
function applyVideo(c) {
  if (!c.local || !c.cam) return;
  const track = window.KCFx.output(c.cam);
  c.cam.enabled = c.camOn; track.enabled = c.camOn;
  const old = c.local.getVideoTracks()[0];
  if (old === track) return;
  if (old) c.local.removeTrack(old);
  c.local.addTrack(track);
  const sender = c.pc && c.pc.getSenders().find(s => s.track && s.track.kind === 'video');
  if (sender) sender.replaceTrack(track).catch(e => console.error('kamera ulanmadi', e));
  const lv = $('#call-lv'); lv.srcObject = null; lv.srcObject = c.local;
}
const openCam = how => navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, ...how } })
  .then(s => s.getVideoTracks()[0]);
async function switchCamera() {
  const c = C; if (!c || !c.cam || c.switching) return;
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
  if (cams.length < 2) { toast('Bu qurilmada ikkinchi kamera topilmadi'); return; }
  c.switching = true;
  const oldId = c.cam.getSettings().deviceId, next = c.facing === 'user' ? 'environment' : 'user';
  c.cam.stop(); // ko'p telefonlar ikkita kamerani birga ocholmaydi
  let track = null, switched = true;
  try { track = await openCam({ facingMode: { exact: next } }); }
  catch (e) {
    const other = cams[(cams.findIndex(d => d.deviceId === oldId) + 1) % cams.length];
    try { track = await openCam({ deviceId: { exact: other.deviceId } }); }
    catch (e2) { switched = false; track = await openCam({ deviceId: oldId }).catch(() => null); }
  }
  c.switching = false;
  if (!track) { toast('Kamerani ochib bo\'lmadi'); return; }
  if (C !== c) { track.stop(); return; }
  if (switched) c.facing = track.getSettings().facingMode || next; else toast('Kamerani almashtirib bo\'lmadi');
  c.cam = track; applyVideo(c); updateCallUI();
}

/* ---------- ko'rinish ---------- */
const setStatus = t => { $('#call-status').textContent = t; };
function updateCallUI() {
  const root = $('#call');
  if (!C) { root.hidden = true; return; }
  root.hidden = false;
  root.dataset.state = C.state;
  root.classList.toggle('video', C.video);
  root.classList.toggle('rear', C.facing === 'environment'); // orqa kamera ko'zgudek ko'rsatilmaydi
  avatar($('#call-av'), C.peerName, 'private');
  $('#call-name').textContent = C.peerName;
  const a = hue(C.peerName);
  $('#call-bg').style.background = `radial-gradient(circle at 25% 15%, hsl(${a} 60% 34%) 0, transparent 55%), radial-gradient(circle at 85% 90%, hsl(${(a + 70) % 360} 60% 28%) 0, transparent 55%), #0a0f1a`;
  const lv = $('#call-lv'); if (lv.srcObject !== C.local) lv.srcObject = C.local;
  const txt = { incoming: C.video ? 'Kiruvchi video qo\'ng\'iroq' : 'Kiruvchi qo\'ng\'iroq', ringing: 'Qo\'ng\'iroq qilinmoqda...', connecting: 'Ulanmoqda...' }[C.state];
  if (txt) setStatus(txt);
  $('#call-mic').classList.toggle('off', !C.micOn); $('#call-mic').replaceChildren(icon(C.micOn ? 'voice' : 'micOff', 26));
  $('#call-cam').classList.toggle('off', !C.camOn); $('#call-cam').replaceChildren(icon(C.camOn ? 'camera' : 'camOff', 26));
}
function teardown(c, msg) {
  ringStop(); clearInterval(c.timer);
  try { if (c.pc) c.pc.close(); } catch (e) { /* yopilgan */ }
  if (c.local) c.local.getTracks().forEach(t => t.stop());
  if (c.cam) c.cam.stop();
  window.KCFx.stop(); $('#call-fxp')?.remove();
  const root = $('#call'); root.hidden = true; root.classList.remove('has-rv', 'video');
  $('#call-rv').srcObject = null; $('#call-lv').srcObject = null;
  if (msg) toast(msg);
}
function endCall(msg, notify = true) {
  const c = C; if (!c) return;
  C = null;
  if (notify) api(`/calls/${c.id}/end`, 'POST').catch(() => {});
  teardown(c, msg);
}
const sendSignal = (c, data) => api(`/calls/${c.id}/signal`, 'POST', { data }).catch(() => {});

/* ---------- WebRTC ---------- */
async function createPC(c) {
  const pc = new RTCPeerConnection({ iceServers: await getIce() });
  c.pc = pc; c.remote = new MediaStream();
  c.local.getTracks().forEach(t => pc.addTrack(t, c.local));
  pc.ontrack = e => {
    if (!c.remote.getTracks().includes(e.track)) c.remote.addTrack(e.track);
    const rv = $('#call-rv'); rv.srcObject = c.remote; rv.play().catch(() => {});
    if (e.track.kind === 'video') $('#call').classList.add('has-rv');
  };
  pc.onicecandidate = e => { if (e.candidate) sendSignal(c, { candidate: e.candidate.toJSON() }); };
  pc.onconnectionstatechange = () => {
    if (C !== c) return;
    const st = pc.connectionState;
    if (st === 'connected') markConnected(c);
    else if (st === 'failed') endCall('Ulanish amalga oshmadi (TURN server kerak bo\'lishi mumkin)');
    else if (st === 'disconnected') setStatus('Aloqa susaymoqda...');
  };
  for (const d of c.queue.splice(0)) enqueueSignal(c, d);
}
function enqueueSignal(c, d) {
  if (!c.pc) { c.queue.push(d); return; }
  c.chain = c.chain.then(async () => {
    const pc = c.pc;
    if (!pc || pc.signalingState === 'closed') return;
    if (d.sdp) {
      await pc.setRemoteDescription(d.sdp);
      if (d.sdp.type === 'offer') { await pc.setLocalDescription(await pc.createAnswer()); sendSignal(c, { sdp: pc.localDescription }); }
      for (const ic of c.pendingIce.splice(0)) await pc.addIceCandidate(ic).catch(() => {});
    } else if (d.candidate) {
      if (pc.remoteDescription) await pc.addIceCandidate(d.candidate).catch(() => {});
      else c.pendingIce.push(d.candidate);
    }
  }).catch(e => console.error('signal xatosi', e));
}
function markConnected(c) {
  if (c.state === 'active') return;
  c.state = 'active'; c.t0 = Date.now(); ringStop(); updateCallUI();
  setStatus('0:00');
  c.timer = setInterval(() => setStatus(fmt((Date.now() - c.t0) / 1000)), 1000);
}
async function beginOffer(c) {
  c.state = 'connecting'; ringStop(); updateCallUI();
  await createPC(c);
  await c.pc.setLocalDescription(await c.pc.createOffer());
  sendSignal(c, { sdp: c.pc.localDescription });
}

/* ---------- boshlash / javob / hodisalar ---------- */
KC.startCall = guard(async (userId, name, video) => {
  if (C) { toast('Siz allaqachon qo\'ng\'iroqdasiz'); return; }
  if (!callOk()) return;
  const local = await getCallMedia(video);
  let r;
  try { r = await api('/calls/invite', 'POST', { userId, video }); }
  catch (e) { local.getTracks().forEach(t => t.stop()); throw e; }
  C = newCall(r.call.id, userId, name, video, true, 'ringing');
  setLocal(C, local);
  updateCallUI(); ringStart();
});

const acceptCall = guard(async () => {
  const c = C; if (!c || c.state !== 'incoming') return;
  ringStop();
  let local;
  try { local = await getCallMedia(c.video); } catch (e) { endCall(); throw e; }
  if (C !== c) { local.getTracks().forEach(t => t.stop()); return; }
  setLocal(c, local);
  c.state = 'connecting'; updateCallUI();
  try { await createPC(c); await api(`/calls/${c.id}/accept`, 'POST'); }
  catch (e) { if (C === c) { C = null; teardown(c); } throw e; }
});

KC.onCallEvent = d => {
  if (d.type === 'incoming') {
    if (C) return;
    C = newCall(d.call.id, d.call.from.id, d.call.from.name, d.call.video, false, 'incoming');
    ringStart(); updateCallUI(); return;
  }
  if (!C || C.id !== d.id) return;
  if (d.type === 'accepted') beginOffer(C).catch(() => endCall('Qo\'ng\'iroqni boshlab bo\'lmadi'));
  else if (d.type === 'signal') enqueueSignal(C, d.data);
  else if (d.type === 'taken') { if (C.state === 'incoming') { const c = C; C = null; teardown(c); } }
  else if (d.type === 'ended') { const c = C; C = null; teardown(c, REASONS[d.reason] || REASONS.ended); }
};

/* ---------- boshqaruv tugmalari ---------- */
KC.hydrateIcons();
$('#call-accept').addEventListener('click', acceptCall);
$('#call-end').addEventListener('click', () => endCall());
$('#call-mic').addEventListener('click', () => {
  if (!C || !C.local) return;
  C.micOn = !C.micOn; C.local.getAudioTracks().forEach(t => { t.enabled = C.micOn; }); updateCallUI();
});
$('#call-cam').addEventListener('click', () => {
  if (!C || !C.local) return;
  C.camOn = !C.camOn; C.local.getVideoTracks().forEach(t => { t.enabled = C.camOn; }); if (C.cam) C.cam.enabled = C.camOn; updateCallUI();
});
$('#call-flip').addEventListener('click', () => switchCamera().catch(() => toast('Kamerani almashtirib bo\'lmadi')));
$('#call-fx').addEventListener('click', () => window.KCFx.panel(() => { if (C) applyVideo(C); }, toast));
const callPeer = video => { const c = KC.activeChat(); if (c && c.peer) KC.startCall(c.peer.id, c.title, video); };
$('#b-call-a').addEventListener('click', () => callPeer(false));
$('#b-call-v').addEventListener('click', () => callPeer(true));
window.addEventListener('pagehide', () => { if (C) navigator.sendBeacon(`/api/calls/${C.id}/end?token=${encodeURIComponent(S.token)}`); });

/* ---------- qo'ng'iroqlar tarixi ---------- */
KC.openCalls = guard(async () => {
  const r = await api('/calls');
  const stat = c => (c.status === 'ended' ? fmt(c.dur)
    : ({ missed: c.outgoing ? 'Javob berilmadi' : 'O\'tkazib yuborilgan', declined: 'Rad etilgan', cancelled: 'Bekor qilingan', busy: 'Band', disconnected: 'Uzilgan' }[c.status] || c.status));
  const rows = r.calls.filter(c => c.other.id).map(c => {
    const av = h('div', { class: 'av' }); avatar(av, c.other.name, 'private');
    const bad = c.status !== 'ended' && !c.outgoing;
    return h('div', { class: 'req click', onclick: () => { close(); KC.startCall(c.other.id, c.other.name, c.video); } }, av,
      h('div', {}, h('b', {}, c.other.name),
        h('small', { class: bad ? 'miss' : '' }, `${c.outgoing ? 'Chiquvchi' : 'Kiruvchi'}${c.video ? ' video' : ''} · ${stat(c)} · ${dt(c.ts)}`)),
      h('span', { class: 'req-ic' }, icon(c.video ? 'camera' : 'phone', 20)));
  });
  const close = modal('Qo\'ng\'iroqlar', body(h('div', { class: 'rows' }, rows.length ? rows : [h('div', { class: 'none' }, 'Hali qo\'ng\'iroq yo\'q. Shaxsiy chatdagi tugma orqali qo\'ng\'iroq qiling.')])));
});
})();
