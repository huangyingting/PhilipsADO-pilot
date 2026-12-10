import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseTitle } from '../src/tasks.js';

test('normaliseTitle keeps the words of a title', () => {
  assert.equal(normaliseTitle('Write spec'), 'Write spec');
});

test('[TC1149] normaliseTitle trims leading and trailing spaces', () => {
  assert.equal(normaliseTitle('  Write spec  '), 'Write spec');
});
