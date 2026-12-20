import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCron } from '../functions/api/evaluate.js';

test('evaluates valid 5-field cron expression and computes deterministic UTC next runs', () => {
  const res = evaluateCron('*/15 * * * *', { from: '2026-12-20T08:00:00.000Z', count: 3 });
  assert.equal(res.ok, true);
  assert.equal(res.human, 'Every 15 minutes');
  assert.deepEqual(res.nextRuns, [
    '2026-12-20T08:15:00.000Z',
    '2026-12-20T08:30:00.000Z',
    '2026-12-20T08:45:00.000Z',
  ]);
});

test('rejects invalid cron expression with structured INVALID_CRON_EXPRESSION error', () => {
  assert.throws(
    () => evaluateCron('99 * * * *'),
    (err) => err.code === 'INVALID_CRON_EXPRESSION' && err.field === 'minute'
  );
  assert.throws(
    () => evaluateCron('invalid'),
    (err) => err.code === 'INVALID_CRON_EXPRESSION'
  );
});
