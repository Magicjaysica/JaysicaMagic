const $ = s => document.querySelector(s);
const FIELDS = ['name', 'headline', 'about', 'price', 'rules', 'telegram', 'discord', 'discordLink', 'status'], TICKS = ['confirmed', 'chat', 'published'];
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const say = t => { $('#msg').textContent = t; }, sayPhoto = t => { $('#pmsg').textContent = t; };
let changed = false;
async function api(url, options) {
  let r;
  try { r = await fetch('/api/' + url, options); } catch { throw new Error('No connection. Please try again.'); }
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}
function fill(site) {
  for (const k of FIELDS) $('#' + k).value = site[k];
  for (const k of TICKS) $('#' + k).checked = site[k];
  changed = false;
}
function drawMedia(list, focus) {
  const main = list.find(x => !x.video && !x.vip);
  const plus = el('button', { type: 'button', id: 'plus', onclick: () => $('#files').click() }, el('span', { textContent: '+' }), 'Add photos or videos');
  $('#media').replaceChildren(plus, ...list.map(x => {
    const send = async (path, options, done = '') => { try { drawMedia((await api(`media/${x.id}${path}`, options)).media); sayPhoto(done); } catch (e) { sayPhoto(e.message); } };
    const what = x.video ? 'video' : 'photo';
    const still = el('div', { className: 'still' }, el('img', { src: `/photo/${x.id}?small`, alt: '', loading: 'lazy' }), x.video ? el('span', { className: 'play' }) : '', el('span', { className: x.vip ? 'tag vip' : 'tag', textContent: x.vip ? 'VIP' : 'Free' }));
    // Older ones have no blurred preview yet, so one is made from the small picture when they move to VIP.
    const toVip = async () => { if (!x.tiny) { try { const img = new Image(); img.src = `/photo/${x.id}?small`; await img.decode(); await api(`media/${x.id}/tiny`, { method: 'PUT', body: await toJpeg(img, img.naturalWidth, img.naturalHeight, 24) }); } catch {} } send('/vip', { method: 'PUT' }, `Moved to VIP`); };
    const text = el('textarea', { id: 'c-' + x.id, rows: 3, maxLength: 300, value: x.caption, placeholder: 'Write a description…', ariaLabel: `Description of this ${what}` });
    // Saved when she leaves the box. The page isn't redrawn, so the next box she taps stays open.
    text.onchange = async () => { sayPhoto('Saving…'); try { await api(`media/${x.id}/caption`, { method: 'PUT', body: text.value }); x.caption = text.value; sayPhoto('Description saved'); } catch (e) { sayPhoto(e.message); } };
    return el('figure', {}, still, text,
      x === main ? el('b', { textContent: 'Main photo' }) : el('button', { type: 'button', textContent: x.video || x.vip ? 'Move to front' : 'Make main photo', onclick: () => send('/first', { method: 'PUT' }) }),
      x.vip ? el('button', { type: 'button', textContent: 'Make free', onclick: () => send('/free', { method: 'PUT' }, 'Now free for everyone') }) : el('button', { type: 'button', className: 'govip', textContent: 'Move to VIP', onclick: toVip }),
      el('button', { type: 'button', textContent: 'Delete', onclick: () => confirm(`Delete this ${what} for good?`) && send('', { method: 'DELETE' }, 'Deleted') }));
  }));
  if (focus) document.getElementById('c-' + focus)?.focus();
}
// Drawing a picture again makes it smaller and drops hidden details such as where it was taken.
function toJpeg(source, width, height, most = 1600) {
  const k = Math.min(1, most / Math.max(width, height)), c = el('canvas', { width: Math.round(width * k), height: Math.round(height * k) }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(source, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', .86));
}
// A large one to open, a little one so the gallery loads fast, and a tiny one that is shown blurred when it's VIP.
const both = async (source, w, h) => ({ full: await toJpeg(source, w, h), small: await toJpeg(source, w, h, 640), tiny: await toJpeg(source, w, h, 24) });
async function readPhoto(file, url) {
  const img = new Image(); img.src = url;
  try { await img.decode(); } catch { throw new Error(`“${file.name}” can’t be opened here. Try a JPG.`); }
  return both(img, img.naturalWidth, img.naturalHeight);
}
function readStill(file, url) {
  return new Promise((ok, no) => {
    const v = el('video', { muted: true, playsInline: true, preload: 'auto' }), fail = () => no(new Error(`“${file.name}” can’t be played here. Try an MP4 video.`));
    const timer = setTimeout(fail, 20000);
    v.onerror = fail;
    v.onloadeddata = () => { v.currentTime = Math.min(.5, (v.duration || 1) / 2); };
    v.onseeked = () => { clearTimeout(timer); v.videoWidth ? ok(both(v, v.videoWidth, v.videoHeight)) : fail(); };
    v.src = url;
  });
}
// MP4 and MOV files are made of labelled boxes. Phones write the location in "udta", "meta" or "uuid" boxes.
// Those are blanked and marked "free" (empty space), which leaves the picture and sound exactly as they were.
async function dropDetails(file) {
  const parts = []; let at = 0;
  const label = (b, p) => String.fromCharCode(...b.subarray(p, p + 4));
  const clean = b => {
    const d = new DataView(b.buffer, b.byteOffset, b.length);
    for (let p = 0; p + 8 <= b.length;) {
      const size = d.getUint32(p) || b.length - p, name = label(b, p + 4);
      if (size < 8 || p + size > b.length) break;
      if (['udta', 'meta', 'uuid'].includes(name)) { b.set([102, 114, 101, 101], p + 4); b.fill(0, p + 8, p + size); }
      else if (name === 'trak') clean(b.subarray(p + 8, p + size));
      p += size;
    }
  };
  while (at + 8 <= file.size) {
    const h = new Uint8Array(await file.slice(at, at + 16).arrayBuffer()), d = new DataView(h.buffer), name = label(h, 4);
    let size = d.getUint32(0), head = 8;
    if (size === 1 && h.length === 16) { size = Number(d.getBigUint64(8)); head = 16; }
    if (size === 0) size = file.size - at;
    if (size < head || at + size > file.size || (!at && name !== 'ftyp')) throw new Error(`“${file.name}” isn’t a complete MP4 or MOV video.`);
    if (name === 'moov') {
      const b = new Uint8Array(await file.slice(at, at + size).arrayBuffer());
      clean(b.subarray(head)); parts.push(b);
    } else if (['udta', 'meta', 'uuid'].includes(name)) {
      const b = new Uint8Array(size); new DataView(b.buffer).setUint32(0, size); b.set([102, 114, 101, 101], 4); parts.push(b);
    } else parts.push(file.slice(at, at + size));
    at += size;
  }
  return new Blob(parts, { type: 'video/mp4' });
}
// Videos go this way because it can say how much has been sent.
const upload = (path, data, tell) => new Promise((ok, no) => {
  const r = new XMLHttpRequest();
  r.upload.onprogress = e => tell(Math.round(e.loaded / e.total * 100));
  r.onload = () => r.status === 200 ? ok() : no(new Error(r.responseText));
  r.onerror = () => no(new Error('The connection dropped, so that video wasn’t added. Please try again.'));
  r.open('PUT', '/api/' + path); r.send(data);
});
async function add(file) {
  const video = file.type.startsWith('video/') || /\.(mp4|mov|m4v)$/i.test(file.name), url = URL.createObjectURL(file), vip = $('[name=where]:checked').value === 'vip';
  try {
    const send = async (path, { full, small, tiny }) => {
      const { id } = await api(path + (vip ? (path.includes('?') ? '&vip' : '?vip') : ''), { method: 'PUT', body: full });
      await api(`media/${id}/small`, { method: 'PUT', body: small }).catch(() => {});
      await api(`media/${id}/tiny`, { method: 'PUT', body: tiny }).catch(() => {});
      return id;
    };
    if (!video) return await send('media', await readPhoto(file, url));
    if (file.size > 50 * 1024 * 1024) throw new Error(`“${file.name}” is bigger than 50 MB. Try a shorter video.`);
    const ready = await dropDetails(file), id = await send('media?video', await readStill(file, url));
    try { await upload(`media/${id}/video`, ready, p => sayPhoto(`Sending “${file.name}”: ${p}%. Keep this page open.`)); }
    catch (e) { api('media/' + id, { method: 'DELETE' }).catch(() => {}); throw e; }
    return id;
  } finally { URL.revokeObjectURL(url); }
}
let adding = false;
$('#files').onchange = async e => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  adding = true; $('#plus').disabled = true;
  let first, n = 0; const wrong = [];
  for (const f of files) {
    sayPhoto(`Adding ${++n} of ${files.length}… Videos can take a few minutes, so keep this page open.`);
    try { const id = await add(f); first ??= id; } catch (x) { wrong.push(x.message); }
  }
  adding = false; $('#plus').disabled = false;
  try { drawMedia((await api('site')).media, first); } catch {}
  const good = files.length - wrong.length;
  sayPhoto([good && `${good} added${$('[name=where]:checked').value === 'vip' ? ' to VIP' : ''}. Now write a description.`, ...new Set(wrong)].filter(Boolean).join(' '));
};
/* ---------- VIP people ---------- */
const vipSay = t => { $('#vsay').textContent = t; };
const when = d => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const vipApi = async (path, body, method = 'PUT', done = '') => {
  try { drawMembers((await api('vip' + path, { method, ...(body && { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }) })).members); vipSay(done); return true; }
  catch (e) { vipSay(e.message); }
};
function drawMembers(list) {
  $('#members').replaceChildren(...list.map(m => {
    const left = Math.ceil((new Date(m.ends) - Date.now()) / 864e5);
    const state = m.state === 'new' ? `${m.days} days · not signed in yet, the days start when they do`
      : m.state === 'on' ? `${m.days} days · open until ${when(m.ends)} (${left > 1 ? left + ' days' : 'less than a day'} left)`
      : `${m.days} days · ended ${when(m.ends)}. Renew when they pay again.`;
    const note = `Your VIP password is ${m.code}\nGo to ${location.origin}/vip and type it in. You get ${m.days} days, starting the first time you sign in, on up to ${m.most} phones.`;
    const renew = n => el('button', { type: 'button', className: 'btn quiet', textContent: `Renew ${n} days`, onclick: () => confirm(`Give ${m.name} ${n} more days?`) && vipApi(`/${m.id}/renew`, { days: n }, 'PUT', m.state === 'on' ? `Added ${n} days for ${m.name}.` : `Renewed. ${m.name}’s ${n} days start when they sign in again with the same password.`) });
    return el('li', { className: m.state },
      el('div', {}, el('b', { textContent: m.name }), el('span', { className: 'state', textContent: state })),
      el('p', { className: 'code' }, 'Password: ', el('b', { textContent: m.code }), el('span', { className: 'state', textContent: `Used on ${m.phones} of ${m.most} phones` })),
      el('div', { className: 'ways' },
        el('button', { type: 'button', className: 'btn quiet', textContent: 'Copy message', onclick: () => navigator.clipboard.writeText(note).then(() => vipSay(`Copied. Paste it to ${m.name}.`), () => vipSay(note)) }),
        renew(7), renew(30),
        m.phones ? el('button', { type: 'button', className: 'btn quiet', textContent: 'Reset phones', onclick: () => confirm(`Sign ${m.name} out on all ${m.phones} phones? They can then sign in again on up to ${m.most}.`) && vipApi(`/${m.id}/phones`, null, 'PUT', `${m.name} is signed out everywhere and can sign in on new phones.`) }) : '',
        el('button', { type: 'button', className: 'btn quiet', textContent: 'New password', onclick: () => { const c = prompt(`New password for ${m.name}. Leave empty and one is made for you. They will be signed out.`, ''); if (c !== null) vipApi(`/${m.id}/code`, { code: c }, 'PUT', `New password made for ${m.name}. Send it to them.`); } }),
        el('button', { type: 'button', className: 'btn quiet', textContent: 'Remove', onclick: () => confirm(`Remove ${m.name}? Their password stops working at once.`) && vipApi('/' + m.id, null, 'DELETE', `${m.name} can’t open VIP anymore.`) })));
  }));
  if (!list.length) $('#members').append(el('li', { className: 'none', textContent: 'Nobody has VIP yet.' }));
}
$('#vmake').onclick = async () => {
  const name = $('#vname').value.trim();
  if (!name) { vipSay('First write who it’s for.'); $('#vname').focus(); return; }
  if (await vipApi('', { name, days: +$('#vdays').value, code: $('#vcode').value }, 'POST', `Added ${name}. Tap “Copy message” under their name and send it to them.`)) $('#vname').value = $('#vcode').value = '';
};
api('vip').then(r => drawMembers(r.members), e => vipSay(e.message));

/* ---------- phone alerts ---------- */
function drawAlerts({ state, bot, link }) {
  for (const k of ['off', 'waiting', 'on']) $('#a-' + k).hidden = k !== state;
  if (link) $('#a-link').href = link;
  $('#a-bot').textContent = '@' + bot;
}
const alertDo = (path, options, done = '') => async () => {
  $('#a-say').textContent = 'One moment…';
  try { drawAlerts(await api('alerts' + path, typeof options === 'function' ? options() : options)); $('#token').value = ''; $('#a-say').textContent = done; } catch (e) { $('#a-say').textContent = e.message; }
};
$('#a-connect').onclick = alertDo('', () => ({ method: 'PUT', body: $('#token').value }));
$('#a-finish').onclick = alertDo('/finish', { method: 'PUT' }, 'Done. Check Telegram for a hello from your bot.');
$('#a-test').onclick = alertDo('/test', { method: 'PUT' }, 'Sent. Check Telegram.');
document.querySelectorAll('[data-alerts-off]').forEach(b => b.onclick = alertDo('', { method: 'DELETE' }));
alertDo('')();

$('#form').oninput = () => { changed = true; say('Not saved yet'); };
$('#form').onsubmit = async e => {
  e.preventDefault(); say('Saving…');
  const d = Object.fromEntries([...FIELDS.map(k => [k, $('#' + k).value]), ...TICKS.map(k => [k, $('#' + k).checked])]);
  try {
    fill(await api('site', { method: 'PUT', body: JSON.stringify(d), headers: { 'Content-Type': 'application/json' } }));
    say(d.published ? 'Saved. Your page is open.' : 'Saved. Your page is hidden.');
  } catch (x) { say(x.message); }
};
$('#out').onclick = async () => { try { await api('logout', { method: 'PUT' }); location.reload(); } catch (e) { say(e.message); } };
addEventListener('beforeunload', e => { if (changed || adding) e.preventDefault(); });
(async () => {
  try {
    const { site, media, days } = await api('site');
    fill(site); drawMedia(media);
    const waiting = (await api('inbox')).chats.filter(c => c.unread).length;
    if (waiting) $('#inbox').textContent = `Messages (${waiting} new)`;
    const sum = k => days.reduce((n, d) => n + (d[k] || 0), 0);
    $('#stats').replaceChildren(...[['Visitors', 'visitors'], ['Opened Telegram', 'telegram'], ['Copied Discord', 'discord']].map(([t, k]) => el('div', {}, el('dt', { textContent: t }), el('dd', { textContent: sum(k) }))));
  } catch (e) { say(e.message); }
})();
