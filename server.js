/*
  A one-page site for private video calls. Visitors confirm they are 18, then message on Telegram or Discord.
  The owner signs in at /studio to change the words, add photos, and publish or hide the site.
  Each photo or video is either free (on the page and in the gallery) or VIP (only at /vip, for people she gives a VIP password to, for 7 or 30 days).

  Settings, from .env on this computer or Environment on the host:
    MONGODB_URI      the owner's own Atlas link
    OWNER_PASSWORD   opens /studio, 10 characters or more
*/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { MongoClient, ObjectId, GridFSBucket } from 'mongodb';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch {}
const { MONGODB_URI, OWNER_PASSWORD = '', MONGODB_DB = 'callpage', PORT = 3000 } = process.env;
if (!/^mongodb(\+srv)?:/.test(MONGODB_URI || '')) { console.error('MONGODB_URI is missing. Add it to .env, or to Environment on the host.'); process.exit(1); }
if (OWNER_PASSWORD.length < 10) { console.error('OWNER_PASSWORD is missing or shorter than 10 characters.'); process.exit(1); }

const db = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 15000 }).db(MONGODB_DB);
const site = db.collection('site'), photos = db.collection('photos'), days = db.collection('days');
const chats = db.collection('chats'), messages = db.collection('messages'), vips = db.collection('vip');
const videos = new GridFSBucket(db, { bucketName: 'videos' }); // a video has the same id as its still picture in photos
const START = {
  name: 'Jaysica', headline: 'Let’s talk face to face.',
  about: 'Private one-to-one video calls. Send me a message, tell me when you’re free, and I’ll send you my price.',
  telegram: 'Magicjaysica', discord: 'jaysicasquirtz', discordLink: '', status: 'away', price: '',
  rules: 'Adults only.\nNo recording or screenshots.\nBe kind, or the call ends.',
  published: false, confirmed: false, chat: true,
};
const STATUS = { available: 'Available now', busy: 'On a call', away: 'Away, leave me a message' };
const MAX_PHOTO = 3 * 1024 * 1024, MAX_VIDEO = 50 * 1024 * 1024, MAX_ITEMS = 60, DAY = 864e5;
class Oops extends Error { constructor(status, text) { super(text); this.status = status; } }

/* ---------- small helpers ---------- */
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const VIEWS = Object.fromEntries(fs.readdirSync(path.join(ROOT, 'views')).map(f => [f.slice(0, -5), fs.readFileSync(path.join(ROOT, 'views', f), 'utf8')])); // restart after changing a page
const read = name => VIEWS[name];
const view = (name, words = {}) => read(name).replace('{{head}}', () => read('head')).replace('{{viewer}}', () => read('viewer')).replace(/\{\{(\w+)\}\}/g, (_, k) => words[k] ?? '');
const html = (res, status, text) => res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding', ...(res.gzip && { 'Content-Encoding': 'gzip' }) }).end(res.gzip ? zlib.gzipSync(text) : text);
const json = (res, data) => res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));
const go = (res, to, cookie) => res.writeHead(303, { Location: to, 'Cache-Control': 'no-store', ...(cookie && { 'Set-Cookie': cookie }) }).end();
const cookieOf = (req, name) => new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(req.headers.cookie || '')?.[1] || '';
const cookie = (req, name, value, age) => `${name}=${value}; Path=/; Max-Age=${Math.round(age * 86400)}; HttpOnly; SameSite=Lax${req.headers['x-forwarded-proto']?.startsWith('https') ? '; Secure' : ''}`;
async function body(req, max) {
  const parts = []; let n = 0;
  for await (const p of req) { if ((n += p.length) > max) throw new Oops(413, 'That is too big.'); parts.push(p); }
  return Buffer.concat(parts);
}
// Things every page needs are remembered for a few seconds, and forgotten the moment the owner changes them.
const kept = new Map();
function remember(key, load) {
  const k = kept.get(key);
  if (k?.until > Date.now()) return k.value;
  const value = load();
  kept.set(key, { value, until: Date.now() + 10e3 });
  value.catch(() => kept.delete(key));
  return value;
}
const settings = () => remember('site', async () => ({ ...START, ...await site.findOne({ _id: 'site' }, { projection: { _id: 0 } }) }));
const mediaList = () => remember('media', () => photos.find({ pending: { $ne: true } }, { projection: { video: 1, caption: 1, vip: 1, tiny: 1 } }).sort({ order: 1 }).map(p => ({ id: String(p._id), video: !!p.video, caption: p.caption || '', vip: !!p.vip, tiny: !!p.tiny })).toArray());
const free = list => list.filter(x => !x.vip), vipOnly = list => list.filter(x => x.vip);
const today = () => new Date().toISOString().slice(0, 10);
const count = what => days.updateOne({ _id: today() }, { $inc: { [what]: 1 } }, { upsert: true }).catch(e => console.error('Counting failed:', e.message));

/* ---------- the owner's sign-in ---------- */
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
const secret = hmac(MONGODB_URI, 'owner:' + OWNER_PASSWORD); // a new password signs every device out
const same = (a, b) => crypto.timingSafeEqual(hmac(secret, a), hmac(secret, b));
const sign = until => `${until}.${hmac(secret, String(until)).toString('base64url')}`;
const isOwner = req => { const t = cookieOf(req, 'owner'), until = t.split('.')[0]; return Number(until) > Date.now() && same(t, sign(until)); };
let misses = []; // counted for everyone together, because a visitor's address can be faked
async function signIn(req, res) {
  misses = misses.filter(t => t > Date.now() - 15 * 60e3);
  if (misses.length >= 30) return html(res, 429, view('login', { error: 'Too many tries. Please wait 15 minutes.' }));
  const typed = new URLSearchParams((await body(req, 4096)).toString()).get('password') || '';
  if (!same(typed, OWNER_PASSWORD)) { misses.push(Date.now()); return html(res, 401, view('login', { error: 'That password isn’t right.' })); }
  go(res, '/studio', cookie(req, 'owner', sign(Date.now() + 30 * DAY), 30));
}

/* ---------- VIP: people who paid get a password from the owner ---------- */
// A plan is 7 or 30 days. It starts the first time they sign in with their password. When it ends, she renews it after they pay again.
const PLANS = [7, 30], PHONES = 3; // one password works on up to 3 phones or browsers
const plain = s => String(s).toLowerCase().replace(/[\s-]/g, ''); // capitals, spaces and dashes don't matter when typing a password
const newCode = () => [...crypto.randomBytes(8)].map((x, i) => (i === 4 ? '-' : '') + 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[x % 31]).join('');
const memberMap = () => remember('vips', async () => new Map((await vips.find().toArray()).map(v => [v._id, v])));
const left = v => (v.ends?.getTime() || 0) - Date.now();
// The cookie names the person and the phone, and is signed with their password.
// A new password, resetting phones or removing them all sign them out.
const ticket = (v, phone) => `${v._id}.${phone}.${hmac(secret, `vip:${v._id}:${phone}:${plain(v.code)}`).toString('base64url')}`;
async function vipOf(req) {
  const t = cookieOf(req, 'vip'), [, id, phone] = /^([\w-]{12})\.([\w-]{11})\./.exec(t) || [], v = id && (await memberMap()).get(id);
  if (!v || !(v.phones || []).some(p => p.id === phone) || !same(t, ticket(v, phone))) return {};
  return left(v) > 0 ? { member: v, phone } : v.ends ? { ended: v, phone } : { phone, waiting: v };
}
const isVip = async req => !!(await vipOf(req)).member;
const memberList = async () => [...(await memberMap()).values()].sort((a, b) => b.at - a.at)
  .map(v => ({ id: v._id, name: v.name, code: v.code, days: v.days, at: v.at, ends: v.ends || null, seen: v.seen || '', phones: (v.phones || []).length, most: PHONES, state: !v.ends ? 'new' : left(v) > 0 ? 'on' : 'ended' }));
async function members(req, res, id, part) {
  let d = {};
  if (req.method !== 'GET' && req.method !== 'DELETE') { try { d = JSON.parse(String(await body(req, 2000)) || '{}'); } catch { throw new Oops(400, 'Not readable'); } }
  const plan = () => { if (!PLANS.includes(d.days)) throw new Oops(400, 'Please choose 7 or 30 days.'); return d.days; };
  // She can type a password, or leave it empty and get one made for her. Two people can't share one.
  const code = async () => {
    const c = String(d.code ?? '').trim() || newCode();
    if (plain(c).length < 6) throw new Oops(400, 'A password needs at least 6 letters or numbers.');
    if (c.length > 40) throw new Oops(400, 'That password is too long.');
    if ([...(await memberMap()).values()].some(v => v._id !== id && plain(v.code) === plain(c))) throw new Oops(400, 'Someone already has that password. Choose another.');
    return c;
  };
  const at = `${req.method} ${id ? 'one' : ''}${part ? '/' + part : ''}`;
  if (at === 'POST ') {
    const name = String(d.name ?? '').replace(/\s+/g, ' ').trim();
    if (!name) throw new Oops(400, 'Please write who this is for, so you know whose password it is.');
    if (name.length > 60) throw new Oops(400, 'That name is too long.');
    if (await vips.countDocuments() >= 500) throw new Oops(400, 'You have 500 VIP people. Remove some first.');
    await vips.insertOne({ _id: crypto.randomBytes(9).toString('base64url'), name, days: plan(), code: await code(), at: new Date() });
  } else if (at !== 'GET ') {
    const v = id && (await memberMap()).get(id);
    if (!v) throw new Oops(404, 'That person is gone. Reload the studio.');
    if (at === 'DELETE one') await vips.deleteOne({ _id: id });
    else if (at === 'PUT one/code') await vips.updateOne({ _id: id }, { $set: { code: await code(), phones: [] } });
    else if (at === 'PUT one/phones') await vips.updateOne({ _id: id }, { $set: { phones: [] } }); // e.g. they got a new phone
    else if (at === 'PUT one/renew') {
      const n = plan();
      // Still running: the new days are added to the end. Already over: the new days start when they next sign in.
      if (left(v) > 0) await vips.updateOne({ _id: id }, { $set: { days: n, ends: new Date(v.ends.getTime() + n * DAY) } });
      else await vips.updateOne({ _id: id }, { $set: { days: n }, $unset: { ends: '', start: '' } });
    } else throw new Oops(405, 'Not allowed');
  }
  kept.delete('vips');
  json(res, { members: await memberList() });
}
let vipMisses = []; // wrong VIP passwords, counted for everyone together
async function vipSignIn(req, res) {
  vipMisses = vipMisses.filter(t => t > Date.now() - 15 * 60e3);
  if (vipMisses.length >= 60) return vipPage(req, res, false, 'Too many tries. Please wait 15 minutes.');
  const typed = plain(new URLSearchParams((await body(req, 4096)).toString()).get('password') || '');
  let v = typed && [...(await memberMap()).values()].find(x => same(plain(x.code), typed));
  if (!v) { vipMisses.push(Date.now()); return vipPage(req, res, false, 'That password isn’t right. Check it, or message me for yours.'); }
  if (v.ends && left(v) <= 0) return vipPage(req, res, false, 'Your VIP time is over. Message me to renew, and you can use the same password again.');
  // This phone keeps its place if it signed in before. A new phone takes one of the 3 places, if one is free.
  const before = await vipOf(req);
  let phone = (before.member || before.ended || before.waiting)?._id === v._id ? before.phone : '';
  if (!phone) {
    phone = crypto.randomBytes(8).toString('base64url');
    const { modifiedCount } = await vips.updateOne({ _id: v._id, [`phones.${PHONES - 1}`]: { $exists: false } }, { $push: { phones: { id: phone, at: new Date() } } });
    if (!modifiedCount) return vipPage(req, res, false, `This password is already used on ${PHONES} phones. Sign out on one of them, or message me.`);
  }
  if (!v.ends) {
    const start = new Date();
    await vips.updateOne({ _id: v._id }, { $set: { start, ends: new Date(start.getTime() + v.days * DAY) } });
  }
  kept.delete('vips'); v = (await memberMap()).get(v._id);
  go(res, '/vip', cookie(req, 'vip', ticket(v, phone), left(v) / DAY));
}
const lock = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/></svg>';
// Only the picture is blurred. The description is shown to everyone, so they know what they'd get.
const locked = x => `<figure data-kind="${x.video ? 'video' : 'photo'}"><a class="locked" href="/vip" aria-label="VIP ${x.video ? 'video' : 'photo'}${x.caption ? ': ' + esc(x.caption) : ''}">${x.tiny ? `<img src="/photo/${x.id}?tiny" alt="" loading="lazy">` : ''}<span>${lock}VIP${x.video ? ' video' : ''}</span></a>${x.caption ? `<figcaption>${esc(x.caption)}</figcaption>` : ''}</figure>`;
const vipWord = list => { const v = list.filter(x => x.video).length, p = list.length - v; return [p && `${p} photo${p > 1 ? 's' : ''}`, v && `${v} video${v > 1 ? 's' : ''}`].filter(Boolean).join(' and '); };
const askVip = '<a class="btn" href="/go/telegram" target="_blank" rel="noopener">Ask me for VIP</a>';
// On the main page: real pictures for VIP members, blurred ones for everyone else.
const vipTeaser = (list, member, name) => list.length ? `<section class="vipzone"><div class="row"><h2>VIP</h2>${member ? `<a class="btn" href="/vip">See all ${list.length}</a>` : ''}</div>
  <p class="lead">${member ? `You’re in. ${vipWord(list)} just for VIP.` : `${vipWord(list)} only for VIP. Message me to get VIP, and once you’ve paid I’ll send you your password.`}</p>
  <div class="tiles">${list.slice(0, 4).map(x => member ? tile(x, name) : locked(x)).join('')}</div>
  ${member ? '' : `<div class="ways">${askVip}<a class="btn quiet" href="/vip">I have a password</a></div>`}</section>` : '';
const daysLeft = v => { const n = Math.ceil(left(v) / DAY); return n > 1 ? `${n} more days` : 'less than a day more'; };
async function vipPage(req, res, owner, error = '') {
  const [s, list] = await Promise.all([settings(), mediaList()]), name = esc(s.name), only = vipOnly(list);
  if (!s.published && !owner) return html(res, 200, view('soon'));
  if (cookieOf(req, 'adult') !== '1' && !owner) return html(res, 200, view('gate', { name, to: '?to=vip' }));
  const { member, ended } = owner ? {} : await vipOf(req);
  if (member) vips.updateOne({ _id: member._id, seen: { $ne: today() } }, { $set: { seen: today() } }).catch(() => {});
  if (!owner && !member) return html(res, error ? 401 : 200, view('vip', { name, note: '', title: 'VIP',
    body: `<p class="lead">${only.length ? vipWord(only) + ', only' : 'Only'} for VIP. Pay ${name} for 7 or 30 days, and she’ll send you a password. Your days start the first time you sign in.</p>
    <form class="vipin" method="post" action="/vip"><label for="password">Your VIP password</label><div class="write"><input id="password" name="password" autocomplete="current-password" autocapitalize="characters" required><button class="btn" type="submit">Open VIP</button></div>
    <p class="err" role="alert">${esc(error || (ended ? 'Your VIP time is over. Message me to renew, and you can use the same password again.' : ''))}</p></form>
    <div class="ways">${askVip}</div>
    <div class="tiles">${only.map(locked).join('')}</div>` }));
  html(res, 200, view('vip', { name, note: owner ? ownerNote(s) : '', title: 'VIP',
    body: `${owner ? '<p class="lead">Only you and people with a VIP password that’s still running can see this page. <a href="/studio#vip">Manage VIP people</a></p>'
      : `<div class="row"><p class="lead">Thank you for being VIP. Your VIP is open for ${daysLeft(member)}. Your password works on up to ${PHONES} phones. Sign out here to free this one.</p><form method="post" action="/vip/out"><button class="btn quiet" type="submit">Sign out</button></form></div>`}
    ${only.length ? '' : '<p class="none">New VIP photos and videos are coming soon.</p>'}
    <div class="tiles" id="tiles">${owner ? '<a class="add" href="/studio#photos"><span>+</span>Add VIP photos or videos</a>' : ''}${only.map(x => tile(x, name)).join('')}</div>` }));
}

/* ---------- the public page ---------- */
const tile = (x, name) => `<figure data-kind="${x.video ? 'video' : 'photo'}"><button type="button" data-src="/${x.video ? 'video' : 'photo'}/${x.id}" data-still="/photo/${x.id}"${x.video ? ' data-video' : ''} aria-label="${x.video ? 'Play video' : 'Open photo'}${x.caption ? ': ' + esc(x.caption) : ` of ${name}`}"><img src="/photo/${x.id}?small" alt="" loading="lazy" decoding="async">${x.video ? '<span class="play"></span>' : ''}</button>${x.caption ? `<figcaption>${esc(x.caption)}</figcaption>` : ''}</figure>`;
const ownerNote = s => `<p class="draft">${s.published ? 'Your page is open.' : 'Only you can see this page.'} <a href="/studio#photos">+ Add photos or videos</a> · <a href="/vip">VIP</a> · <a href="/inbox">Messages</a> · <a href="/studio">Studio</a></p>`;
async function home(req, res, owner) {
  const [s, all] = await Promise.all([settings(), mediaList()]), name = esc(s.name), list = free(all);
  if (!s.published && !owner) return html(res, 200, view('soon'));
  if (cookieOf(req, 'adult') !== '1' && !owner) return html(res, 200, view('gate', { name }));
  if (!owner && cookieOf(req, 'seen') !== today()) { res.setHeader('Set-Cookie', cookie(req, 'seen', today(), 1)); count('visitors'); }
  const shots = list.filter(x => !x.video).slice(0, 5), main = shots[0], peek = list.slice(0, 5);
  html(res, 200, view('home', {
    name, headline: esc(s.headline), about: esc(s.about), status: s.status, statusText: STATUS[s.status], telegram: esc(s.telegram), note: owner ? ownerNote(s) : '',
    ways: view('ways', { telegram: esc(s.telegram), discord: esc(s.discord), off: s.discord ? '' : 'hidden', chatOff: s.chat ? '' : 'hidden' }),
    slides: main ? shots.map((x, i) => i ? `<img data-later="/photo/${x.id}" alt="">` : `<img class="on" src="/photo/${x.id}" alt="${name}" fetchpriority="high">`).join('') : `<span class="initial" aria-hidden="true">${esc([...s.name][0])}</span>`,
    pause: shots.length > 1 ? '<button type="button" id="pause" aria-label="Pause photos"><i></i></button>' : '',
    mainCaption: main?.caption ? `<p class="cap">${esc(main.caption)}</p>` : '',
    price: s.price ? `<section class="price"><h2>Prices</h2><p>${esc(s.price)}</p></section>` : '',
    peek: peek.length ? `<section class="peek"><div class="row"><h2>My gallery</h2><a class="btn quiet" href="/gallery">See all ${list.length}</a></div><div class="tiles ${peek.length === 5 ? 'five' : ''}">${peek.map(x => tile(x, name)).join('')}</div></section>` : '',
    vip: vipTeaser(vipOnly(all), owner || await isVip(req), name),
    rules: s.rules.split('\n').filter(x => x.trim()).map(x => `<li>${esc(x.trim())}</li>`).join(''),
  }));
}
async function gallery(req, res, owner) {
  const [s, all] = await Promise.all([settings(), mediaList()]), name = esc(s.name), list = free(all), n = all.filter(x => x.video).length;
  if (!owner && (!s.published || cookieOf(req, 'adult') !== '1')) return go(res, '/');
  // The VIP part of the gallery: the real thing for people who paid, blurred pictures with their descriptions for everyone else.
  const only = vipOnly(all), member = owner || await isVip(req);
  html(res, 200, view('gallery', {
    name, note: owner ? ownerNote(s) : '', tiles: list.map(x => tile(x, name)).join(''),
    vip: only.length ? `<a class="btn quiet" href="#vip">${lock}VIP ${only.length}</a>` : '',
    vipsection: only.length || owner ? `<section class="vipzone" id="vip"><div class="row"><h2>${lock} VIP</h2></div>
      <p class="lead">${owner ? 'Only you and people whose VIP password is still running see these.' : member ? 'You’re VIP, so these are yours to see. Please keep them to yourself.' : `${vipWord(only)} only for VIP. Message me to get VIP, and once you’ve paid I’ll send you your password.`}</p>
      ${member ? '' : `<div class="ways">${askVip}<a class="btn quiet" href="/vip">I have a password</a></div>`}
      <div class="tiles">${owner ? '<a class="add" href="/studio#photos"><span>+</span>Add VIP photos or videos</a>' : ''}${only.map(x => member ? tile(x, name) : locked(x)).join('')}</div></section>` : '',
    add: owner ? '<a class="add" href="/studio#photos"><span>+</span>Add photos or videos</a>' : '',
    filters: n && n < all.length ? `<div class="filters" role="group" aria-label="Show"><button type="button" data-show="" aria-pressed="true">All ${all.length}</button><button type="button" data-show="photo" aria-pressed="false">Photos ${all.length - n}</button><button type="button" data-show="video" aria-pressed="false">Videos ${n}</button></div>` : '',
    empty: all.length || owner ? '' : '<p class="none">New photos and videos are coming soon.</p>',
  }));
}

/* ---------- the owner's changes ---------- */
async function saveSite(req, res) {
  let d;
  try { d = JSON.parse(await body(req, 50000)); } catch { throw new Oops(400, 'Not readable'); }
  const text = (k, max) => { const v = String(d?.[k] ?? '').trim(); if (v.length > max) throw new Oops(400, `The ${k} is too long.`); return v; };
  const set = { name: text('name', 40), headline: text('headline', 90), about: text('about', 600), price: text('price', 600), rules: text('rules', 800) };
  set.telegram = text('telegram', 100).replace(/^(https?:\/\/)?(t\.me\/|telegram\.me\/)?@?/i, '').replace(/\/$/, '');
  set.discord = text('discord', 100).replace(/^@/, '');
  const link = text('discordLink', 200), found = /^(?:https?:\/\/)?(?:www\.)?(?:discord\.gg\/|discord\.com\/invite\/)([\w-]{2,60})\/?$/i.exec(link), user = /^(?:(?:https?:\/\/)?(?:www\.)?discord\.com\/users\/)?(\d{17,20})\/?$/i.exec(link);
  if (link && !found && !user) throw new Oops(400, 'That Discord link doesn’t look right. Use an invite link or your user ID.');
  set.discordLink = found ? 'https://discord.gg/' + found[1] : user ? 'https://discord.com/users/' + user[1] : '';
  if (!set.name) throw new Oops(400, 'Please add a name.');
  if (!/^[a-z]\w{3,31}$/i.test(set.telegram)) throw new Oops(400, 'That Telegram username doesn’t look right.');
  if (set.discord && !/^[\w.]{2,32}$/.test(set.discord)) throw new Oops(400, 'That Discord username doesn’t look right.');
  if (!Object.hasOwn(STATUS, d.status)) throw new Oops(400, 'Please choose a status.');
  set.status = d.status; set.confirmed = d.confirmed === true; set.published = d.published === true; set.chat = d.chat === true;
  if (set.published && !set.confirmed) throw new Oops(400, 'Please tick the confirmation before you publish.');
  if (set.confirmed && !(await settings()).confirmed) set.confirmedAt = new Date();
  await site.updateOne({ _id: 'site' }, { $set: set }, { upsert: true });
  kept.delete('site');
  json(res, set);
}
const small = new Map(); // the little pictures visitors see most, kept ready
// Every photo arrives here. A video sends its still picture first, and stays hidden until the video itself is in.
async function addMedia(req, res, video, vip) {
  if (!(await settings()).confirmed) throw new Oops(400, 'First tick the 18+ confirmation under “Open or hide your page” and save.');
  for (const x of await photos.find({ pending: true, order: { $lt: Date.now() - DAY } }, { projection: { _id: 1 } }).toArray()) await remove(x._id);
  if (await photos.countDocuments() >= MAX_ITEMS) throw new Oops(400, `You can have up to ${MAX_ITEMS} photos and videos. Delete one first.`);
  const data = await body(req, MAX_PHOTO);
  if (data.length < 3 || data.readUIntBE(0, 3) !== 0xffd8ff) throw new Oops(400, 'That isn’t a photo.');
  const { insertedId } = await photos.insertOne({ data, order: Date.now(), ...(video && { pending: true }), ...(vip && { vip: true }) });
  kept.delete('media');
  json(res, { id: String(insertedId) });
}
async function remove(_id) {
  await photos.deleteOne({ _id });
  small.delete(String(_id)); kept.delete('media');
  await db.collection('videos.files').deleteOne({ _id });
  await db.collection('videos.chunks').deleteMany({ files_id: _id });
}
async function addVideo(req, _id) {
  if (!await photos.findOne({ _id, pending: true }, { projection: { _id: 1 } })) throw new Oops(404, 'Not found');
  let n = 0;
  const limit = new Transform({ transform(p, _, next) {
    if (!n && p.length > 8 && p.toString('latin1', 4, 8) !== 'ftyp') return next(new Oops(400, 'Please use an MP4 or MOV video.'));
    (n += p.length) > MAX_VIDEO ? next(new Oops(413, 'That video is bigger than 50 MB.')) : next(null, p);
  } });
  try { await pipeline(req, limit, videos.openUploadStreamWithId(_id, 'video')); }
  catch (e) { await remove(_id).catch(() => {}); throw e; }
  await photos.updateOne({ _id }, { $set: { video: true }, $unset: { pending: '' } });
}
async function changeMedia(req, res, _id, part) {
  if (req.method === 'DELETE' && !part) await remove(_id);
  else if (req.method !== 'PUT' || !part) throw new Oops(405, 'Not allowed');
  else if (part === 'video') await addVideo(req, _id);
  else if (part === 'small' || part === 'tiny') {
    // "tiny" is a picture a few dots wide. Visitors without VIP see it blurred, so they know something is there.
    const data = await body(req, part === 'tiny' ? 8000 : 500000);
    if (data.length < 3 || data.readUIntBE(0, 3) !== 0xffd8ff) throw new Oops(400, 'That isn’t a photo.');
    await photos.updateOne({ _id }, { $set: { [part]: data } });
  }
  else if (part === 'vip' || part === 'free') await photos.updateOne({ _id }, { $set: { vip: part === 'vip' } });
  else if (part === 'caption') {
    const caption = (await body(req, 4096)).toString().trim();
    if (caption.length > 300) throw new Oops(400, 'That description is too long.');
    await photos.updateOne({ _id }, { $set: { caption } });
  } else {
    const first = await photos.findOne({}, { projection: { order: 1 }, sort: { order: 1 } });
    await photos.updateOne({ _id }, { $set: { order: (first?.order ?? 0) - 1 } });
  }
  kept.delete('media');
  json(res, { media: await mediaList() });
}

/* ---------- playing videos: phones ask for them in parts ---------- */
async function sendVideo(req, res, _id) {
  const f = await db.collection('videos.files').findOne({ _id });
  if (!f) throw new Oops(404, 'Not found');
  const h = { 'Content-Type': 'video/mp4', 'Cache-Control': 'private, max-age=3600', 'Accept-Ranges': 'bytes' };
  let from = 0, to = f.length, status = 200;
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (r && (r[1] || r[2])) {
    if (r[1]) { from = +r[1]; if (r[2]) to = Math.min(to, +r[2] + 1); } else from = Math.max(0, to - r[2]);
    if (from >= to) return res.writeHead(416, { 'Content-Range': `bytes */${f.length}` }).end();
    status = 206; h['Content-Range'] = `bytes ${from}-${to - 1}/${f.length}`;
  }
  res.writeHead(status, { ...h, 'Content-Length': to - from });
  if (req.method === 'HEAD') return res.end();
  await pipeline(pieces(f, from, to), res);
}
// Sends each small piece as it comes, with a few more on the way, so videos start quickly.
async function* pieces(f, from, to) {
  const size = f.chunkSize, last = Math.floor((to - 1) / size), ahead = [];
  const get = n => { const p = db.collection('videos.chunks').findOne({ files_id: f._id, n }); p.catch(() => {}); return p; };
  let next = Math.floor(from / size);
  for (let n = next; n <= last; n++) {
    while (ahead.length < 6 && next <= last) ahead.push(get(next++));
    const piece = await ahead.shift();
    if (!piece) throw new Error(`Part ${n} of a video is missing`);
    yield piece.data.buffer.subarray(Math.max(0, from - n * size), Math.min(piece.data.length(), to - n * size));
  }
}

/* ---------- chat ---------- */
// Each visitor gets a long random key in a cookie. Only a fingerprint of it is stored, so nobody can open a chat from the database alone.
const QUIET = 30; // days without a message before a chat is deleted
const chatId = req => { const k = cookieOf(req, 'chat'); return /^[\w-]{43}$/.test(k) ? crypto.createHash('sha256').update(k).digest('hex').slice(0, 32) : ''; };
const since = async (chat, after) => (await messages.find({ chat, ...(/^[0-9a-f]{24}$/.test(after) && { _id: { $gt: new ObjectId(after) } }) }).sort({ _id: -1 }).limit(300).toArray())
  .reverse().map(m => ({ id: String(m._id), her: m.her, text: m.text, at: m.at }));
async function words(req) {
  let d;
  try { d = JSON.parse(await body(req, 10000)); } catch { throw new Oops(400, 'Not readable'); }
  const text = String(d?.text ?? '').trim(), name = String(d?.name ?? '').replace(/\s+/g, ' ').trim();
  if (!text) throw new Oops(400, 'Please write something first.');
  if (text.length > 1000) throw new Oops(400, 'That message is too long.');
  return { text, name: name.slice(0, 40) };
}
const write = async (chat, her, text, change) => {
  const at = new Date();
  await messages.insertOne({ chat, her, text, at });
  await chats.updateOne({ _id: chat }, { ...change, $set: { ...change.$set, lastAt: at, last: text.slice(0, 80) } });
};
let started = []; // new chats in the last hour, so nobody can fill the inbox with a script
async function visitorChat(req, res, after) {
  const s = await settings();
  if (!s.published || !s.chat || cookieOf(req, 'adult') !== '1') throw new Oops(404, 'The chat isn’t open right now.');
  let id = chatId(req), c = id && await chats.findOne({ _id: id });
  if (req.method === 'GET') return json(res, { known: !!c, closed: !!c?.blocked, messages: c ? await since(id, after) : [] });
  if (req.method !== 'POST') throw new Oops(405, 'Not allowed');
  if (c?.blocked) throw new Oops(403, 'This chat is closed.');
  if (c?.waiting >= 20) throw new Oops(429, `Please wait for ${s.name} to reply.`);
  const { text, name } = await words(req);
  if (!c) {
    if (!name) throw new Oops(400, 'Please add a name or nickname.');
    started = started.filter(t => t > Date.now() - 36e5);
    if (started.length >= 60) throw new Oops(429, 'The chat is very busy. Please try Telegram or come back later.');
    started.push(Date.now());
    const key = crypto.randomBytes(32).toString('base64url');
    id = crypto.createHash('sha256').update(key).digest('hex').slice(0, 32);
    await chats.insertOne({ _id: id, name, unread: 0, waiting: 0, lastAt: new Date() });
    res.setHeader('Set-Cookie', cookie(req, 'chat', key, 180));
  }
  await write(id, false, text, { $inc: { unread: 1, waiting: 1 } });
  if (!c?.waiting) alertOwner(c?.name || name); // once, until she replies
  json(res, {});
}
async function inbox(req, res, id, part, after) {
  if (!id) return json(res, { chats: (await chats.find().sort({ lastAt: -1 }).limit(200).toArray()).map(c => ({ id: c._id, name: c.name, lastAt: c.lastAt, last: c.last || '', unread: c.unread, blocked: !!c.blocked })) });
  if (!await chats.findOne({ _id: id }, { projection: { _id: 1 } })) throw new Oops(404, 'That chat is gone.');
  const at = `${req.method} ${part || ''}`;
  if (at === 'GET ') {
    const list = await since(id, after);
    if (list.length) await chats.updateOne({ _id: id }, { $set: { unread: 0 } });
    return json(res, { messages: list });
  }
  if (at === 'POST ') await write(id, true, (await words(req)).text, { $set: { waiting: 0 } });
  else if (at === 'PUT block' || at === 'PUT unblock') await chats.updateOne({ _id: id }, { $set: { blocked: part === 'block' } });
  else if (at === 'DELETE ') { await chats.deleteOne({ _id: id }); await messages.deleteMany({ chat: id }); }
  else throw new Oops(405, 'Not allowed');
  json(res, {});
}
async function tidyChats() {
  await messages.createIndex({ chat: 1, _id: 1 });
  const old = await chats.find({ lastAt: { $lt: new Date(Date.now() - QUIET * DAY) } }, { projection: { _id: 1 } }).map(c => c._id).toArray();
  if (!old.length) return;
  await messages.deleteMany({ chat: { $in: old } }); await chats.deleteMany({ _id: { $in: old } });
}

/* ---------- alerts on the owner's phone, through her own Telegram bot ---------- */
const { TELEGRAM_API = 'https://api.telegram.org' } = process.env;
async function bot(token, what, data = {}) {
  let r;
  try { r = await (await fetch(`${TELEGRAM_API}/bot${token}/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: AbortSignal.timeout(10000) })).json(); }
  catch { throw new Oops(502, 'Telegram isn’t answering. Please try again.'); } // the address holds the token, so the real error isn't shown or logged
  if (!r.ok) throw new Oops(400, r.error_code === 401 || r.error_code === 404 ? 'Telegram doesn’t know that token. Copy it again from BotFather.' : 'Telegram said no. Please try again.');
  return r.result;
}
const alertSetup = () => site.findOne({ _id: 'alerts' });
async function alertOwner(name) {
  try {
    const a = await alertSetup();
    // The visitor chose this name, so anything that could turn into a link is taken out.
    if (a?.to) await bot(a.token, 'sendMessage', { chat_id: a.to, text: `💬 ${name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Someone'} is waiting for you in your chat.\n${a.site}/inbox`, link_preview_options: { is_disabled: true } });
  } catch (e) { console.error('Alert not sent:', e.message); }
}
async function alerts(req, res, part) {
  const a = await alertSetup(), at = req.method + part, state = x => json(res, { state: x?.to ? 'on' : x ? 'waiting' : 'off', bot: x?.bot, link: x && !x.to ? `https://t.me/${x.bot}?start=${x.code}` : undefined });
  if (at === 'GET') return state(a);
  if (at === 'DELETE') { await site.deleteOne({ _id: 'alerts' }); return state(null); }
  if (at === 'PUT') {
    const token = (await body(req, 500)).toString().trim();
    if (!/^\d{5,20}:[\w-]{30,60}$/.test(token)) throw new Oops(400, 'That doesn’t look like a bot token. It has numbers, then a colon, then letters.');
    const me = await bot(token, 'getMe'), host = req.headers.host || '';
    const next = { token, bot: me.username, code: crypto.randomBytes(12).toString('hex'), site: `${req.headers['x-forwarded-proto']?.startsWith('https') ? 'https' : 'http'}://${host}` };
    await site.replaceOne({ _id: 'alerts' }, next, { upsert: true });
    return state(next);
  }
  if (!a) throw new Oops(400, 'Please connect your bot first.');
  if (at === 'PUT/finish') {
    const hit = a.to ? null : (await bot(a.token, 'getUpdates')).find(u => u.message?.text === '/start ' + a.code && u.message.chat?.type === 'private');
    if (!a.to && !hit) throw new Oops(400, 'Not yet. Open your bot with the button, tap Start in Telegram, then come back here.');
    if (hit) { a.to = hit.message.chat.id; await site.updateOne({ _id: 'alerts' }, { $set: { to: a.to }, $unset: { code: '' } }); await bot(a.token, 'sendMessage', { chat_id: a.to, text: 'Alerts are on. I’ll message you here when someone writes on your page.' }); }
    return state(a);
  }
  if (at === 'PUT/test' && a.to) { await bot(a.token, 'sendMessage', { chat_id: a.to, text: 'This is a test. Your alerts are working.' }); return state(a); }
  throw new Oops(405, 'Not allowed');
}

/* ---------- who gets what ---------- */
const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const PUBLIC = new Map(fs.readdirSync(path.join(ROOT, 'public')).map(f => {
  const data = fs.readFileSync(path.join(ROOT, 'public', f)), font = f.endsWith('.woff2');
  return [f, { data, zip: font ? null : zlib.gzipSync(data, { level: 9 }), head: { 'Content-Type': TYPES[path.extname(f)], ETag: `"${crypto.createHash('sha256').update(data).digest('hex').slice(0, 16)}"`, Vary: 'Accept-Encoding', 'Cache-Control': font ? 'public, max-age=31536000, immutable' : 'no-cache' } }];
}));
async function route(req, res) {
  const { pathname: url, searchParams } = new URL(req.url, 'http://x'), after = searchParams.get('after') || '', owner = isOwner(req), at = `${req.method === 'HEAD' ? 'GET' : req.method} ${url}`;
  if (at === 'GET /') return home(req, res, owner);
  if (at === 'GET /gallery') return gallery(req, res, owner);
  if (at === 'POST /enter') return go(res, searchParams.get('to') === 'vip' ? '/vip' : '/', cookie(req, 'adult', '1', 30));
  if (at === 'GET /robots.txt') return res.writeHead(200, { 'Content-Type': 'text/plain' }).end('User-agent: *\nDisallow: /studio\nDisallow: /vip\n');
  if (at === 'GET /vip') return vipPage(req, res, owner);
  if (at === 'POST /vip') return vipSignIn(req, res);
  if (at === 'POST /vip/out') { // signing out frees this phone's place
    const { member, ended, waiting, phone } = await vipOf(req), v = member || ended || waiting;
    if (v) { await vips.updateOne({ _id: v._id }, { $pull: { phones: { id: phone } } }); kept.delete('vips'); }
    return go(res, '/vip', cookie(req, 'vip', '', 0));
  }
  if (at.startsWith('GET ') && PUBLIC.has(url.slice(1))) {
    const f = PUBLIC.get(url.slice(1)), zip = res.gzip && f.zip;
    if (req.headers['if-none-match']?.replace(/^W\//, '') === f.head.ETag) return res.writeHead(304, f.head).end();
    return res.writeHead(200, { ...f.head, ...(zip && { 'Content-Encoding': 'gzip' }) }).end(zip || f.data);
  }
  if (at === 'GET /go/telegram' || at === 'GET /go/discord') {
    const s = await settings(), app = url.slice(4);
    if (!s.published && !owner) throw new Oops(404, 'Not found');
    if (!owner) count(app);
    return go(res, app === 'telegram' ? 'https://t.me/' + s.telegram : s.discordLink || 'https://discord.com/app');
  }
  const [, kind, photo] = /^GET \/(photo|video)\/([0-9a-f]{24})$/.exec(at) || [];
  if (photo) {
    if (!owner && (cookieOf(req, 'adult') !== '1' || !(await settings()).published)) throw new Oops(404, 'Not found');
    const item = (await mediaList()).find(x => x.id === photo);
    if (kind === 'photo' && searchParams.has('tiny')) { // the blurred VIP preview, open to every adult visitor
      const t = item?.tiny && (await photos.findOne({ _id: new ObjectId(photo) }, { projection: { tiny: 1 } }))?.tiny?.buffer;
      if (!t) throw new Oops(404, 'Not found');
      return res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': t.length, 'Cache-Control': 'private, max-age=604800, immutable' }).end(t);
    }
    if (!owner && (!item || (item.vip && !await isVip(req)))) throw new Oops(404, 'Not found');
    if (kind === 'video') return sendVideo(req, res, new ObjectId(photo));
    const little = searchParams.has('small');
    let data = little && small.get(photo);
    if (!data) {
      const p = await photos.findOne({ _id: new ObjectId(photo) }, { projection: little ? { small: 1 } : { data: 1 } });
      data = (p?.small || p?.data || (p && (await photos.findOne({ _id: p._id }, { projection: { data: 1 } }))?.data))?.buffer;
      if (!data) throw new Oops(404, 'Not found');
      if (p.small) { if (small.size >= 120) small.delete(small.keys().next().value); small.set(photo, data); }
    }
    return res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': data.length, 'Cache-Control': 'private, max-age=604800, immutable' }).end(data);
  }
  if (at === 'GET /chat') {
    if (owner) return go(res, '/inbox');
    const s = await settings();
    if (!s.published || !s.chat || cookieOf(req, 'adult') !== '1') return go(res, '/');
    return html(res, 200, view('chat', { name: esc(s.name), status: s.status, statusText: STATUS[s.status] }));
  }
  if (url === '/api/chat') return visitorChat(req, res, after);
  if (at === 'GET /inbox') return owner ? html(res, 200, view('inbox')) : go(res, '/studio');
  if (at === 'POST /login') return signIn(req, res);
  if (at === 'GET /studio') return html(res, 200, view(owner ? 'studio' : 'login'));
  if (url.startsWith('/api/')) {
    if (!owner) throw new Oops(401, 'Please sign in again.');
    if (at === 'GET /api/site') return json(res, { site: await settings(), media: await mediaList(), days: await days.find().sort({ _id: -1 }).limit(30).toArray() });
    if (at === 'PUT /api/site') return saveSite(req, res);
    if (at === 'PUT /api/media') return addMedia(req, res, searchParams.has('video'), searchParams.has('vip'));
    const member = /^\/api\/vip(?:\/([\w-]{12})(?:\/(code|renew|phones))?)?$/.exec(url);
    if (member) return members(req, res, member[1], member[2]);
    if (at === 'PUT /api/logout') { res.setHeader('Set-Cookie', cookie(req, 'owner', '', 0)); return json(res, {}); }
    if (url === '/api/alerts' || url.startsWith('/api/alerts/')) return alerts(req, res, url.slice(11));
    const talk = /^\/api\/inbox(?:\/([0-9a-f]{32})(?:\/(block|unblock))?)?$/.exec(url);
    if (talk) return inbox(req, res, talk[1], talk[2], after);
    const [, id, part] = /^\/api\/media\/([0-9a-f]{24})(?:\/(video|small|tiny|vip|free|caption|first))?$/.exec(url) || [];
    if (id) return changeMedia(req, res, new ObjectId(id), part);
  }
  throw new Oops(404, 'Not found');
}
http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries({
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', Rating: 'RTA-5042-1996-1400-1577-RTA',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'",
  })) res.setHeader(k, v);
  res.gzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  try { await route(req, res); }
  catch (e) {
    if (res.headersSent || res.destroyed) return res.destroy(); // the visitor left, or a video stopped halfway
    if (/quota/i.test(e.message)) e = new Oops(507, 'Your storage is full. Delete a video or photo first.');
    if (!e.status) console.error(req.method, req.url, e.message);
    res.writeHead(e.status || 500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...(e.status === 413 && { Connection: 'close' }) }).end(e.status ? e.message : 'Something went wrong. Please try again.');
  }
}).listen(PORT, () => console.log(`Page: http://localhost:${PORT}   Studio: http://localhost:${PORT}/studio`));
const tidy = () => tidyChats().catch(e => console.error('Tidying chats failed:', e.message));
setInterval(tidy, DAY).unref();
db.command({ ping: 1 }).then(() => { console.log('Connected to MongoDB'); return tidy(); }, e => console.error('MongoDB is not answering:', e.message));
