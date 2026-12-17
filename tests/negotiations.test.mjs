import test from 'node:test';
import assert from 'node:assert/strict';
import { validateNegotiation, negotiationFinished, negotiationOverdue, itemProgress } from '../lib/negotiations.ts';
const input = { title: '  1月の商談  ', supplier_code: '001', status: 'todo', assignee: '', due_date: null, next_action: '', notes: '' };
test('progress supports supplier-wide cases and item resolution without monetary values', () => {
  assert.equal(validateNegotiation(input, []).title, '1月の商談');
  assert.deepEqual(itemProgress([{ material_code: 'A', status: 'done' }, { material_code: 'B', status: 'cancelled' }, { material_code: 'C', status: 'doing' }]), { resolved: 2, total: 3 });
  assert.equal(negotiationFinished('completed'), true); assert.equal(negotiationFinished('cancelled'), true); assert.equal(negotiationFinished('waiting_supplier'), false);
});
test('deadlines distinguish today from overdue and exclude finished cases', () => {
  assert.equal(negotiationOverdue({ status: 'negotiating', due_date: '2026-12-16' }, '2026-12-17'), true);
  assert.equal(negotiationOverdue({ status: 'negotiating', due_date: '2026-12-17' }, '2026-12-17'), false);
  assert.equal(negotiationOverdue({ status: 'completed', due_date: '2026-12-16' }, '2026-12-17'), false);
  assert.equal(negotiationOverdue({ status: 'todo', due_date: null }, '2026-12-17'), false);
});
test('invalid dates, states, missing supplier and duplicate items are rejected', () => {
  for (const due_date of ['2026-02-30', '2026-13-01', '1999-12-31', '2101-01-01']) assert.throws(() => validateNegotiation({ ...input, due_date }, []), /期限/);
  assert.throws(() => validateNegotiation({ ...input, status: '__proto__' }, []), /進捗/);
  assert.throws(() => validateNegotiation({ ...input, supplier_code: '' }, []), /仕入先/);
  assert.throws(() => validateNegotiation(input, [{ material_code: 'A', status: 'todo' }, { material_code: 'A', status: 'done' }]), /品目/);
});
