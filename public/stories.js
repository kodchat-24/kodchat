/* =====================================================================
 *  Hikoyalar (24 soat): ko'rish, javob, reaksiya, yo'naltirish, joylash
 * ===================================================================== */
const BGS = ['#2f6bea', '#e5484d', '#30a46c', '#8e4ec6', '#f76b15', '#1f2937'];
let SV = null;

async function loadStories() {
  const r = await api('/stories');
  S.stories = r.groups;
  renderList();
}

function storyTile(g, label, onClick, add) {
  const seen = g.items.every(x => x.seen);
  const av = h('div', { class: 'av sr-av' });
  avatar(av, g.name, 'private', g.avatar);
  return h('button', { type: 'button', class: 'st', onclick: onClick },
    h('div', { class: 'sr' + (seen ? ' seen' : '') }, av, add ? h('i', { class: 'plus' }, '+') : null),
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
  const stage = h('div', { class: 'stage', style: `background:${s.bg}` }, h('div', { class: 'stext' }, s.text));

  let foot;
  if (mine) {
    foot = h('div', { class: 'sfoot' },
      h('button', { type: 'button', class: 'spill', onclick: () => viewers(s) }, `👁 ${s.views} ta ko'rdi`),
      h('button', { type: 'button', class: 'spill', onclick: async () => {
        if (!confirm("Hikoyani o'chirasizmi?")) return;
        await api(`/stories/${s.id}/delete`, 'POST', {}).catch(e => toast(e.message));
        await loadStories().catch(() => {});
        closeStories();
      } }, "🗑 O'chirish"));
  } else {
    const inp = h('input', { class: 'sreply', placeholder: 'Javob yozing…', maxlength: 4000 });
    inp.addEventListener('focus', () => { clearTimeout(SV.t); $('#story')?.classList.add('paused'); });
    inp.addEventListener('blur', () => { $('#story')?.classList.remove('paused'); if (SV) SV.t = setTimeout(() => step(1), 2500); });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' && inp.value.trim()) { e.preventDefault(); sendStoryReply(s, inp.value.trim()); }
    });
    const reacts = h('div', { class: 'sreacts' }, EMOJIS.map(e =>
      h('button', { type: 'button', onclick: () => storyReact(s, e) }, e)));
    const fwd = h('button', { type: 'button', class: 'spill', 'aria-label': "Yo'naltirish", onclick: () =>
      pickChat(c => api(`/chats/${c.id}/messages`, 'POST', { fwd: { type: 'story', id: s.id } })) }, '↪');
    foot = h('div', { class: 'sfoot' }, reacts, h('div', { class: 'srow' }, inp, fwd));
  }

  const wrap = h('div', { id: 'story', class: 'story', role: 'dialog' }, bars, head, stage, foot,
    h('div', { class: 'tap l', onclick: () => step(-1) }), h('div', { class: 'tap r', onclick: () => step(1) }));
  document.body.append(wrap);
  if (!$('#story').classList.contains('paused')) SV.t = setTimeout(() => step(1), 5000);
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
  let bg = BGS[0];
  const area = h('textarea', { maxlength: 280, rows: 4, placeholder: "Hikoyangizni yozing (24 soatda o'chadi)" });
  const preview = h('div', { class: 'stage small', style: `background:${bg}` }, h('div', { class: 'stext' }));
  const sw = h('div', { class: 'swatches' }, BGS.map(c => h('button', {
    type: 'button', class: 'sw', style: `background:${c}`,
    onclick: () => { bg = c; preview.style.background = c; },
  })));
  area.addEventListener('input', () => { preview.firstChild.textContent = area.value; });
  const btn = h('button', { class: 'primary', type: 'button' }, 'Joylash');
  const close = modal('Yangi hikoya', body(preview, area, sw, btn));
  btn.onclick = guard(async () => {
    const text = area.value.trim();
    if (!text) return toast('Matn kiriting');
    await api('/stories', 'POST', { text, bg });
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
