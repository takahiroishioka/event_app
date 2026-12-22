import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier, context, next) {
  if (specifier === './task-manager' && context.parentURL?.endsWith('/lib/google-calendar.ts')) return next('./task-manager.ts', context);
  return next(specifier, context);
} });
const { recurrenceRule, taskEvent, bookingEvent, googleDates, eventSnapshot, syncDirection, validateBooking } = await import(pathToFileURL(path.resolve('lib/google-calendar.ts')).href);
const task = { id: 'task', title: '仕事', notes: 'メモ', start_date: '2026-12-22', end_date: '2026-12-22', start_time: '12:00:00', end_time: '13:00:00', all_day: false };
test('time-managed tasks export in Japan time and untimed tasks never export', () => {
  const body = taskEvent(task, [], 'https://task.example');
  assert.equal(body.start.dateTime, '2026-12-22T12:00:00+09:00');
  assert.equal(taskEvent({ ...task, all_day: true }, [], 'https://task.example'), null);
  assert.equal(taskEvent({ ...task, start_date: null }, [], 'https://task.example'), null);
  const multi = taskEvent({ ...task, end_date: '2026-12-25' }, [], 'https://task.example');
  assert.deepEqual(multi.start, { date: '2026-12-22' }); assert.deepEqual(multi.end, { date: '2026-12-26' });
});
test('recurrence covers daily weekly monthly and rejects malformed rules', () => {
  assert.deepEqual(recurrenceRule('WEEKLY', 2, 8), ['RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=8']);
  assert.deepEqual(recurrenceRule('MONTHLY'), ['RRULE:FREQ=MONTHLY;INTERVAL=1']);
  assert.deepEqual(recurrenceRule('none'), []);
  for (const args of [['YEARLY'], ['DAILY', 0], ['WEEKLY', 1.5], ['MONTHLY', 1, -1], ['DAILY', 1, 1000]]) assert.throws(() => recurrenceRule(...args));
});
test('Google dates account for time zones, exclusive all-day ends and midnight', () => {
  assert.deepEqual(googleDates({ start: { date: '2026-12-22' }, end: { date: '2026-12-23' } }), { start_date: '2026-12-22', end_date: '2026-12-22', start_time: '12:00', end_time: '13:00', whole_day: true });
  const timed = googleDates({ start: { dateTime: '2026-12-21T20:00:00-08:00' }, end: { dateTime: '2026-12-21T21:00:00-08:00' } });
  assert.equal(timed.start_date, '2026-12-22'); assert.equal(timed.start_time, '13:00'); assert.equal(timed.end_time, '14:00');
  assert.equal(googleDates({ start: { dateTime: '2026-12-22T22:00:00+09:00' }, end: { dateTime: '2026-12-23T00:00:00+09:00' } }).end_date, '2026-12-22');
  assert.throws(() => googleDates({ start: { date: '2026-02-30' }, end: { date: '2026-03-02' } }));
});
test('three-way sync detects local, remote, simultaneous and deleted changes', () => {
  const base = taskEvent(task, [], 'https://task.example'), remote = { ...base, id: 'event', etag: 'a' };
  assert.equal(syncDirection(base, base, remote, eventSnapshot(remote)), 'none');
  const changed = taskEvent({ ...task, start_time: '14:00', end_time: '15:00' }, [], 'https://task.example');
  assert.equal(syncDirection(changed, base, remote, eventSnapshot(remote)), 'push');
  const moved = { ...remote, start: { dateTime: '2026-12-22T06:00:00Z' }, end: { dateTime: '2026-12-22T07:00:00Z' } };
  assert.equal(syncDirection(base, base, moved, eventSnapshot(remote)), 'pull');
  assert.equal(syncDirection(changed, base, moved, eventSnapshot(remote)), 'conflict');
  assert.equal(syncDirection(base, base, { ...remote, status: 'cancelled' }, base), 'deleted');
  assert.deepEqual(eventSnapshot(remote), eventSnapshot({ ...remote, start: { dateTime: '2026-12-22T03:00:00Z' } }));
});
test('negotiation bookings are separate from deadlines and validate input', () => {
  const booking = { date: '2026-12-22', start: '10:00', end: '11:00' };
  assert.equal(bookingEvent('商談', '確認', booking, [], 'https://task.example', 'abc').start.dateTime, '2026-12-22T10:00:00+09:00');
  assert.throws(() => validateBooking({ ...booking, end: '09:00' })); assert.throws(() => validateBooking({ ...booking, date: '2026-02-30' }));
});
