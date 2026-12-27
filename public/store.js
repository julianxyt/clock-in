// The rules for shifts and the edit log. No screen or storage code here, so it can be tested alone.
import { MINUTE, floorMinute, toLocal, fromLocal } from './time.js';

export const MAX_SHIFT = 24 * 60 * MINUTE;
export const TITLE_MAX = 100;
export const emptyState = () => ({ name: '', nextId: 1, shifts: [], log: [] });

const fail = message => { throw new Error(message); };
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanReason = v => clean(v, 300) || fail('Enter a reason for changing the hours.');
const find = (state, id) => state.shifts.find(s => s.id === id && !s.removed) ?? fail('That shift no longer exists.');

export const openShift = state => state.shifts.find(s => s.end === null && !s.removed) ?? null;
export const minutes = s => s.end === null ? 0 : (s.end - s.start) / MINUTE;
export const shiftsBetween = (state, from, to) => state.shifts
  .filter(s => !s.removed && s.day >= from && s.day <= to).sort((a, b) => a.start - b.start);
export const isEdited = (state, id) => state.log.some(l => l.shiftId === id);

export function clockIn(state, { title, tz }, now) {
  if (openShift(state)) fail('You’re already clocked in.');
  const start = floorMinute(now);
  // Only possible if the phone's clock was moved back.
  if (state.shifts.some(s => !s.removed && s.end > start)) fail('Your last shift finishes later than now. Check your phone’s date and time.');
  state.shifts.push({ id: state.nextId++, title: clean(title, TITLE_MAX), start, end: null, tz, day: toLocal(start, tz).slice(0, 10) });
}
export function clockOut(state, now) {
  const s = openShift(state) ?? fail('You’re already clocked out.');
  const end = floorMinute(now);
  if (end < s.start) fail('This shift starts later than now. Check your phone’s date and time.');
  if (end - s.start > MAX_SHIFT) fail('This shift has run for over 24 hours. Set the time you finished instead.');
  s.end = end;
}
export function setTitle(state, id, title) { find(state, id).title = clean(title, TITLE_MAX); }

function checkTimes(state, input, tz, now, current) {
  // Keep the exact stored instant for a field that was left alone. This matters
  // for the hour that repeats when daylight saving ends.
  const read = (local, old) => old != null && toLocal(old, tz) === local ? old : fromLocal(local, tz);
  const start = read(input.start, current?.start) ?? fail('Enter a valid start time.');
  let end = null;
  if (input.end) end = read(input.end, current?.end) ?? fail('Enter a valid finish time.');
  else if (!current || current.end !== null) fail('Enter a finish time.');
  if (start === current?.start && end === current.end) return { start, end };
  if (start > now || (end ?? 0) > now) fail('Times can’t be in the future.');
  if (end !== null && end <= start) fail('The finish time must be after the start time.');
  if (end !== null && end - start > MAX_SHIFT) fail('A shift can’t be longer than 24 hours. Check the dates.');
  const clash = state.shifts.find(s => !s.removed && s.id !== current?.id && s.start < (end ?? Infinity) && (s.end ?? Infinity) > start);
  if (clash) fail(`This overlaps your shift that started ${toLocal(clash.start, clash.tz).replace('T', ' at ')}.`);
  return { start, end };
}
const times = s => s && { start: s.start, end: s.end };
const log = (state, now, shift, action, before, after, reason) =>
  state.log.push({ at: now, shiftId: shift.id, action, before: times(before), after: times(after), tz: shift.tz, reason });

export function addShift(state, input, tz, now) {
  const next = checkTimes(state, input, tz, now), reason = cleanReason(input.reason);
  const shift = { id: state.nextId++, title: clean(input.title, TITLE_MAX), ...next, tz, day: input.start.slice(0, 10) };
  state.shifts.push(shift);
  log(state, now, shift, 'added', null, next, reason);
}
// Titles can change freely. Changing the hours needs a reason and is logged.
export function editShift(state, id, input, now) {
  const s = find(state, id), next = checkTimes(state, input, s.tz, now, s);
  if (next.start !== s.start || next.end !== s.end) {
    log(state, now, s, 'changed', times(s), next, cleanReason(input.reason));
    Object.assign(s, next, { day: input.start.slice(0, 10) });
  }
  s.title = clean(input.title, TITLE_MAX);
}
export function removeShift(state, id, reason, now) {
  const s = find(state, id);
  log(state, now, s, 'removed', times(s), null, cleanReason(reason));
  s.removed = true;
}

// The file a worker sends in: one row per shift, with every edit written out beside it.
export function toCsv(state, from, to) {
  const cell = v => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheets running it as a formula
    return `"${s.replaceAll('"', '""')}"`;
  };
  const show = (ms, tz) => toLocal(ms, tz).replace('T', ' ');
  const range = (t, tz) => `${show(t.start, tz)} to ${t.end === null ? 'still going' : show(t.end, tz)}`;
  const describe = l => `${l.action[0].toUpperCase()}${l.action.slice(1)} on ${show(l.at, l.tz)}` +
    `${l.before ? `, was ${range(l.before, l.tz)}` : ''}${l.after ? `, now ${range(l.after, l.tz)}` : ''}. Reason: ${l.reason}`;
  const rows = state.shifts.filter(s => s.day >= from && s.day <= to).sort((a, b) => a.start - b.start).map(s => {
    const m = s.removed ? 0 : minutes(s);
    return [state.name, s.day, s.title, show(s.start, s.tz), s.end === null ? '' : show(s.end, s.tz), m, (m / 60).toFixed(2),
      s.removed ? 'Removed' : s.end === null ? 'Still clocked in' : 'Finished', s.tz,
      state.log.filter(l => l.shiftId === s.id).map(describe).join(' | ')];
  });
  return '﻿' + [['Worker', 'Date', 'Title', 'Start', 'Finish', 'Minutes', 'Hours', 'Status', 'Time zone', 'Edits'], ...rows]
    .map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
