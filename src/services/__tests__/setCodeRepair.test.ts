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

test('aceita a sigla exata', () => {
  assert.deepEqual(index.repair('BLB'), { code: 'blb', exact: true });
  assert.deepEqual(index.repair(' blb '), { code: 'blb', exact: true });
  assert.deepEqual(index.repair('2XM'), { code: '2xm', exact: true });
});

test('corrige uma letra parecida (BL8 → blb)', () => {
  assert.deepEqual(index.repair('BL8'), { code: 'blb', exact: false });
});

test('corrige um dígito parecido (5IR → sir)', () => {
  assert.deepEqual(index.repair('5IR'), { code: 'sir', exact: false });
});

test('recusa quando duas edições são igualmente prováveis', () => {
  const ambiguous = createSetCodeIndex(['abc', 'abd']);

  assert.equal(ambiguous.repair('abx'), null);
});

test('recusa código que não é edição nenhuma', () => {
  assert.equal(index.repair('ZZZ'), null);
  assert.equal(index.repair('XX'), null);
  assert.equal(index.repair(''), null);
  assert.equal(index.repair('BLB1X2'), null);
});

test('corrige por distância de edição 1 quando não há parecido visual', () => {
  const apiSet = createSetCodeIndex(['neo']);

  assert.deepEqual(apiSet.repair('ne0'), { code: 'neo', exact: false });
  assert.equal(apiSet.repair('nz0'), null);
});

test('withinOneEdit reconhece substituição, inserção e remoção', () => {
  assert.equal(withinOneEdit('blb', 'bl8'), true);
  assert.equal(withinOneEdit('blb', 'blb2'), true);
  assert.equal(withinOneEdit('blb2', 'blb'), true);
  assert.equal(withinOneEdit('blb', 'bll'), true);
  assert.equal(withinOneEdit('blb', 'bxx'), false);
  assert.equal(withinOneEdit('blb', 'blbb'), true);
  assert.equal(withinOneEdit('blb', 'b'), false);
});

test('isKnown não confunde maiúsculas', () => {
  assert.equal(index.isKnown('BLB'), true);
  assert.equal(index.isKnown('bl8'), false);
});

test('código real de 4 letras não é "corrigido" para um de 3', () => {
  const alchemy = createSetCodeIndex(['ablb', 'blb']);

  assert.deepEqual(alchemy.repair('ABLB'), { code: 'ablb', exact: true });
  assert.deepEqual(alchemy.repair('BLB'), { code: 'blb', exact: true });
});
