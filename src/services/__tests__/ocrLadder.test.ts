import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCollectorShot, type OcrLine } from '../collectorParser.ts';
import type { SetCodeRepair } from '../setCodeRepair.ts';
import {
  collectCandidates,
  evaluateAttempts,
  MIN_RUNG_BUDGET_MS,
  OCR_DEADLINE_MS,
  type LadderAttempt,
} from '../ocrLadder.ts';

function line(text: string, top: number, height = 16): OcrLine {
  return { text, top, left: 0, width: 100, height };
}

/** Complete 2023+ footer: the parser succeeds with the strict rule. */
function strictLines(): OcrLine[] {
  return [line('R 0064', 200), line('BLB • EN', 220)];
}

/** Footer read with the bullet swapped for a letter: only the loose rule catches it. */
function looseLines(setName: string): OcrLine[] {
  return [line('064/280 R', 200), line(`${setName} e EN`, 220)];
}

function attempt(variantId: string, lines: OcrLine[]): LadderAttempt {
  return { variantId, parsed: parseCollectorShot(lines), durationMs: 90 };
}

test('accepts immediately when the strict anchor was read', () => {
  const decision = evaluateAttempts([attempt('base', strictLines())], {
    elapsedMs: 100,
    hasMore: true,
  });

  assert.equal(decision.kind, 'accept');
  assert.deepEqual(decision.kind === 'accept' && decision.info, {
    setCode: 'blb',
    collectorNumber: '64',
    rawMatch: 'BLB • 0064',
  });
  assert.equal(decision.kind === 'accept' && decision.rule, 'strict');
});

test('a loose reading alone continues the ladder', () => {
  const decision = evaluateAttempts([attempt('base', looseLines('DMU'))], {
    elapsedMs: 100,
    hasMore: true,
  });

  assert.deepEqual(decision, { kind: 'continue' });
});

test('two equal loose readings confirm the code', () => {
  const decision = evaluateAttempts(
    [attempt('base', looseLines('DMU')), attempt('farther', looseLines('DMU'))],
    { elapsedMs: 200, hasMore: true },
  );

  assert.equal(decision.kind, 'accept');
  assert.equal(decision.kind === 'accept' && decision.info.setCode, 'dmu');
  assert.equal(decision.kind === 'accept' && decision.rule, 'pair');
});

test('two different loose readings reject as disagreement', () => {
  const decision = evaluateAttempts(
    [attempt('base', looseLines('DMU')), attempt('farther', looseLines('MKM'))],
    { elapsedMs: 200, hasMore: false },
  );

  assert.deepEqual(decision, { kind: 'reject', reason: 'disagreement' });
});

test('disagreement still allows trying another rung within budget', () => {
  const decision = evaluateAttempts(
    [attempt('base', looseLines('DMU')), attempt('farther', looseLines('MKM'))],
    { elapsedMs: 200, hasMore: true },
  );

  assert.deepEqual(decision, { kind: 'continue' });
});

test('a loose reading without budget is "unconfirmed", not "no read"', () => {
  const decision = evaluateAttempts([attempt('base', looseLines('DMU'))], {
    elapsedMs: 100,
    hasMore: false,
  });

  assert.deepEqual(decision, { kind: 'reject', reason: 'unconfirmed' });
});

test('stops trying rungs when the OCR budget is spent', () => {
  const decision = evaluateAttempts([], {
    elapsedMs: OCR_DEADLINE_MS - MIN_RUNG_BUDGET_MS + 1,
    hasMore: true,
  });

  assert.equal(decision.kind, 'reject');
});

test('with no readings, reports the most informative reason', () => {
  const anchorOnly = attempt('base', [line('BLB • EN', 220)]);
  const empty = attempt('farther', []);

  const decision = evaluateAttempts([anchorOnly, empty], {
    elapsedMs: 300,
    hasMore: false,
  });

  assert.deepEqual(decision, { kind: 'reject', reason: 'no_number' });
});

test('candidates are ordered by rule confidence', () => {
  const candidates = collectCandidates([
    attempt('base', looseLines('DMU')),
    attempt('closer', strictLines()),
    attempt('farther', [line('064/280 R', 200), line('MKM e EN', 220)]),
  ]);

  assert.equal(candidates[0].rule, 'strict');
  assert.equal(candidates[0].setCode, 'blb');
  assert.ok(candidates.length >= 3);
  assert.equal(candidates[candidates.length - 1].rule, 'pair');
});

function repairStub(raw: string): SetCodeRepair | null {
  if (raw === 'bl8') return { code: 'blb', exact: false };
  if (raw === '8lb') return { code: 'blb', exact: false };
  if (raw === 'blb') return { code: 'blb', exact: true };
  return null;
}

test('set codes that repair to the same set vote together', () => {
  const decision = evaluateAttempts(
    [attempt('base', looseLines('BL8')), attempt('farther', looseLines('BLB'))],
    { elapsedMs: 200, hasMore: false, repair: repairStub },
  );

  assert.equal(decision.kind, 'accept');
  assert.deepEqual(decision.kind === 'accept' && decision.info, {
    setCode: 'blb',
    collectorNumber: '64',
    rawMatch: 'BLB • 064',
  });
});

test('consensus prefers the exact reading even with a lower score', () => {
  const misread = attempt('base', [
    line('064/280 R', 200, 30),
    line('BL8 e EN', 220, 30),
  ]);
  const exact = attempt('farther', [
    line('064/280 R', 200, 20),
    line('BLB e EN', 220, 20),
  ]);

  const decision = evaluateAttempts([misread, exact], {
    elapsedMs: 200,
    hasMore: false,
    repair: repairStub,
  });

  assert.equal(decision.kind, 'accept');
  assert.equal(
    decision.kind === 'accept' && decision.info.rawMatch,
    'BLB • 064',
  );
});

test('equally repaired set codes choose the highest-score representative', () => {
  const closer = attempt('base', [
    line('064/280 R', 200, 30),
    line('BL8 e EN', 220, 30),
  ]);
  const farther = attempt('farther', [
    line('064/280 R', 200, 20),
    line('8LB e EN', 220, 20),
  ]);

  const decision = evaluateAttempts([closer, farther], {
    elapsedMs: 200,
    hasMore: false,
    repair: repairStub,
  });

  assert.equal(decision.kind, 'accept');
  assert.equal(
    decision.kind === 'accept' && decision.info.rawMatch,
    'BL8 • 064',
  );
});

test('set code with no possible repair votes by the raw reading', () => {
  const decision = evaluateAttempts(
    [attempt('base', looseLines('BL8')), attempt('farther', looseLines('DMU'))],
    { elapsedMs: 200, hasMore: false, repair: repairStub },
  );

  assert.deepEqual(decision, { kind: 'reject', reason: 'disagreement' });
});

test('set code repair does not fabricate consensus from a single reading', () => {
  const decision = evaluateAttempts([attempt('base', looseLines('BL8'))], {
    elapsedMs: 200,
    hasMore: false,
    repair: repairStub,
  });

  assert.deepEqual(decision, { kind: 'reject', reason: 'unconfirmed' });
});

test('without repair, set codes with one swapped letter remain a disagreement', () => {
  const decision = evaluateAttempts(
    [attempt('base', looseLines('BL8')), attempt('farther', looseLines('BLB'))],
    { elapsedMs: 200, hasMore: false },
  );

  assert.deepEqual(decision, { kind: 'reject', reason: 'disagreement' });
});

function repairHob(raw: string): SetCodeRepair | null {
  if (raw === 'hob') return { code: 'hob', exact: true };
  if (raw === 'bl8') return { code: 'blb', exact: false };
  return null;
}

test('exact reading beats crops that only read rules text', () => {
  // Real trace (HOB corpus): base and farther fall on rules text
  // ("equip 1"), which repeats across crops; closer reads the real footer.
  const garbage = () => attempt('base', looseLines('EQUIP'));
  const footer = () => attempt('closer', looseLines('HOB'));

  const decision = evaluateAttempts([garbage(), footer(), garbage()], {
    elapsedMs: 300,
    hasMore: false,
    repair: repairHob,
  });

  assert.equal(decision.kind, 'accept');
  assert.equal(decision.kind === 'accept' && decision.info.setCode, 'hob');
  assert.equal(decision.kind === 'accept' && decision.rule, 'pair');
});

test('only likely garbage rejects without fabricating consensus', () => {
  const garbage = () => attempt('base', looseLines('EQUIP'));

  const decision = evaluateAttempts([garbage(), garbage()], {
    elapsedMs: 300,
    hasMore: false,
    repair: repairHob,
  });

  assert.deepEqual(decision, { kind: 'reject', reason: 'disagreement' });
});

test('a lone repaired reading is not rescued by surrounding garbage', () => {
  const decision = evaluateAttempts(
    [
      attempt('base', looseLines('BL8')),
      attempt('farther', looseLines('EQUIP')),
    ],
    { elapsedMs: 300, hasMore: false, repair: repairHob },
  );

  assert.deepEqual(decision, { kind: 'reject', reason: 'disagreement' });
});
