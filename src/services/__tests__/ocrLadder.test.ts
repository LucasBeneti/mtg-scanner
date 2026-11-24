import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCollectorShot, type OcrLine } from '../collectorParser.ts';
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

/** Rodapé 2023+ completo: o parser acerta pela regra estrita. */
function strictLines(): OcrLine[] {
  return [line('R 0064', 200), line('BLB • EN', 220)];
}

/** Rodapé lido com o bullet trocado por uma letra: só a regra frouxa pega. */
function looseLines(setName: string): OcrLine[] {
  return [line('064/280 R', 200), line(`${setName} e EN`, 220)];
}

function attempt(variantId: string, lines: OcrLine[]): LadderAttempt {
  return { variantId, parsed: parseCollectorShot(lines), durationMs: 90 };
}

test('aceita na hora quando a âncora estrita foi lida', () => {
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

test('leitura frouxa sozinha continua a escada', () => {
  const decision = evaluateAttempts([attempt('base', looseLines('DMU'))], {
    elapsedMs: 100,
    hasMore: true,
  });

  assert.deepEqual(decision, { kind: 'continue' });
});

test('duas leituras frouxas iguais confirmam o código', () => {
  const decision = evaluateAttempts(
    [attempt('base', looseLines('DMU')), attempt('farther', looseLines('DMU'))],
    { elapsedMs: 200, hasMore: true },
  );

  assert.equal(decision.kind, 'accept');
  assert.equal(decision.kind === 'accept' && decision.info.setCode, 'dmu');
  assert.equal(decision.kind === 'accept' && decision.rule, 'pair');
});

test('duas leituras frouxas diferentes rejeitam por discordância', () => {
  const decision = evaluateAttempts(
    [attempt('base', looseLines('DMU')), attempt('farther', looseLines('MKM'))],
    { elapsedMs: 200, hasMore: false },
  );

  assert.deepEqual(decision, { kind: 'reject', reason: 'disagreement' });
});

test('discordância ainda deixa tentar outro degrau dentro do orçamento', () => {
  const decision = evaluateAttempts(
    [attempt('base', looseLines('DMU')), attempt('farther', looseLines('MKM'))],
    { elapsedMs: 200, hasMore: true },
  );

  assert.deepEqual(decision, { kind: 'continue' });
});

test('uma leitura frouxa sem orçamento é "não confirmado", não "não lido"', () => {
  const decision = evaluateAttempts([attempt('base', looseLines('DMU'))], {
    elapsedMs: 100,
    hasMore: false,
  });

  assert.deepEqual(decision, { kind: 'reject', reason: 'unconfirmed' });
});

test('para de tentar degraus quando o orçamento de OCR acabou', () => {
  const decision = evaluateAttempts([], {
    elapsedMs: OCR_DEADLINE_MS - MIN_RUNG_BUDGET_MS + 1,
    hasMore: true,
  });

  assert.equal(decision.kind, 'reject');
});

test('sem nenhuma leitura, reporta o motivo mais informativo', () => {
  const anchorOnly = attempt('base', [line('BLB • EN', 220)]);
  const empty = attempt('farther', []);

  const decision = evaluateAttempts([anchorOnly, empty], {
    elapsedMs: 300,
    hasMore: false,
  });

  assert.deepEqual(decision, { kind: 'reject', reason: 'no_number' });
});

test('candidatos são ordenados por confiança da regra', () => {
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
