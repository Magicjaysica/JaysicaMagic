import '/gallery.js';
const $ = s => document.querySelector(s);
// Discord can't open a chat from a username alone, so the name is copied while Discord opens.
document.querySelectorAll('[data-discord]').forEach(a => a.addEventListener('click', () => {
  const name = a.dataset.discord, say = t => { a.closest('.ways').nextElementSibling.textContent = t; };
  navigator.clipboard.writeText(name).then(() => say(`Copied ${name}. In Discord, choose Add Friend and paste it.`), () => say(`In Discord, choose Add Friend and type ${name}.`));
}));
// The photos take turns inside the call. Later ones load only once the page is ready.
const slides = [...document.querySelectorAll('#call img')], pause = $('#pause');
if (pause) {
  let at = 0, going = !matchMedia('(prefers-reduced-motion:reduce)').matches;
  const mark = () => { pause.classList.toggle('stopped', !going); pause.setAttribute('aria-label', going ? 'Pause photos' : 'Play photos'); };
  const turn = async () => {
    if (!going || document.hidden) return;
    const next = (at + 1) % slides.length, x = slides[next];
    if (x.dataset.later) { x.src = x.dataset.later; delete x.dataset.later; }
    try { await x.decode(); } catch { return; }
    if (!going) return;
    slides[at].classList.remove('on'); x.classList.add('on'); at = next;
  };
  pause.onclick = () => { going = !going; mark(); turn(); };
  mark(); setInterval(turn, 4000);
}
// The button at the bottom waits until the main one is out of sight.
new IntersectionObserver(([e]) => $('.bar').classList.toggle('on', !e.isIntersecting)).observe($('.ways'));
