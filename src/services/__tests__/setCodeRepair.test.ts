import assert from 'node:assert/strict';
import test from 'node:test';
import { createSetCodeIndex, withinOneEdit } from '../setCodeRepair.ts';

const index = createSetCodeIndex([
  'blb',
  'mkm',
  'dmu',
  'sir',
  '2xm',
  'fdn',
  'one',
  'abc',
]);

test('accepts the exact set code', () => {
  assert.deepEqual(index.repair('BLB'), { code: 'blb', exact: true });
  assert.deepEqual(index.repair(' blb '), { code: 'blb', exact: true });
  assert.deepEqual(index.repair('2XM'), { code: '2xm', exact: true });
});

test('repairs a similar letter (BL8 → blb)', () => {
  assert.deepEqual(index.repair('BL8'), { code: 'blb', exact: false });
});

test('repairs a similar digit (5IR → sir)', () => {
  assert.deepEqual(index.repair('5IR'), { code: 'sir', exact: false });
});

test('rejects when two sets are equally likely', () => {
  const ambiguous = createSetCodeIndex(['abc', 'abd']);

  assert.equal(ambiguous.repair('abx'), null);
});

test('rejects a code that is no set at all', () => {
  assert.equal(index.repair('ZZZ'), null);
  assert.equal(index.repair('XX'), null);
  assert.equal(index.repair(''), null);
  assert.equal(index.repair('BLB1X2'), null);
});

test('repairs by edit distance 1 when there is no visual match', () => {
  const apiSet = createSetCodeIndex(['neo']);

  assert.deepEqual(apiSet.repair('ne0'), { code: 'neo', exact: false });
  assert.equal(apiSet.repair('nz0'), null);
});

test('withinOneEdit recognizes substitution, insertion, and deletion', () => {
  assert.equal(withinOneEdit('blb', 'bl8'), true);
  assert.equal(withinOneEdit('blb', 'blb2'), true);
  assert.equal(withinOneEdit('blb2', 'blb'), true);
  assert.equal(withinOneEdit('blb', 'bll'), true);
  assert.equal(withinOneEdit('blb', 'bxx'), false);
  assert.equal(withinOneEdit('blb', 'blbb'), true);
  assert.equal(withinOneEdit('blb', 'b'), false);
});

test('isKnown is case-insensitive', () => {
  assert.equal(index.isKnown('BLB'), true);
  assert.equal(index.isKnown('bl8'), false);
});

test('a real 4-letter code is not "repaired" to a 3-letter one', () => {
  const alchemy = createSetCodeIndex(['ablb', 'blb']);

  assert.deepEqual(alchemy.repair('ABLB'), { code: 'ablb', exact: true });
  assert.deepEqual(alchemy.repair('BLB'), { code: 'blb', exact: true });
});
