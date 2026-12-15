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
  $('#bigcap').textContent = b.parentNode.querySelector('figcaption')?.textContent || '';
  $('#place').textContent = list.length > 1 ? `${at + 1} of ${list.length}` : '';
  $('#prev').hidden = $('#next').hidden = list.length < 2;
  ahead(at + 1); ahead(at - 1);
}
const step = d => { if (list.length > 1) { at = (at + d + list.length) % list.length; draw(); } };
document.addEventListener('click', e => {
  const b = e.target.closest('[data-src]');
  if (!b) return;
  list = [...b.closest('.tiles').querySelectorAll('figure:not([hidden]) [data-src]')]; at = list.indexOf(b);
  draw(); big.showModal();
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
