import '/viewer.js';
// The All / Videos / Photos / VIP buttons. Each group filters the tiles in its own part of the page.
document.querySelectorAll('.filters').forEach(group => {
  const buttons = group.querySelectorAll('[data-show]'), part = group.closest('section, main');
  buttons.forEach(b => b.onclick = () => {
    const k = b.dataset.show;
    buttons.forEach(o => o.setAttribute('aria-pressed', o === b));
    part.querySelector('.tiles').classList.toggle('picked', !!k);
    part.querySelectorAll('.tiles figure').forEach(f => {
      f.hidden = !!k && (k === 'vip' ? !('vip' in f.dataset) : f.dataset.kind !== k);
      if (!f.hidden) { f.classList.remove('pop'); void f.offsetWidth; f.classList.add('pop'); }
    });
  });
});
