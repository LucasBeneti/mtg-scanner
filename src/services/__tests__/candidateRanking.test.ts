import assert from 'node:assert/strict';
import test from 'node:test';
import { pickRescueCandidate, rankCandidates } from '../candidateRanking.ts';
import { createSetCodeIndex } from '../setCodeRepair.ts';

const index = createSetCodeIndex(['blb', 'mkm', 'dmu', 'sir']);
const repair = (raw: string) => index.repair(raw);

test('exact reading of a real set comes first', () => {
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

test('repaired set code ranks ahead of less reliable readings', () => {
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

test('unknown set code is kept as a hypothesis', () => {
  const ranked = rankCandidates(
    [{ setCode: 'zzz', collectorNumber: '1', rule: 'same_line' }],
    repair,
  );

  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].setCode, 'zzz');
  assert.equal(ranked[0].setRepaired, false);
});

test('removes duplicates and respects the query limit', () => {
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

test('candidate without a number is excluded', () => {
  const ranked = rankCandidates(
    [{ setCode: 'blb', collectorNumber: '', rule: 'strict' }],
    repair,
  );

  assert.equal(ranked.length, 0);
});

test('rescue accepts a single real printing even with raw garbage in the list', () => {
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

test('rescue rejects two different real hypotheses', () => {
  const ranked = rankCandidates(
    [
      { setCode: 'blb', collectorNumber: '64', rule: 'same_line' },
      { setCode: 'mkm', collectorNumber: '64', rule: 'same_line' },
    ],
    repair,
  );

  assert.equal(pickRescueCandidate(ranked), null);
});

test('rescue rejects when only raw readings without a real set exist', () => {
  const ranked = rankCandidates(
    [
      { setCode: 'zzz', collectorNumber: '1', rule: 'same_line' },
      { setCode: 'equip', collectorNumber: '1', rule: 'same_line' },
    ],
    repair,
  );

  assert.equal(pickRescueCandidate(ranked), null);
});

test('rescue accepts readings that repair to the same printing', () => {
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
