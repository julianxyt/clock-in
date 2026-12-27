import { toLocal } from './time.js';
import * as store from './store.js';
import { read, change } from './storage.js';
import { canDictate, dictateInto, stopDictating, isDictating } from './dictate.js';

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app'), sheet = $('#sheet'), notice = $('#notice');
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

let state, view = 'home', week = 0, draft = '', noticeTimer, lastPunch = 0;

function say(message, bad = false) {
  notice.className = bad ? 'bad' : '';
  notice.textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.textContent = ''; }, bad ? 8000 : 4000);
}
async function save(fn) { state = await change(fn); render(); }
// Runs an action once, with the button disabled until it finishes.
const press = (button, fn) => button?.addEventListener('click', async () => {
  button.disabled = true;
  try { await fn(); } catch (e) { say(e.message, true); }
  button.disabled = false;
});
function onSubmit(form, fn) {
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const error = $('.error', form), action = e.submitter?.value;
    stopDictating();
    error.textContent = '';
    try { await fn(Object.fromEntries(new FormData(form)), action); } catch (x) { error.textContent = x.message; }
  });
}

// ---- dates. Local strings are wall-clock time, so they are formatted as UTC to stay untouched. ----
const iso = d => d.toISOString().slice(0, 10);
const fmt = (local, options) => new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...options }).format(new Date(local + (local.length === 10 ? 'T00:00Z' : 'Z')));
const time = local => fmt(local, { hour: 'numeric', minute: '2-digit' });
const day = local => fmt(local, { weekday: 'short', day: 'numeric', month: 'short' });
const hours = m => `${Math.floor(m / 60)} h ${m % 60} min`;
const place = tz => tz === zone() ? '' : `, ${esc(tz.split('/').pop().replaceAll('_', ' '))} time`;
function span({ start, end }, tz) {
  const a = toLocal(start, tz), z = end === null ? null : toLocal(end, tz);
  return `${day(a)}, ${time(a)}${!z ? ', still going' : ` to ${a.slice(0, 10) === z.slice(0, 10) ? '' : day(z) + ', '}${time(z)}`}`;
}
function weekDates() {
  const t = new Date(), d = new Date(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()));
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7 + week * 7);
  const end = new Date(d); end.setUTCDate(end.getUTCDate() + 6);
  return [iso(d), iso(end)];
}
// Show the week a shift belongs to, so one added for last week doesn't seem to vanish.
function goToWeekOf(date) {
  week = 0;
  week = Math.min(0, Math.floor((Date.parse(date) - Date.parse(weekDates()[0])) / (7 * 86400000)));
}
const weekName = () => week === 0 ? 'This week' : week === -1 ? 'Last week'
  : weekDates().map(d => fmt(d, { day: 'numeric', month: 'short' })).join(' to ');

// ---- the title box, with a mic where the phone supports it ----
const titleBox = (value, label, id = 'title') => `<div class="title"><label for="${id}">${label}</label>
  <div class="speak"><input id="${id}" name="title" maxlength="${store.TITLE_MAX}" autocomplete="off" enterkeyhint="done" value="${esc(value)}">
  ${canDictate ? `<button type="button" class="mic" aria-pressed="false" aria-label="Dictate the title"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>` : ''}</div>
  ${canDictate ? '' : '<p class="hint">To dictate, tap the mic on your keyboard.</p>'}</div>`;
function wireTitle(root, changed = () => {}) {
  const input = $('#title', root), mic = $('.mic', root);
  input.addEventListener('change', () => changed(input.value));
  if (mic) dictateInto(mic, input, { done: changed, problem: m => say(m, true) });
  return input;
}

const bar = () => `<nav class="bar"><div>
  <button data-view="home" ${view === 'home' ? 'aria-current="page"' : ''}>Clock</button>
  <button data-view="log" ${view === 'log' ? 'aria-current="page"' : ''}>Edit log</button></div></nav>`;
function wireBar() {
  app.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => { view = b.dataset.view; render(); }; });
}
function shiftRow(s) {
  const a = toLocal(s.start, s.tz), z = s.end === null ? null : toLocal(s.end, s.tz);
  return `<li><button class="row" data-shift="${s.id}">
    <strong>${day(a)}</strong><span class="amount">${z ? hours(store.minutes(s)) : '<span class="on-now">On now</span>'}</span>
    ${s.title ? `<span class="what">${esc(s.title)}</span>` : ''}
    <span class="sub">${time(a)}${z ? ` to ${z.slice(0, 10) === s.day ? '' : day(z) + ', '}${time(z)}` : ''}${place(s.tz)}</span>
    <span class="tag">${store.isEdited(state, s.id) ? 'Edited' : ''}</span></button></li>`;
}

// ---- clock ----
// In a browser tab the hours are easier to lose, and on iPhone the home screen app can't see them.
const installed = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches || !matchMedia('(pointer: coarse)').matches;
const INSTALL = `<div class="install"><h2>Add this to your home screen before you clock in</h2>
  <p>${/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? 'In Safari, tap Share, then Add to Home Screen.' : 'In Chrome, open the menu, then tap Add to Home screen.'}
  Always open it from there, or your hours could be lost.</p></div>`;
function drawElapsed() {
  const el = $('.elapsed', app), open = state && store.openShift(state);
  if (!el || !open) return;
  const m = Math.max(0, Math.floor((Date.now() - open.start) / 60000));
  el.innerHTML = `${Math.floor(m / 60)}<small>h</small>${m % 60}<small>min</small>`;
}
function clock() {
  const open = store.openShift(state), [from, to] = weekDates(), shifts = store.shiftsBetween(state, from, to);
  const start = open && toLocal(open.start, open.tz);
  app.innerHTML = `${bar()}
    <section class="punch ${open ? 'on' : ''}"><div>
      <h1>${open ? `On the clock since ${open.day === toLocal(Date.now(), open.tz).slice(0, 10) ? '' : day(start) + ', '}${time(start)}` : 'You’re off the clock'}</h1>
      ${open ? '<p class="elapsed"></p>' : ''}
      ${titleBox(open ? open.title : draft, open ? 'Shift title' : 'Title for this shift (optional)')}
      <button class="press">${open ? 'Clock out' : 'Clock in'}</button>
      ${open && Date.now() - open.start > 14 * 3600000 ? '<div class="forgot"><p>That’s a long shift. Did you forget to clock out?</p><button class="btn" data-forgot>Set the time I finished</button></div>' : ''}
    </div></section>
    <main>${installed() ? '' : INSTALL}<div class="week"><button data-week="-1" aria-label="Previous week">‹</button>
      <div><h2>${weekName()}</h2><p>${hours(shifts.reduce((t, s) => t + store.minutes(s), 0))}</p></div>
      <button data-week="1" aria-label="Next week" ${week === 0 ? 'disabled' : ''}>›</button></div>
      <ul class="rows">${shifts.map(shiftRow).join('') || '<li class="empty">No shifts this week. Clock in, or add one you missed.</li>'}</ul>
      ${shifts.length ? '<p class="hint">Tap a shift to change its title or hours.</p>' : ''}
      <div class="actions"><button class="btn main" data-send>Send these hours</button><button class="btn" data-add>Add a missed shift</button></div>
      <p class="hint">Hours are kept only on this phone. Send them each week so there’s a copy.</p></main>`;
  drawElapsed();
  wireBar();
  const input = wireTitle($('.punch', app), title => {
    if (!open) { draft = title; return; }
    change(s => store.setTitle(s, open.id, title)).then(s => {
      state = s;
      const row = $(`[data-shift="${open.id}"]`, app); // update the list without disturbing a tap in progress
      if (row) { row.parentElement.outerHTML = shiftRow(store.openShift(s) ?? open); wireRows(); }
    }).catch(e => say(e.message, true));
  });
  input.addEventListener('input', () => { if (!open) draft = input.value; });

  // The same spot now does the opposite, so ignore an impatient second tap.
  const punch = $('.press', app), wait = lastPunch + 2000 - Date.now();
  if (wait > 0) { punch.disabled = true; setTimeout(() => { punch.disabled = false; }, wait); }
  press(punch, async () => {
    const title = input.value, tz = zone(), now = Date.now();
    stopDictating();
    try {
      state = await change(s => {
        if (open) { store.setTitle(s, open.id, title); store.clockOut(s, now); } else store.clockIn(s, { title, tz }, now);
      });
    } catch (e) { state = await read(); render(); throw e; } // another tab may have punched; show the real state
    draft = ''; week = 0; lastPunch = Date.now();
    render();
    say(open ? 'Clocked out' : 'Clocked in');
    navigator.storage?.persist?.(); // ask the phone not to clear the hours when space is low
  });
  const go = n => () => { week = Math.min(0, week + n); render(); };
  $('[data-week="-1"]', app).onclick = go(-1);
  $('[data-week="1"]', app).onclick = go(1);
  $('[data-add]', app).onclick = () => edit(null);
  $('[data-send]', app).onclick = send;
  const forgot = $('[data-forgot]', app);
  if (forgot) forgot.onclick = () => edit(open);
  const wireRows = () => app.querySelectorAll('[data-shift]').forEach(b => {
    b.onclick = () => edit(state.shifts.find(s => s.id === Number(b.dataset.shift)));
  });
  wireRows();
}

function openSheet(html) {
  stopDictating();
  sheet.innerHTML = html;
  sheet.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => sheet.close(); });
  if (!sheet.open) sheet.showModal();
}
// The page behind has its own title box, so empty the sheet once it closes.
sheet.addEventListener('close', () => { stopDictating(); sheet.innerHTML = ''; });

function edit(s) {
  const tz = s?.tz ?? zone(), going = s && s.end === null;
  openSheet(`<form><h2>${s ? 'Change shift' : 'Add a missed shift'}</h2>
    ${titleBox(s?.title ?? '', 'Title', 'sheet-title')}
    <label>Started<input type="datetime-local" name="start" value="${s ? toLocal(s.start, tz) : ''}" required></label>
    <label>Finished<input type="datetime-local" name="end" value="${s && !going ? toLocal(s.end, tz) : ''}" ${going ? '' : 'required'}></label>
    ${going ? '<p class="hint">Leave this empty if you’re still working.</p>' : ''}
    ${tz === zone() ? '' : `<p class="hint">Times are in ${esc(tz.replaceAll('_', ' '))}, where you clocked in.</p>`}
    <label>${s ? 'Reason, if you change the hours' : 'Reason'}<textarea name="reason" rows="2" maxlength="300" ${s ? '' : 'required'}></textarea></label>
    <p class="hint">Changes to hours go in the edit log with the original times, and are included when you send your hours.</p>
    <p class="error" role="alert"></p>
    <div class="actions"><button class="btn main" value="save">${s ? 'Save shift' : 'Add shift'}</button>
      <button type="button" class="btn" data-close>Cancel</button>
      ${s ? '<button class="btn bad" value="remove" formnovalidate>Remove shift</button>' : ''}</div></form>`);
  const input = $('#sheet-title', sheet), mic = $('.mic', sheet);
  if (mic) dictateInto(mic, input, { done() {}, problem: m => { $('.error', sheet).textContent = m; } });
  onSubmit($('form', sheet), async (f, action) => {
    if (action === 'remove') {
      if (!f.reason.trim()) throw new Error('Enter a reason for removing this shift.');
      if (!confirm('Remove this shift from your hours? The edit log will keep a record of it.')) return;
      await save(x => store.removeShift(x, s.id, f.reason, Date.now()));
    } else if (s) await save(x => { store.editShift(x, s.id, f, Date.now()); goToWeekOf(f.start.slice(0, 10)); });
    else await save(x => { store.addShift(x, f, tz, Date.now()); goToWeekOf(f.start.slice(0, 10)); });
    sheet.close();
    say(action === 'remove' ? 'Shift removed' : s ? 'Shift saved' : 'Shift added');
  });
}

function send() {
  const [from, to] = weekDates();
  openSheet(`<form><h2>Send hours: ${weekName().toLowerCase()}</h2>
    <label>Your name<input name="name" maxlength="80" autocomplete="name" value="${esc(state.name)}" required></label>
    <p class="hint">This makes a spreadsheet of the week, including titles and every edit. Choose who gets it, such as your manager, by message or email.</p>
    <p class="error" role="alert"></p>
    <div class="actions"><button class="btn main">Send hours</button><button type="button" class="btn" data-close>Cancel</button></div></form>`);
  onSubmit($('form', sheet), async f => {
    const name = f.name.trim();
    if (!name) throw new Error('Enter your name.');
    const next = { ...state, name };
    const slug = name.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'worker';
    const file = new File([store.toCsv(next, from, to)], `hours-${slug}-${from}.csv`, { type: 'text/csv' });
    if (name !== state.name) await save(s => { s.name = name; });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: `Hours for ${name}, week of ${from}` }); }
      catch (e) { if (e.name === 'AbortError') return; throw new Error('Couldn’t open the share menu. Try again.'); }
      sheet.close();
    } else {
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      sheet.close();
      say('Hours saved to your downloads. Attach that file to a message.');
    }
  });
}

// ---- edit log ----
function editLog() {
  const entries = state.log.toReversed().map(l => {
    const title = state.shifts.find(s => s.id === l.shiftId)?.title;
    return `<li class="entry"><header><strong>You ${l.action} a shift</strong>
      <time>${new Date(l.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time></header>
      <dl>${title ? `<dt>Title</dt><dd>${esc(title)}</dd>` : ''}
      ${l.before ? `<div class="was"><dt>Before</dt><dd>${span(l.before, l.tz)}</dd></div>` : ''}
      ${l.after ? `<div class="now"><dt>After</dt><dd>${span(l.after, l.tz)}</dd></div>` : ''}
      ${l.tz === zone() ? '' : `<dt>Time zone</dt><dd>${esc(l.tz.replaceAll('_', ' '))}</dd>`}
      <dt>Reason</dt><dd>${esc(l.reason)}</dd></dl></li>`;
  });
  app.innerHTML = `${bar()}<main><ul class="rows">${entries.join('') || '<li class="empty">No edits yet. Any change to recorded hours will show here.</li>'}</ul></main>`;
  wireBar();
}

const render = () => { stopDictating(); return view === 'log' ? editLog() : clock(); };
async function start() {
  try { state = await read(); render(); }
  catch (e) {
    app.innerHTML = `<div class="door"><h1>Can’t open your hours</h1><p>${esc(e.message)}</p><button class="btn main">Try again</button></div>`;
    $('button', app).onclick = start;
  }
}
setInterval(drawElapsed, 5000);
// Phones keep the page alive in the background, so refresh when it comes back into view.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !state || sheet.open || isDictating() || document.activeElement?.id === 'title') return;
  start();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
