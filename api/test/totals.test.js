import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countAll } from '../src/totals.js';

test('[TC1159] countAll counts every task, done or not', () => {
  assert.equal(countAll([{ title: 'Write spec', status: 'open' }, { title: 'Review', status: 'done' }]), 2);
});
