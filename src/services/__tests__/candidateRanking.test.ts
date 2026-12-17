import assert from 'node:assert/strict';
import test from 'node:test';
import { pickRescueCandidate, rankCandidates } from '../candidateRanking.ts';
import { createSetCodeIndex } from '../setCodeRepair.ts';

const index = createSetCodeIndex(['blb', 'mkm', 'dmu', 'sir']);
const repair = (raw: string) => index.repair(raw);

test('leitura exata de uma edição real vem primeiro', () => {
  const ranked = rankCandidates(
    [
      { setCode: 'blb', collectorNumber: '64', rule: 'strict' },
      { setCode: 'mkm', collectorNumber: '64', rule: 'pair' },
    ],
    repair,
  );

  assert.equal(ranked[0].setCode, 'blb');
  assert.equal(ranked[0].setRepaired, false);
  assert.equal(ranked[0].rank, 1);
  assert.equal(ranked[1].setCode, 'mkm');
});

test('sigla corrigida entra na frente das leituras menos confiáveis', () => {
  const ranked = rankCandidates(
    [
      { setCode: 'BL8', collectorNumber: '64', rule: 'strict' },
      { setCode: 'mkm', collectorNumber: '64', rule: 'pair' },
    ],
    repair,
  );

  assert.equal(ranked[0].setCode, 'blb');
  assert.equal(ranked[0].setRepaired, true);
  assert.equal(ranked[0].rawSetCode, 'bl8');
});

test('sigla desconhecida é mantida como hipótese', () => {
  const ranked = rankCandidates(
    [{ setCode: 'zzz', collectorNumber: '1', rule: 'same_line' }],
    repair,
  );

  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].setCode, 'zzz');
  assert.equal(ranked[0].setRepaired, false);
});

test('remove duplicatas e respeita o limite da consulta', () => {
  const candidates = Array.from({ length: 12 }, (_, i) => ({
    setCode: 'blb',
    collectorNumber: String(i + 1),
    rule: 'strict' as const,
  }));

  candidates.push({ setCode: 'BL8', collectorNumber: '1', rule: 'strict' });

  const ranked = rankCandidates(candidates, repair);

  assert.equal(ranked.length, 6);
  assert.deepEqual(
    ranked.map((candidate) => `${candidate.setCode}:${candidate.collectorNumber}`),
    ['blb:1', 'blb:2', 'blb:3', 'blb:4', 'blb:5', 'blb:6'],
  );
});

test('candidato sem número não entra', () => {
  const ranked = rankCandidates(
    [{ setCode: 'blb', collectorNumber: '', rule: 'strict' }],
    repair,
  );

  assert.equal(ranked.length, 0);
});

test('resgate aceita uma única impressão real mesmo com lixo cru na lista', () => {
  const ranked = rankCandidates(
    [
      { setCode: 'zzz', collectorNumber: '1', rule: 'same_line' },
      { setCode: 'blb', collectorNumber: '64', rule: 'pair' },
    ],
    repair,
  );

  assert.equal(ranked[0].setKnown, false);
  const rescue = pickRescueCandidate(ranked);
  assert.equal(rescue?.setCode, 'blb');
  assert.equal(rescue?.collectorNumber, '64');
});

test('resgate recusa duas hipóteses reais diferentes', () => {
  const ranked = rankCandidates(
    [
      { setCode: 'blb', collectorNumber: '64', rule: 'same_line' },
      { setCode: 'mkm', collectorNumber: '64', rule: 'same_line' },
    ],
    repair,
  );

  assert.equal(pickRescueCandidate(ranked), null);
});

test('resgate recusa quando só há leituras cruas sem edição real', () => {
  const ranked = rankCandidates(
    [
      { setCode: 'zzz', collectorNumber: '1', rule: 'same_line' },
      { setCode: 'equip', collectorNumber: '1', rule: 'same_line' },
    ],
    repair,
  );

  assert.equal(pickRescueCandidate(ranked), null);
});

test('resgate aceita leituras que corrigem para a mesma impressão', () => {
  const ranked = rankCandidates(
    [
      { setCode: 'BL8', collectorNumber: '64', rule: 'same_line' },
      { setCode: 'blb', collectorNumber: '64', rule: 'pair' },
      { setCode: 'zzz', collectorNumber: '1', rule: 'same_line' },
    ],
    repair,
  );

  const rescue = pickRescueCandidate(ranked);
  assert.equal(rescue?.setCode, 'blb');
  assert.equal(rescue?.collectorNumber, '64');
});
