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
  const plus = vip => el('button', { type: 'button', className: 'plus', disabled: adding, onclick: () => { target = vip; $('#files').click(); } }, el('span', { textContent: '+' }), vip ? 'Add to VIP' : 'Add free photos or videos');
  const card = x => {
    const send = async (path, options, done = '') => { try { drawMedia((await api(`media/${x.id}${path}`, options)).media); sayPhoto(done); } catch (e) { sayPhoto(e.message); } };
    const what = x.video ? 'video' : 'photo';
    const still = el('div', { className: 'still' }, el('img', { src: `/photo/${x.id}?small`, alt: '', loading: 'lazy' }), x.video ? el('span', { className: 'play' }) : '', el('span', { className: x.vip ? 'tag vip' : 'tag', textContent: x.vip ? 'VIP' : 'Free' }));
    const toVip = () => send('/vip', { method: 'PUT' }, 'Moved to VIP');
    const text = el('textarea', { id: 'c-' + x.id, rows: 3, maxLength: 300, value: x.caption, placeholder: 'Write a description…', ariaLabel: `Description of this ${what}` });
    // Saved when she leaves the box. The page isn't redrawn, so the next box she taps stays open.
    text.onchange = async () => { sayPhoto('Saving…'); try { await api(`media/${x.id}/caption`, { method: 'PUT', body: text.value }); x.caption = text.value; sayPhoto('Description saved'); } catch (e) { sayPhoto(e.message); } };
    return el('figure', {}, still, text,
      x === main ? el('b', { textContent: 'Main photo' }) : el('button', { type: 'button', textContent: x.video || x.vip ? 'Move to front' : 'Make main photo', onclick: () => send('/first', { method: 'PUT' }) }),
      x.video && !x.frames ? el('button', { type: 'button', textContent: 'Make trailer', onclick: async e => {
        e.target.disabled = true; sayPhoto('Making the trailer… keep this page open.');
        try { await (async () => { const f = await readFrames(`/video/${x.id}`); return send(`/frames?s=${f.secs}`, { method: 'PUT', body: f }, 'Trailer made.'); })(); } catch (err) { sayPhoto(err.message); e.target.disabled = false; }
      } }) : '',
      x.vip ? el('button', { type: 'button', textContent: 'Make free', onclick: () => send('/free', { method: 'PUT' }, 'Now free for everyone') }) : el('button', { type: 'button', className: 'govip', textContent: 'Move to VIP', onclick: toVip }),
      el('button', { type: 'button', textContent: 'Delete', onclick: () => confirm(`Delete this ${what} for good?`) && send('', { method: 'DELETE' }, 'Deleted') }));
  };
  const free = list.filter(x => !x.vip), vip = list.filter(x => x.vip);
  $('#media-free').replaceChildren(plus(false), ...free.map(card));
  $('#media-vip').replaceChildren(plus(true), ...vip.map(card));
  $('#nfree').textContent = `(${free.length})`; $('#nvip').textContent = `(${vip.length})`;
  if (focus) document.getElementById('c-' + focus)?.focus();
  // Videos added before moving previews existed: one button makes all of theirs.
  const missing = list.filter(x => x.video && (!x.frames || !x.secs));
  $('#allframes').hidden = !missing.length || adding;
  $('#allframes').textContent = `Make trailers for ${missing.length} older video${missing.length > 1 ? 's' : ''}`;
  $('#allframes').onclick = async () => {
    $('#allframes').disabled = true; let n = 0;
    for (const x of missing) {
      sayPhoto(`Making trailer ${++n} of ${missing.length}… keep this page open.`);
      try { const f = await readFrames(`/video/${x.id}`); await api(`media/${x.id}/frames?s=${f.secs}`, { method: 'PUT', body: f }); } catch {}
    }
    $('#allframes').disabled = false;
    try { const left = (await api('site')).media; drawMedia(left); const still = left.filter(x => x.video && (!x.frames || !x.secs)).length; sayPhoto(still ? `${still} couldn’t be read here. Try again on another phone or computer.` : 'All trailers made.'); } catch (e) { sayPhoto(e.message); }
  };
}
// Drawing a picture again makes it smaller and drops hidden details such as where it was taken.
function toJpeg(source, width, height, most = 1600) {
  const k = Math.min(1, most / Math.max(width, height)), c = el('canvas', { width: Math.round(width * k), height: Math.round(height * k) }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(source, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', .86));
}
// A large one to open, and a little one so the gallery loads fast.
const both = async (source, w, h) => ({ full: await toJpeg(source, w, h), small: await toJpeg(source, w, h, 640) });
async function readPhoto(file, url) {
  const img = new Image(); img.src = url;
  try { await img.decode(); } catch { throw new Error(`“${file.name}” can’t be opened here. Try a JPG.`); }
  return both(img, img.naturalWidth, img.naturalHeight);
}
// 6 small pictures from across a video, side by side in one picture. On the page, video tiles flip through them.
function readFrames(url, n = 6, w = 240, h = 300) {
  return new Promise((ok, no) => {
    const v = el('video', { muted: true, playsInline: true, preload: 'auto', crossOrigin: 'anonymous' }), c = el('canvas', { width: w * n, height: h }), x = c.getContext('2d');
    let i = 0, target = -1; const timer = setTimeout(() => no(new Error('That video took too long to read.')), 60000);
    const next = () => { v.currentTime = target = Math.max(.1, v.duration * (i + .5) / n); };
    // Some videos don't say how long they are until the end is looked at, so it jumps there first.
    v.onloadedmetadata = () => { if (v.duration === Infinity) { v.ondurationchange = () => { if (isFinite(v.duration)) { v.ondurationchange = null; next(); } }; v.currentTime = 1e9; } else if (v.duration) next(); else no(new Error('No length')); };
    v.onseeked = () => {
      if (!isFinite(v.duration) || Math.abs(v.currentTime - target) > .5) return; // not the moment we asked for
      const k = Math.max(w / v.videoWidth, h / v.videoHeight), sw = w / k, sh = h / k; // fill each frame, cut to the tile's shape
      x.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, i * w, 0, w, h);
      if (++i < n) return next();
      clearTimeout(timer); const secs = Math.round(v.duration); v.removeAttribute('src'); v.load(); c.toBlob(b => ok(Object.assign(b, { secs })), 'image/jpeg', .78);
    };
    v.onerror = () => { clearTimeout(timer); no(new Error('That video can’t be read here.')); };
    v.src = url;
  });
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
  const video = file.type.startsWith('video/') || /\.(mp4|mov|m4v)$/i.test(file.name), url = URL.createObjectURL(file), vip = target;
  try {
    const send = async (path, { full, small }) => {
      const { id } = await api(path + (vip ? (path.includes('?') ? '&vip' : '?vip') : ''), { method: 'PUT', body: full });
      await api(`media/${id}/small`, { method: 'PUT', body: small }).catch(() => {});
      return id;
    };
    if (!video) return await send('media', await readPhoto(file, url));
    if (file.size > 50 * 1024 * 1024) throw new Error(`“${file.name}” is bigger than 50 MB. Try a shorter video.`);
    const ready = await dropDetails(file), id = await send('media?video', await readStill(file, url));
    try { await upload(`media/${id}/video`, ready, p => sayPhoto(`Sending “${file.name}”: ${p}%. Keep this page open.`)); }
    catch (e) { api('media/' + id, { method: 'DELETE' }).catch(() => {}); throw e; }
    sayPhoto(`Making the trailer for “${file.name}”…`);
    try { const f = await readFrames(url); await api(`media/${id}/frames?s=${f.secs}`, { method: 'PUT', body: f }); } catch {} // the video is in either way
    return id;
  } finally { URL.revokeObjectURL(url); }
}
let adding = false, target = false; // target: true when she tapped the VIP plus
$('#files').onchange = async e => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  adding = true; document.querySelectorAll('.plus').forEach(b => { b.disabled = true; });
  let first, n = 0; const wrong = [];
  for (const f of files) {
    sayPhoto(`Adding ${++n} of ${files.length}… Videos can take a few minutes, so keep this page open.`);
    try { const id = await add(f); first ??= id; } catch (x) { wrong.push(x.message); }
  }
  adding = false; document.querySelectorAll('.plus').forEach(b => { b.disabled = false; });
  try { drawMedia((await api('site')).media, first); } catch {}
  const good = files.length - wrong.length;
  sayPhoto([good && `${good} added${target ? ' to VIP' : ' to Free'}. Now write a description.`, ...new Set(wrong)].filter(Boolean).join(' '));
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
    const pill = { new: 'Not started', on: 'Active', ended: 'Ended' }[m.state];
    const state = m.state === 'new' ? `${m.days} days · not signed in yet, the days start when they do`
      : m.state === 'on' ? `${m.days} days · open until ${when(m.ends)} (${left > 1 ? left + ' days' : 'less than a day'} left)`
      : `${m.days} days · ended ${when(m.ends)}. Renew when they pay again.`;
    const note = `Your VIP password is ${m.code}\nOpen ${location.origin}, tap any VIP photo or video, choose “I have a password” and type it in. (Or go straight to ${location.origin}/vip.)\nYou get ${m.days} days, starting the first time you sign in, on up to ${m.most} phones.`;
    const renew = n => el('button', { type: 'button', className: 'btn quiet', textContent: `Renew ${n} days`, onclick: () => confirm(`Give ${m.name} ${n} more days?`) && vipApi(`/${m.id}/renew`, { days: n }, 'PUT', m.state === 'on' ? `Added ${n} days for ${m.name}.` : `Renewed. ${m.name}’s ${n} days start when they sign in again with the same password.`) });
    return el('li', { className: m.state },
      el('div', {}, el('b', { textContent: m.name }), el('span', { className: 'pill', textContent: pill }), el('span', { className: 'state', textContent: state })),
      el('p', { className: 'code' }, 'Password: ', el('b', { textContent: m.code }), el('span', { className: 'state', textContent: `Used on ${m.phones} of ${m.most} phones` })),
      el('div', { className: 'ways' },
        el('button', { type: 'button', className: 'btn', textContent: 'Copy message', onclick: () => navigator.clipboard.writeText(note).then(() => vipSay(`Copied. Paste it to ${m.name}.`), () => vipSay(note)) }),
        renew(7), renew(30)),
      // Things needed only now and then, folded away so the main buttons stay clear.
      el('details', {}, el('summary', { textContent: 'More options' }), el('div', { className: 'ways' },
        m.phones ? el('button', { type: 'button', className: 'btn quiet', textContent: 'Reset phones', onclick: () => confirm(`Sign ${m.name} out on all ${m.phones} phones? They can then sign in again on up to ${m.most}.`) && vipApi(`/${m.id}/phones`, null, 'PUT', `${m.name} is signed out everywhere and can sign in on new phones.`) }) : '',
        el('button', { type: 'button', className: 'btn quiet', textContent: 'New password', onclick: () => { const c = prompt(`New password for ${m.name}. Leave empty and one is made for you. They will be signed out.`, ''); if (c !== null) vipApi(`/${m.id}/code`, { code: c }, 'PUT', `New password made for ${m.name}. Send it to them.`); } }),
        el('button', { type: 'button', className: 'btn quiet', textContent: 'Remove', onclick: () => confirm(`Remove ${m.name}? Their password stops working at once.`) && vipApi('/' + m.id, null, 'DELETE', `${m.name} can’t open VIP anymore.`) }))));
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
/* ---------- words on the page ---------- */
let wordsChanged = false;
const wsay = t => { $('#wsay').textContent = t; };
function drawWords(groups, parts, site) {
  $('#parts').replaceChildren(...Object.entries(parts).map(([k, t]) => el('label', { className: 'tick' }, el('input', { type: 'checkbox', name: 'part', value: k, checked: !site.hide?.includes(k) }), el('span', { textContent: t }))));
  $('#texts').replaceChildren(...Object.entries(groups).map(([group, list], i) => el('details', { open: i === 0 }, el('summary', { textContent: group }),
    ...Object.entries(list).map(([k, [label, original]]) => {
      const box = el(original.length > 45 ? 'textarea' : 'input', { id: 'w-' + k, name: k, value: site.texts?.[k] || original, placeholder: original, maxLength: 600, ...(original.length > 45 && { rows: Math.min(4, Math.ceil(original.length / 45)) }) });
      const back = el('button', { type: 'button', className: 'original', textContent: 'Use the original', onclick: () => { box.value = original; changedWords(); } });
      return el('div', { className: 'word' }, el('label', { htmlFor: 'w-' + k, textContent: label }), box, back);
    }))));
}
const changedWords = () => { wordsChanged = true; wsay('Not saved yet'); };
$('#words').oninput = changedWords;
$('#wsave').onclick = async () => {
  wsay('Saving…');
  const texts = Object.fromEntries([...document.querySelectorAll('#texts [name]')].map(b => [b.name, b.value]));
  const hide = [...document.querySelectorAll('[name=part]')].filter(b => !b.checked).map(b => b.value);
  try { await api('words', { method: 'PUT', body: JSON.stringify({ texts, hide }), headers: { 'Content-Type': 'application/json' } }); wordsChanged = false; wsay('Saved. Your page shows the new words now.'); }
  catch (e) { wsay(e.message); }
};

/* ---------- my day ---------- */
let planChanged = false;
const psay = t => { $('#psay').textContent = t; };
const KIND = { free: 'Free for calls', booked: 'Booked', private: 'Personal' };
const dayOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function blockRow(b = { from: '', to: '', kind: 'free', note: '' }) {
  const kind = el('select', { ariaLabel: 'What it is' }, ...Object.entries(KIND).map(([k, t]) => el('option', { value: k, textContent: t, selected: k === b.kind })));
  const li = el('li', { className: b.kind },
    el('div', { className: 'times' }, el('input', { type: 'time', value: b.from, ariaLabel: 'From', required: true }), el('span', { textContent: '–' }), el('input', { type: 'time', value: b.to, ariaLabel: 'To', required: true })),
    kind, el('input', { className: 'note', value: b.note, maxLength: 200, placeholder: 'Note, only you see it (who, price…)', ariaLabel: 'Note' }),
    el('button', { type: 'button', className: 'x', textContent: '×', ariaLabel: 'Remove this time', onclick: () => { li.remove(); planEdit(); } }));
  kind.onchange = () => { li.className = kind.value; };
  return li;
}
const planEdit = () => { planChanged = true; psay('Not saved yet'); if (!$('#blocks').children.length) $('#blocks').append(el('li', { className: 'none', textContent: 'Nothing planned for this day yet.' })); };
async function loadDay() {
  if (planChanged && !confirm('This day has changes that aren’t saved. Leave them?')) return;
  psay('');
  try {
    const { blocks } = await api('plan?day=' + $('#pday').value);
    $('#blocks').replaceChildren(...blocks.map(blockRow)); planChanged = false;
    if (!blocks.length) $('#blocks').append(el('li', { className: 'none', textContent: 'Nothing planned for this day yet.' }));
  } catch (e) { psay(e.message); }
}
const shift = n => { const d = new Date($('#pday').value + 'T12:00'); d.setDate(d.getDate() + n); $('#pday').value = dayOf(d); loadDay(); };
$('#pday').value = dayOf(new Date());
$('#pday').onchange = loadDay; $('#pprev').onclick = () => shift(-1); $('#pnext').onclick = () => shift(1);
$('#blocks').oninput = planEdit; $('#blocks').onchange = planEdit;
$('#padd').onclick = () => {
  $('#blocks .none')?.remove();
  // A new time starts where the last one ended and lasts an hour, but never past midnight.
  let from = [...$('#blocks').children].at(-1)?.querySelectorAll('input[type=time]')[1]?.value || '';
  if (from >= '23:59') from = '';
  const to = from ? (+from.slice(0, 2) >= 23 ? '23:59' : `${String(+from.slice(0, 2) + 1).padStart(2, '0')}${from.slice(2)}`) : '';
  const row = blockRow({ from, to, kind: 'free', note: '' }); $('#blocks').append(row); row.querySelector('input').focus(); planEdit();
};
$('#psave').onclick = async () => {
  const blocks = [...document.querySelectorAll('#blocks li:not(.none)')].map(li => { const [from, to] = li.querySelectorAll('input[type=time]'); return { from: from.value, to: to.value, kind: li.querySelector('select').value, note: li.querySelector('.note').value }; });
  psay('Saving…');
  try {
    const r = await api('plan?day=' + $('#pday').value, { method: 'PUT', body: JSON.stringify({ blocks, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }), headers: { 'Content-Type': 'application/json' } });
    $('#blocks').replaceChildren(...r.blocks.map(blockRow)); planChanged = false; planEdit(); planChanged = false;
    psay(r.blocks.some(b => b.kind === 'free') ? 'Saved. Your free times show on your page.' : 'Saved.');
  } catch (e) { psay(e.message); }
};
loadDay();

/* ---------- the look ---------- */
let lookChanged = false, looks;
const lsay = t => { $('#lsay').textContent = t; };
const lookChange = () => { lookChanged = true; lsay('Not saved yet'); drawSample(); };
function drawSample() {
  const f = looks.fonts[$('#heading').value], b = looks.bodyFonts[$('#bodyFont').value];
  Object.assign($('#sample b').style, { fontFamily: f[1], fontWeight: f[2] }); $('#sample').style.fontFamily = b[1];
}
function drawOrder(order) {
  $('#order').replaceChildren(...order.map((k, i) => el('li', {}, el('span', { textContent: looks.sections[k][0] }),
    el('button', { type: 'button', textContent: '↑', ariaLabel: `Move ${looks.sections[k][0]} up`, disabled: !i, onclick: () => move(i, -1) }),
    el('button', { type: 'button', textContent: '↓', ariaLabel: `Move ${looks.sections[k][0]} down`, disabled: i === order.length - 1, onclick: () => move(i, 1) }))));
  document.querySelectorAll('#order li').forEach((li, i) => { li.dataset.key = order[i]; });
}
const orderNow = () => [...document.querySelectorAll('#order li')].map(li => li.dataset.key);
function move(i, d) { const o = orderNow(); [o[i], o[i + d]] = [o[i + d], o[i]]; drawOrder(o); lookChange(); document.querySelectorAll('#order li')[i + d].querySelector(`button:nth-of-type(${d < 0 ? 1 : 2})`)?.focus(); }
function drawLook(l) {
  const { look } = looks;
  $('#themes').replaceChildren(...Object.entries(looks.themes).map(([k, [name, c]]) => el('label', { className: 'theme' },
    el('input', { type: 'radio', name: 'theme', value: k, checked: k === look.theme, onchange: lookChange }),
    el('span', { className: 'swatch' }, ...[c.night, c.plum, c.fire, c.cream, c.gold].map(x => { const i = el('i'); i.style.background = x; return i; })),
    el('span', { textContent: name }))));
  $('#heading').replaceChildren(...Object.entries(looks.fonts).map(([k, [name]]) => el('option', { value: k, textContent: name, selected: k === look.heading })));
  $('#bodyFont').replaceChildren(...Object.entries(looks.bodyFonts).map(([k, [name]]) => el('option', { value: k, textContent: name, selected: k === look.body })));
  $('#ownColour').checked = !!look.accent; $('#accent').hidden = !look.accent; if (look.accent) $('#accent').value = look.accent;
  drawOrder(look.order); drawSample();
}
$('#ownColour').onchange = () => { $('#accent').hidden = !$('#ownColour').checked; lookChange(); };
$('#accent').oninput = $('#heading').onchange = $('#bodyFont').onchange = lookChange;
$('#lsave').onclick = async () => {
  lsay('Saving…');
  const look = { theme: $('[name=theme]:checked')?.value, accent: $('#ownColour').checked ? $('#accent').value : '', heading: $('#heading').value, body: $('#bodyFont').value, order: orderNow() };
  try { looks.look = await api('look', { method: 'PUT', body: JSON.stringify(look), headers: { 'Content-Type': 'application/json' } }); lookChanged = false; lsay('Saved. Open your page to see the new look.'); }
  catch (e) { lsay(e.message); }
};

/* ---------- preview: her page with what's on screen now, before saving ---------- */
// Sends everything on screen (nothing is saved), then shows the page as a visitor sees it.
let pPage = '/', pSize = 390;
const onScreen = () => {
  const d = {};
  if ($('#name').value) d.site = Object.fromEntries([...FIELDS.map(k => [k, $('#' + k).value]), ...TICKS.map(k => [k, $('#' + k).checked])]);
  if (document.querySelector('#texts [name]')) d.words = { texts: Object.fromEntries([...document.querySelectorAll('#texts [name]')].map(b => [b.name, b.value])), hide: [...document.querySelectorAll('[name=part]')].filter(b => !b.checked).map(b => b.value) };
  if (looks) d.look = { theme: $('[name=theme]:checked')?.value, accent: $('#ownColour').checked ? $('#accent').value : '', heading: $('#heading').value, body: $('#bodyFont').value, order: orderNow() };
  return d;
};
const NOTE = 'This is how visitors see your page, with changes you haven’t saved yet. Only you can see this. Save to show it to everyone.';
// The page is drawn at the real screen width, then shrunk to fit if the studio window is smaller.
function fitPreview() {
  const stage = $('.pstage'), screen = $('.pscreen'), f = $('#pframe');
  const scale = Math.min(1, (stage.clientWidth - 8) / pSize), h = stage.clientHeight / scale;
  f.style.width = pSize + 'px'; f.style.height = h + 'px'; f.style.transform = `scale(${scale})`;
  screen.style.width = pSize * scale + 'px'; screen.style.height = h * scale + 'px';
}
async function showPreview(page = pPage) {
  pPage = page;
  document.querySelectorAll('[data-page]').forEach(b => b.setAttribute('aria-pressed', b.dataset.page === pPage));
  if (!$('#preview').open) $('#preview').showModal();
  fitPreview();
  try {
    const { problems } = await api('draft', { method: 'PUT', body: JSON.stringify(onScreen()), headers: { 'Content-Type': 'application/json' } });
    $('#pnote').textContent = problems.length ? `Not in this preview yet, fix it first: ${problems.join(' ')}` : NOTE;
  } catch (e) { $('#pnote').textContent = e.message; }
  $('#pframe').src = pPage + '?t=' + Date.now();
}
document.querySelectorAll('.preview-open').forEach(b => b.onclick = () => showPreview(b.dataset.preview));
document.querySelectorAll('[data-page]').forEach(b => b.onclick = () => showPreview(b.dataset.page));
document.querySelectorAll('[data-size]').forEach(b => b.onclick = () => {
  pSize = +b.dataset.size;
  document.querySelectorAll('[data-size]').forEach(x => x.setAttribute('aria-pressed', x === b));
  fitPreview();
});
$('#pclose').onclick = () => $('#preview').close();
addEventListener('resize', () => $('#preview').open && fitPreview());

$('#out').onclick = async () => { try { await api('logout', { method: 'PUT' }); location.reload(); } catch (e) { say(e.message); } };
addEventListener('beforeunload', e => { if (changed || adding || wordsChanged || lookChanged || planChanged) e.preventDefault(); });
(async () => {
  try {
    const { site, media, days, words, parts, looks: l } = await api('site');
    looks = l; fill(site); drawMedia(media); drawWords(words, parts, site); drawLook();
    const waiting = (await api('inbox')).chats.filter(c => c.unread).length;
    if (waiting) $('#inbox').textContent = `Messages (${waiting} new)`;
    const sum = k => days.reduce((n, d) => n + (d[k] || 0), 0);
    $('#stats').replaceChildren(...[['Visitors', 'visitors'], ['Opened Telegram', 'telegram'], ['Copied Discord', 'discord']].map(([t, k]) => el('div', {}, el('dt', { textContent: t }), el('dd', { textContent: sum(k) }))));
  } catch (e) { say(e.message); }
})();
