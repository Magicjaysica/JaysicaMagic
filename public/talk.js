// Shared by the visitor's chat and the owner's inbox.
export const $ = s => document.querySelector(s);
export const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
export async function api(url, options) {
  let r;
  try { r = await fetch('/api/' + url, options); } catch { throw new Error('No connection. Please try again.'); }
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}
export const post = data => ({ method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
export const when = t => { const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' }); };

// Adds messages to the list. "mine" says which side is on the right. Returns how many new ones came from the other person.
export function show(box, messages, mine) {
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  let theirs = 0;
  for (const m of messages) {
    if (document.getElementById('m-' + m.id)) continue;
    const own = m.her === mine;
    if (!own) theirs++;
    box.append(el('p', { id: 'm-' + m.id, className: own ? 'own' : '' }, m.text, el('time', { textContent: when(m.at) })));
  }
  if (atEnd) box.scrollTop = box.scrollHeight;
  return theirs;
}
// Enter sends on a computer, and Shift+Enter makes a new line. Phones keep Enter for new lines.
export function enterSends(box, form) {
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); form.requestSubmit(); } });
}
// Looks for news every few seconds while the page is on screen.
export function keepLooking(look, seconds = 4) {
  setInterval(() => document.hidden || look(), seconds * 1000);
  document.addEventListener('visibilitychange', () => document.hidden || look());
}
