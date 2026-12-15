import '/viewer.js';
const buttons = document.querySelectorAll('[data-show]');
buttons.forEach(b => b.onclick = () => {
  buttons.forEach(o => o.setAttribute('aria-pressed', o === b));
  document.querySelectorAll('.wall .tiles figure').forEach(f => f.hidden = !!b.dataset.show && f.dataset.kind !== b.dataset.show);
});
