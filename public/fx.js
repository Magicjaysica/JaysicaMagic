// Little touches that make the pages feel alive. Nothing here is needed:
// if this file doesn't load, everything still shows and works.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;
const all = s => [...document.querySelectorAll(s)];

if (!calm && !document.body.classList.contains('studio')) {
  // Parts of the page rise into place as they scroll into view. Tiles in a row follow each other.
  const rising = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in'); rising.unobserve(e.target);
  }), { rootMargin: '0px 0px -6% 0px' });
  const rise = el => { el.classList.add('rise'); rising.observe(el); };
  // If the page jumps (a link, the End key, the browser putting you back where you were), anything passed is shown too.
  let queued = false;
  const catchUp = () => { queued = false; all('.rise:not(.in)').forEach(el => { if (el.getBoundingClientRect().top < innerHeight) { el.classList.add('in'); rising.unobserve(el); } }); };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(catchUp); } }, { passive: true });
  addEventListener('load', catchUp);
  all('main:not(.wall) > section:not(.hero)').forEach(rise);
  all('.wall .tiles > *').forEach((el, i) => { el.style.transitionDelay = `${(i % 4) * 70}ms`; rise(el); });

  // On a computer, her photo tilts a little towards the mouse.
  const hero = document.querySelector('.hero'), phone = document.querySelector('.phone');
  if (mouse && hero && phone) {
    hero.addEventListener('pointermove', e => {
      const r = phone.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      phone.style.setProperty('--ry', `${(x * 10).toFixed(2)}deg`); phone.style.setProperty('--rx', `${(-y * 8).toFixed(2)}deg`);
    });
    hero.addEventListener('pointerleave', () => { phone.style.setProperty('--ry', '0deg'); phone.style.setProperty('--rx', '0deg'); });
  }

  // A soft light follows the mouse over photos and videos.
  if (mouse) document.addEventListener('pointermove', e => {
    const b = e.target.closest?.('.tiles button');
    if (!b) return;
    const r = b.getBoundingClientRect();
    b.style.setProperty('--mx', `${e.clientX - r.left}px`); b.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });

  // Choosing Photos, Videos or VIP in the gallery: the ones shown pop back in.
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-show]')) return;
    requestAnimationFrame(() => all('.wall .tiles figure:not([hidden])').forEach((f, i) => {
      f.classList.remove('pop'); void f.offsetWidth; f.style.animationDelay = `${Math.min(i, 12) * 35}ms`; f.classList.add('pop');
    }));
  });
}

// The bar at the top gets a shadow once the page has moved.
const bar = document.querySelector('.strip');
if (bar) {
  const mark = () => bar.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', mark, { passive: true }); mark();
}
