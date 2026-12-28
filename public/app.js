import { toLocal } from './time.js';
import * as store from './store.js';
import { read, change } from './storage.js';
import { canDictate, dictateInto, stopDictating, isDictating } from './dictate.js';

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app'), sheet = $('#sheet'), notice = $('#notice');
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

let state, showDays = 14, drawnDay = '', draft = '', noticeTimer, lastPunch = 0;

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
const today = () => toLocal(Date.now(), zone()).slice(0, 10);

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

function shiftRow(s) {
  const a = toLocal(s.start, s.tz), z = s.end === null ? null : toLocal(s.end, s.tz);
  return `<li><button class="row" data-shift="${s.id}">
    <strong>${esc(s.title) || 'Untitled shift'}</strong><span class="amount">${z ? hours(store.minutes(s)) : '<span class="on-now">On now</span>'}</span>
    <span class="sub">${time(a)}${z ? ` to ${z.slice(0, 10) === s.day ? '' : day(z) + ', '}${time(z)}` : ''}${place(s.tz)}</span>
    <span class="tag">${store.isEdited(state, s.id) ? 'Edited' : ''}</span></button></li>`;
}

// ---- clock ----
// In a browser tab the hours are easier to lose, and on iPhone the home screen app can't see them.
const installed = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches || !matchMedia('(pointer: coarse)').matches;
const INSTALL = `<div class="install"><h2>Add this to your home screen before you clock in</h2>
  <p>${/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? 'In Safari, tap Share, then Add to Home Screen.' : 'In Chrome, open the menu, then tap Add to Home screen.'}
  Always open it from there, or your hours could be lost.</p></div>`;
const big = m => `${Math.floor(m / 60)}<small>h</small>${m % 60}<small>min</small>`;
const FACE = `<svg class="face" viewBox="-60 -60 120 120" role="img" aria-label="Clock">
  <circle class="rim" r="56"/><circle class="worked" r="45" pathLength="720" stroke-dasharray="0 720"/>
  ${Array.from({ length: 12 }, (_, i) => `<path class="tick" d="M0 -${i % 3 ? 48 : 45}V-51" transform="rotate(${i * 30})"/>`).join('')}
  <path class="hour" d="M0 6V-25"/><path class="minute" d="M0 8V-38"/><path class="second" d="M0 10V-42"/><circle class="pin" r="3.5"/></svg>`;
function tick() {
  if (!state || !$('.face', app)) return;
  const now = Date.now(), local = toLocal(now, zone()), open = store.openShift(state);
  const past = l => (Number(l.slice(11, 13)) % 12) * 60 + Number(l.slice(14, 16)); // minutes round the dial
  const seconds = Math.floor(now / 1000) % 60, turn = (sel, deg) => $(sel, app).setAttribute('transform', `rotate(${deg})`);
  turn('.hour', past(local) / 2);
  turn('.minute', (past(local) % 60) * 6 + seconds / 10);
  turn('.second', seconds * 6);
  // The band round the dial is the shift you're on, from when you started until now.
  const length = open ? Math.min(720, Math.max(0, (now - open.start) / 60000)) : 0;
  $('.worked', app).setAttribute('stroke-dasharray', `${length} 720`);
  if (open) turn('.worked', past(toLocal(open.start, zone())) / 2 - 90);

  if (today() !== drawnDay) { if (!busy()) render(); return; } // midnight passed
  const days = store.days(state, now);
  const top = open && open.day !== drawnDay ? open.day : drawnDay; // still on last night's shift
  $('.total', app).innerHTML = big(days.find(d => d.day === top)?.minutes ?? 0);
  app.querySelectorAll('[data-day]').forEach(el => { el.textContent = hours(days.find(d => d.day === el.dataset.day)?.minutes ?? 0); });
}
function render() {
  stopDictating();
  drawnDay = today();
  const open = store.openShift(state), days = store.days(state, Date.now()), shown = days.slice(0, showDays);
  const start = open && toLocal(open.start, open.tz), overnight = open && open.day !== drawnDay;
  const yesterday = iso(new Date(Date.parse(drawnDay) - 86400000));
  const dayName = d => d === drawnDay ? 'Today' : d === yesterday ? 'Yesterday' : day(d);
  document.querySelector('meta[name="theme-color"]').content = open ? '#ffc913' : '#dbe4ea';
  app.innerHTML = `<section class="punch ${open ? 'on' : ''}"><div>
      <div class="now-panel"><div><h1>${overnight ? dayName(open.day) : 'Today'}</h1>
        <p>${open ? `On since ${overnight ? day(start) + ', ' : ''}${time(start)}` : 'Off the clock'}</p></div>${FACE}</div>
      <p class="total"></p>
      ${titleBox(open ? open.title : draft, open ? 'Shift title' : 'Title for this shift (optional)')}
      <button class="press">${open ? 'Clock out' : 'Clock in'}</button>
      ${open && Date.now() - open.start > 14 * 3600000 ? '<div class="forgot"><p>That’s a long shift. Did you forget to clock out?</p><button class="btn" data-forgot>Set the time I finished</button></div>' : ''}
    </div></section>
    <main>${installed() ? '' : INSTALL}
      ${shown.map(d => `<section class="day"><header><h2>${dayName(d.day)}</h2><p data-day="${d.day}"></p></header>
        <ul class="rows">${d.shifts.map(shiftRow).join('')}</ul></section>`).join('') || '<p class="rows empty">No shifts yet. Clock in, or add one you missed.</p>'}
      ${days.length > showDays ? '<button class="btn" data-older>Show older days</button>' : ''}
      ${days.length ? '<p class="hint">Tap a shift to change its title or hours.</p>' : ''}
      <div class="actions"><button class="btn" data-add>Add a missed shift</button></div>
      <footer><p class="hint">Hours are kept only on this phone. Clearing your browser’s data erases them, and private tabs don’t keep them.</p>
        <button class="link" data-log>See edit log${state.log.length ? ` (${state.log.length})` : ''}</button>
        ${state.shifts.length ? '<button class="link bad" data-clear>Clear everything</button>' : ''}</footer></main>`;
  tick();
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
    draft = ''; lastPunch = Date.now();
    render();
    say(open ? 'Clocked out' : 'Clocked in');
    navigator.storage?.persist?.(); // ask the phone not to clear the hours when space is low
  });
  const older = $('[data-older]', app);
  if (older) older.onclick = () => { showDays += 14; render(); };
  $('[data-log]', app).onclick = editLog;
  press($('[data-clear]', app), async () => {
    if (!confirm(`Clear every shift and the edit log from this phone?${open ? ' You’re on the clock, so this shift goes too.' : ''} This can’t be undone.`)) return;
    draft = ''; showDays = 14;
    await save(store.clearAll);
    scrollTo(0, 0);
    say('Everything cleared');
  });
  $('[data-add]', app).onclick = () => edit(null);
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

// Make sure the day just added or changed is in the list, however old it is.
function reveal(s, date) { showDays = Math.max(showDays, store.days(s, Date.now()).findIndex(d => d.day === date) + 1); }
function edit(s) {
  const tz = s?.tz ?? zone(), going = s && s.end === null;
  openSheet(`<form><h2>${s ? 'Change shift' : 'Add a missed shift'}</h2>
    ${titleBox(s?.title ?? '', 'Title', 'sheet-title')}
    <label>Started<input type="datetime-local" name="start" value="${s ? toLocal(s.start, tz) : ''}" required></label>
    <label>Finished<input type="datetime-local" name="end" value="${s && !going ? toLocal(s.end, tz) : ''}" ${going ? '' : 'required'}></label>
    ${going ? '<p class="hint">Leave this empty if you’re still working.</p>' : ''}
    ${tz === zone() ? '' : `<p class="hint">Times are in ${esc(tz.replaceAll('_', ' '))}, where you clocked in.</p>`}
    <label>${s ? 'Reason, if you change the hours' : 'Reason'}<textarea name="reason" rows="2" maxlength="300" ${s ? '' : 'required'}></textarea></label>
    <p class="hint">Changes to hours go in the edit log with the original times.</p>
    <p class="error" role="alert"></p>
    <div class="actions"><button class="btn main" value="save">${s ? 'Save shift' : 'Add shift'}</button>
      <button type="button" class="btn" data-close>Cancel</button>
      ${s ? '<button class="btn bad" value="remove" formnovalidate>Remove shift</button>' : ''}</div></form>`);
  const input = $('#sheet-title', sheet), mic = $('.mic', sheet);
  if (mic) dictateInto(mic, input, { done() {}, problem: m => { $('.error', sheet).textContent = m; } });
  onSubmit($('form', sheet), async (f, action) => {
    if (action === 'remove') {
      if (!confirm('Remove this shift from your hours? The edit log will keep a record of it.')) return;
      await save(x => store.removeShift(x, s.id, f.reason, Date.now()));
    } else if (s) await save(x => { store.editShift(x, s.id, f, Date.now()); reveal(x, f.start.slice(0, 10)); });
    else await save(x => { store.addShift(x, f, tz, Date.now()); reveal(x, f.start.slice(0, 10)); });
    sheet.close();
    say(action === 'remove' ? 'Shift removed' : s ? 'Shift saved' : 'Shift added');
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
  openSheet(`<div class="log"><header><h2>Edit log</h2><button class="btn" data-close autofocus>Close</button></header>
    <ul>${entries.join('') || '<li class="empty">No edits yet. Any change to recorded hours will show here.</li>'}</ul></div>`);
}

async function start() {
  try { state = await read(); render(); }
  catch (e) {
    app.innerHTML = `<div class="door"><h1>Can’t open your hours</h1><p>${esc(e.message)}</p><button class="btn main">Try again</button></div>`;
    $('button', app).onclick = start;
  }
}
const busy = () => sheet.open || isDictating() || document.activeElement?.id === 'title';
setInterval(tick, 1000);
// Phones keep the page alive in the background, so refresh when it comes back into view.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !state || busy()) return;
  start();
});
// Show a new version as soon as it has downloaded, unless something is being typed.
if ('serviceWorker' in navigator) {
  const updating = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating && !busy() && !draft) location.reload(); });
  navigator.serviceWorker.register('sw.js').then(r => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); });
  }).catch(() => {});
}
start();
