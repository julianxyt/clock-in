import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as store from '../public/store.js';
import { fromLocal, toLocal } from '../public/time.js';
import { fingerprint, stamped } from '../stamp.js';

const TZ = 'Australia/Sydney', at = s => fromLocal(s, TZ), MIN = 60000, HOUR = 60 * MIN;
const worked = (from, to) => { const s = store.emptyState(); store.clockIn(s, { title: 'Stocktake', tz: TZ }, at(from)); store.clockOut(s, at(to)); return s; };

test('clocking in and out records the minutes and title', () => {
  const s = worked('2026-12-21T09:00', '2026-12-21T17:25');
  assert.equal(store.minutes(s.shifts[0]), 505);
  assert.equal(s.shifts[0].title, 'Stocktake');
  assert.throws(() => store.clockOut(s, at('2026-12-21T18:00')), /already clocked out/);
  store.clockIn(s, { tz: TZ }, at('2026-12-21T18:00'));
  assert.throws(() => store.clockIn(s, { tz: TZ }, at('2026-12-21T18:01')), /already clocked in/);
});
test('hours need a reason and are logged; titles are free to change', () => {
  const s = worked('2026-12-21T09:00', '2026-12-21T17:00'), now = at('2026-12-22T09:00');
  const same = { start: '2026-12-21T09:00', end: '2026-12-21T17:00' };
  store.editShift(s, 1, { ...same, title: '  Night   fill ' }, now);
  assert.equal(s.shifts[0].title, 'Night fill');
  assert.equal(s.log.length, 0);
  const before = structuredClone(s);
  assert.throws(() => store.editShift(s, 1, { ...same, start: '2026-12-21T08:30', title: 'x' }, now), /reason/);
  assert.deepEqual(s, before);
  store.editShift(s, 1, { ...same, start: '2026-12-21T08:30', reason: 'Phone was flat' }, now);
  store.addShift(s, { start: '2026-12-20T10:00', end: '2026-12-20T12:00', reason: 'Forgot' }, TZ, now);
  store.removeShift(s, 1, 'Wrong day', now);
  assert.deepEqual(s.log.map(l => l.action), ['changed', 'added', 'removed']);
  assert.deepEqual(s.log[0].before, { start: at('2026-12-21T09:00'), end: at('2026-12-21T17:00') });
  assert.equal(store.shiftsBetween(s, '2026-12-21', '2026-12-27').length, 0);
});
test('impossible hours are rejected', () => {
  const s = worked('2026-12-22T09:00', '2026-12-22T17:00'), now = at('2026-12-23T12:00');
  const add = (start, end) => store.addShift(s, { start, end, reason: 'x' }, TZ, now);
  assert.throws(() => add('2026-12-22T16:00', '2026-12-22T18:00'), /overlaps/);
  assert.throws(() => add('2026-12-21T17:00', '2026-12-21T09:00'), /after the start/);
  assert.throws(() => add('2026-12-23T11:00', '2026-12-23T13:00'), /future/);
  assert.throws(() => add('2026-12-19T09:00', '2026-12-21T09:00'), /24 hours/);
  assert.throws(() => add('2026-12-21T09:00', ''), /finish time/);
  add('2026-12-22T17:00', '2026-12-22T18:00');
});
test('a phone clock that was moved back cannot create overlapping shifts', () => {
  const s = worked('2026-12-21T09:00', '2026-12-21T17:00');
  assert.throws(() => store.clockIn(s, { tz: TZ }, at('2026-12-21T12:00')), /date and time/);
  store.clockIn(s, { tz: TZ }, at('2026-12-21T18:00'));
  assert.throws(() => store.clockOut(s, at('2026-12-21T17:30')), /date and time/);
});
test('the spreadsheet shows titles, edits and removed shifts, and defuses formulas', () => {
  const s = worked('2026-12-21T09:00', '2026-12-21T10:30');
  s.name = 'Sam'; s.shifts[0].title = '=HYPERLINK("x")';
  store.removeShift(s, 1, 'Twice', at('2026-12-21T11:00'));
  const csv = store.toCsv(s, '2026-12-21', '2026-12-27');
  assert.match(csv, /"'=HYPERLINK\(""x""\)","2026-12-21 09:00","2026-12-21 10:30","0","0.00","Removed"/);
  assert.match(csv, /Removed on 2026-12-21 11:00, was 2026-12-21 09:00 to 2026-12-21 10:30. Reason: Twice/);
});
test('time zones and daylight saving', () => {
  assert.equal(at('2026-04-05T06:00') - at('2026-04-04T22:00'), 9 * HOUR);
  assert.equal(at('2026-10-04T06:00') - at('2026-10-03T22:00'), 7 * HOUR);
  assert.equal(at('2026-10-04T02:30'), null);
  assert.equal(at('2026-02-31T09:00'), null);
});
test('phones will notice this version, and every file works offline', () => {
  assert.equal(stamped(), fingerprint(), 'Run "npm run stamp" after changing the app.');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  for (const f of readdirSync(new URL('../public/', import.meta.url)))
    if (!['sw.js', 'index.html'].includes(f)) assert.ok(sw.includes(`'${f}'`), `${f} is missing from sw.js`);
});

test('a simulated year for 40 workers matches a separate tally', t => {
  let seed = 7;
  const rnd = () => { seed = seed + 0x6d2b79f5 | 0; let x = Math.imul(seed ^ seed >>> 15, 1 | seed); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 2 ** 32; };
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const zones = [TZ, 'Australia/Perth', 'Australia/Adelaide', 'America/New_York'];
  let count = 0, total = 0, forgotten = 0, edits = 0;
  for (let w = 0; w < 40; w++) {
    const tz = zones[w % 4], s = store.emptyState(), truth = new Map(), stop = Date.parse('2027-01-01T00:00Z');
    const repeated = ms => [ms - HOUR, ms + HOUR].some(x => toLocal(x, tz) === toLocal(ms, tz));
    let now = Date.parse('2026-01-01T00:00Z'), logged = 0;
    while ((now += int(20, 1500) * MIN + int(0, 59) * 1000) < stop) {
      const start = Math.floor(now / MIN) * MIN, id = s.nextId;
      store.clockIn(s, { title: `Job ${id}`, tz }, now);
      now += rnd() < .07 ? int(1500, 2400) * MIN : int(0, 780) * MIN;
      let end = Math.floor(now / MIN) * MIN;
      const input = e => ({ start: toLocal(start, tz), end: toLocal(e, tz), title: `Job ${id}`, reason: 'r' });
      if (now - start > 24 * HOUR) {
        assert.throws(() => store.clockOut(s, now), /24 hours/); forgotten++;
        do end = start + int(60, 600) * MIN; while (repeated(end));
        store.editShift(s, id, input(end), now); logged++;
      } else store.clockOut(s, now);
      if (rnd() < .2 && end - start > 30 * MIN && !repeated(end - 10 * MIN)) { end -= 10 * MIN; store.editShift(s, id, input(end), now); logged++; }
      truth.set(id, (end - start) / MIN);
      if (rnd() < .05) { store.removeShift(s, id, 'r', now); truth.delete(id); logged++; }
    }
    const sum = [...truth.values()].reduce((a, b) => a + b, 0);
    const shown = store.shiftsBetween(s, '0000', '9999');
    assert.equal(shown.reduce((n, x) => n + store.minutes(x), 0), sum);
    let weekly = 0; // weeks must add up to the same total, with nothing lost at the edges
    for (let d = Date.parse('2025-12-29'); d < stop + 7 * 24 * HOUR; d += 7 * 24 * HOUR)
      weekly += store.shiftsBetween(s, new Date(d).toISOString().slice(0, 10), new Date(d + 6 * 24 * HOUR).toISOString().slice(0, 10)).reduce((n, x) => n + store.minutes(x), 0);
    assert.equal(weekly, sum);
    const rows = store.toCsv(s, '0000', '9999').trim().split('\r\n').slice(1);
    assert.equal(rows.reduce((n, r) => n + Number(r.split('","')[5]), 0), sum);
    assert.equal(s.log.length, logged);
    shown.forEach((x, i) => i && assert.ok(shown[i - 1].end <= x.start, 'overlap'));
    count += shown.length; total += sum; edits += logged;
  }
  t.diagnostic(`${count} shifts, ${Math.round(total / 60)} hours, ${edits} edits, ${forgotten} forgotten clock-outs`);
});
