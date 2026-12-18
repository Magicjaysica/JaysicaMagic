// Opens photos and videos large. Arrow keys, the side buttons and swiping all move between them.
const $ = s => document.querySelector(s), big = $('#big'), show = $('#show');
let list = [], at = 0;
const ahead = i => { const b = list[(i + list.length) % list.length]; if (b) new Image().src = b.dataset.still; };
function draw() {
  const b = list[at], video = 'video' in b.dataset, x = document.createElement(video ? 'video' : 'img');
  if (video) Object.assign(x, { controls: true, autoplay: true, playsInline: true, poster: b.dataset.still });
  else x.alt = b.getAttribute('aria-label');
  x.src = b.dataset.src;
  show.replaceChildren(x);
  // Start it straight away. The click counts as permission for sound; if a browser still says no, it plays muted.
  if (video) x.play().catch(() => { x.muted = true; x.play().catch(() => {}); });
  $('#bigcap').textContent = b.parentNode.querySelector('figcaption')?.textContent || '';
  $('#place').textContent = list.length > 1 ? `${at + 1} of ${list.length}` : '';
  $('#prev').hidden = $('#next').hidden = list.length < 2;
  ahead(at + 1); ahead(at - 1);
}
const step = d => { if (list.length > 1) { at = (at + d + list.length) % list.length; draw(); } };
// A VIP one, for someone without VIP: ask them to join. On the VIP page the password box is right there.
const join = $('#join');
// The box has three steps: choose, type a password, or see how to get one.
const step2 = name => {
  join.querySelectorAll('[data-step]').forEach(x => { x.hidden = x.dataset.step !== name; });
  if (name === 'pass') $('#joinpw').focus();
};
join.querySelectorAll('[data-go]').forEach(b => b.onclick = () => step2(b.dataset.go));
$('#joinno').onclick = () => join.close();
join.onclick = e => { if (e.target === join) join.close(); };
document.addEventListener('click', e => {
  if (e.target.closest('[data-join]')) {
    const pw = document.getElementById('password');
    if (pw) { pw.scrollIntoView({ block: 'center', behavior: 'smooth' }); pw.focus({ preventScroll: true }); } else { step2('pick'); join.showModal(); }
    return;
  }
  const b = e.target.closest('[data-src]');
  if (!b) return;
  list = [...b.closest('.tiles').querySelectorAll('figure:not([hidden]) [data-src]')]; at = list.indexOf(b);
  big.showModal(); draw(); // open first, so the video starts on screen
});
$('#prev').onclick = () => step(-1);
$('#next').onclick = () => step(1);
$('#shut').onclick = () => big.close();
show.onclick = e => { if (e.target === show) big.close(); };
big.onclose = () => show.replaceChildren(); // stops the video
big.onkeydown = e => { if (e.target.tagName === 'VIDEO') return; if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); };
let x0 = null;
show.addEventListener('touchstart', e => { x0 = e.touches.length === 1 && e.target.tagName !== 'VIDEO' ? e.touches[0].clientX : null; }, { passive: true });
show.addEventListener('touchend', e => { if (x0 === null) return; const d = e.changedTouches[0].clientX - x0; if (Math.abs(d) > 50) step(d < 0 ? 1 : -1); x0 = null; });

// Video tiles play a trailer, the way video sites do: a few moments from across the video, about two and a half seconds each,
// with a bar along the bottom showing where it is. Videos people may watch play the real thing, without sound.
// Locked VIP videos fade slowly through their 6 pictures instead, so the video itself stays for members.
const STEP = 2600, clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const tag = (name, cls) => Object.assign(document.createElement(name), { className: cls });
function trailer(b) {
  if (b.trailer !== undefined) return b.trailer;
  const strip = b.querySelector('[data-frames]'), len = b.querySelector('.len');
  let real = 'video' in b.dataset, n = real ? 5 : strip ? 6 : 0, at = 0, timer, on = false, v, pics, ready;
  if (!n) return b.trailer = null;
  const bar = tag('span', 'segs'); b.append(bar);
  const draw = () => bar.replaceChildren(...Array.from({ length: n }, () => tag('i', '')));
  draw();
  const go = k => {
    at = k % n;
    [...bar.children].forEach((x, j) => { x.className = j < at ? 'done' : ''; });
    const now = bar.children[at]; void now.offsetWidth; now.className = 'now'; // starts its fill again
    if (v) v.currentTime = v.duration * (at + .25) / n;
    else pics.forEach((p, j) => p.classList.toggle('now', j === at));
  };
  const begin = () => { if (!on) return; clearInterval(timer); b.classList.add('trailing'); v?.play().catch(() => {}); go(0); timer = setInterval(() => go(at + 1), STEP); };
  // If the video itself can't be played here, the pictures still can.
  const toPictures = () => { v?.remove(); v = null; real = false; if (!strip) { stop(); bar.remove(); return b.trailer = null; } n = 6; draw(); ready = false; if (on) load(); };
  const load = () => {
    if (ready) return begin();
    if (real) {
      if (v) return;
      v = Object.assign(tag('video', 'clip'), { muted: true, playsInline: true, loop: true, preload: 'metadata', disablePictureInPicture: true });
      v.setAttribute('aria-hidden', 'true');
      const known = () => { if (len && !len.textContent) len.textContent = clock(v.duration); ready = true; v.currentTime = 0; begin(); };
      // Some videos don't say how long they are until the end is looked at, so it jumps there first.
      v.onloadedmetadata = () => { if (isFinite(v.duration) && v.duration) return known(); if (v.duration !== Infinity) return toPictures(); v.ondurationchange = () => { if (isFinite(v.duration)) { v.ondurationchange = null; known(); } }; v.currentTime = 1e9; };
      v.onplaying = v.ontimeupdate = v.onseeked = () => { if (on) v.classList.add('ready'); };
      v.onerror = toPictures;
      v.src = b.dataset.src; b.querySelector('img').after(v);
      return;
    }
    if (pics) return;
    pics = Array.from({ length: 6 }, (_, j) => { const p = tag('i', ''); p.style.backgroundPositionX = j * 20 + '%'; return p; });
    const img = new Image(); img.src = strip.dataset.frames;
    img.decode().then(() => { pics.forEach(p => { p.style.backgroundImage = `url("${strip.dataset.frames}")`; }); strip.replaceChildren(...pics); ready = true; begin(); }, () => {});
  };
  const stop = () => { on = false; clearInterval(timer); b.classList.remove('trailing'); if (v) { v.pause(); v.classList.remove('ready'); } };
  return b.trailer = { start() { on = true; load(); }, stop };
}
const play = (b, yes) => { const t = trailer(b); if (t) yes ? t.start() : t.stop(); };
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const all = [...document.querySelectorAll('.tiles [data-video], .tiles button:has([data-frames])')];
  // The big first tile of a gallery plays by itself while it's on screen.
  const lead = document.querySelector('.lead1:not(.picked) figure:first-of-type button');
  if (matchMedia('(hover: hover)').matches) {
    all.forEach(b => {
      let wait;
      b.addEventListener('mouseenter', () => { wait = setTimeout(() => play(b, true), 250); }); // not for a mouse just passing over
      b.addEventListener('mouseleave', () => { clearTimeout(wait); if (b !== lead || !b.seen) play(b, false); });
    });
    if (lead && all.includes(lead)) new IntersectionObserver(([e]) => { lead.seen = e.intersectionRatio > .5; play(lead, lead.seen); }, { threshold: [0, .5] }).observe(lead);
  } else {
    // On a phone, one at a time: the video tile nearest the middle of the screen.
    const seen = new Map(); let playing = null;
    const pick = () => {
      const mid = innerHeight / 2, best = [...seen.keys()].sort((a, b) => Math.abs(a.getBoundingClientRect().top + a.offsetHeight / 2 - mid) - Math.abs(b.getBoundingClientRect().top + b.offsetHeight / 2 - mid))[0] || null;
      if (best === playing) return;
      if (playing) play(playing, false);
      playing = best; if (best) play(best, true);
    };
    const o = new IntersectionObserver(es => { es.forEach(e => e.intersectionRatio > .6 ? seen.set(e.target, 1) : seen.delete(e.target)); pick(); }, { threshold: [0, .6, 1] });
    all.forEach(b => o.observe(b));
    let soon; addEventListener('scroll', () => { clearTimeout(soon); soon = setTimeout(pick, 150); }, { passive: true });
  }
  // Filters hide tiles; a hidden one stops.
  document.addEventListener('click', e => { if (e.target.closest('.filters')) setTimeout(() => all.forEach(b => { if (b.closest('figure').hidden) play(b, false); }), 0); });
  // Opening the big viewer stops the trailers underneath.
  new MutationObserver(() => { if (big.open) all.forEach(b => play(b, false)); }).observe(big, { attributes: true, attributeFilter: ['open'] });
}
