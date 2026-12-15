import { $, api, post, show, enterSends, keepLooking } from '/talk.js';
const box = $('#messages'), form = $('#send'), text = $('#text'), title = document.title;
let last = '', looking = false, known = false, missed = 0;
const say = t => { $('#say').textContent = t; };

async function look() {
  if (looking) return;
  looking = true;
  try {
    const d = await api('chat?after=' + last);
    known = d.known;
    $('#who').hidden = known; $('#name').required = !known;
    $('#empty').hidden = known;
    if (d.messages.length) {
      const first = !last, n = show(box, d.messages, false);
      last = d.messages.at(-1).id;
      if (!first && n && document.hidden) missed += n;
    }
    if (d.closed) { form.hidden = true; say('This chat is closed.'); }
    document.title = missed ? `(${missed}) ${title}` : title;
  } catch (e) { say(e.message); }
  looking = false;
}
form.onsubmit = async e => {
  e.preventDefault();
  const b = form.querySelector('button'), words = text.value.trim();
  if (!words) return;
  b.disabled = true; say('');
  try { await api('chat', post({ text: words, name: $('#name').value })); text.value = ''; box.scrollTop = box.scrollHeight; await look(); }
  catch (x) { say(x.message); }
  b.disabled = false; text.focus();
};
addEventListener('focus', () => { missed = 0; document.title = title; });
enterSends(text, form); look(); keepLooking(look);
