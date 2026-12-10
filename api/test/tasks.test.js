import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countOpen, normaliseTitle } from '../src/tasks.js';

test('normaliseTitle keeps the words of a title', () => {
  assert.equal(normaliseTitle('Write spec'), 'Write spec');
});

test('[TC1148] countOpen counts only open tasks', () => {
  const tasks = [
    { title: 'Write spec', status: 'open' },
    { title: 'Review', status: 'done' },
    { title: 'Ship', status: 'open' },
  ];
  assert.equal(countOpen(tasks), 2);
});
