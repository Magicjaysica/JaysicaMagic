import { $, el, api, post, show, when, enterSends, keepLooking } from '/talk.js';
const box = $('#messages'), form = $('#send'), text = $('#text'), drafts = new Map();
let open = null, last = '', looking = false;
const say = t => { $('#say').textContent = t; };

async function look() {
  if (looking) return;
  looking = true;
  try {
    const id = open?.id;
    if (id) {
      const { messages } = await api(`inbox/${id}?after=${last}`);
      if (open?.id === id && messages.length) { show(box, messages, true); last = messages.at(-1).id; }
    }
    drawList((await api('inbox')).chats);
  } catch (e) { say(e.message); }
  looking = false;
}
function drawList(chats) {
  const n = chats.reduce((s, c) => s + (c.unread ? 1 : 0), 0), held = document.activeElement?.dataset?.chat;
  document.title = n ? `(${n}) Messages` : 'Messages';
  $('#none').hidden = chats.length > 0;
  $('#chats').replaceChildren(...chats.map(c => {
    const b = el('button', { type: 'button', className: c.unread ? 'new' : '', onclick: () => choose(c) },
      el('b', { textContent: c.name }), el('time', { textContent: when(c.lastAt) }),
      el('span', { textContent: c.blocked ? 'Blocked' : c.last }), c.unread ? el('i', { textContent: c.unread, ariaLabel: `${c.unread} new` }) : '');
    b.dataset.chat = c.id;
    if (open?.id === c.id) { b.setAttribute('aria-current', 'true'); open = c; header(); }
    return b;
  }));
  if (held) document.querySelector(`[data-chat="${held}"]`)?.focus({ preventScroll: true });
}
function header() {
  $('#with').textContent = open.name;
  $('#block').textContent = open.blocked ? 'Unblock' : 'Block';
}
async function choose(c) {
  if (open) drafts.set(open.id, text.value);
  open = c; last = ''; box.replaceChildren(); say('');
  text.value = drafts.get(c.id) || '';
  document.body.classList.add('talking'); $('#talk').hidden = false; header();
  while (looking) await new Promise(r => setTimeout(r, 50));
  await look(); box.scrollTop = box.scrollHeight;
  if (matchMedia('(pointer:fine)').matches) text.focus();
}
function close() { open = null; document.body.classList.remove('talking'); $('#talk').hidden = true; look(); }
form.onsubmit = async e => {
  e.preventDefault();
  const b = form.querySelector('button'), words = text.value.trim(), id = open?.id;
  if (!words || !id) return;
  b.disabled = true; say('');
  try { await api('inbox/' + id, post({ text: words })); drafts.delete(id); if (open?.id === id) { text.value = ''; box.scrollTop = box.scrollHeight; } await look(); }
  catch (x) { say(x.message); }
  b.disabled = false;
};
$('#back').onclick = close;
$('#block').onclick = async () => { try { await api(`inbox/${open.id}/${open.blocked ? 'unblock' : 'block'}`, { method: 'PUT' }); await look(); } catch (e) { say(e.message); } };
$('#delete').onclick = async () => {
  if (!confirm(`Delete the whole chat with ${open.name} for good?`)) return;
  try { await api('inbox/' + open.id, { method: 'DELETE' }); close(); } catch (e) { say(e.message); }
};
enterSends(text, form); look(); keepLooking(look);
