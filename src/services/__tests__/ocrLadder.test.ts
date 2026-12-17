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

function repairStub(raw: string): SetCodeRepair | null {
  if (raw === 'bl8') return { code: 'blb', exact: false };
  if (raw === '8lb') return { code: 'blb', exact: false };
  if (raw === 'blb') return { code: 'blb', exact: true };
  return null;
}

test('siglas que corrigem para a mesma edição votam juntas', () => {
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

test('o consenso prefere a leitura exata mesmo com score menor', () => {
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

test('siglas igualmente corrigidas escolhem o representante de maior score', () => {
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

test('sigla sem correção possível vota pela leitura crua', () => {
  const decision = evaluateAttempts(
    [attempt('base', looseLines('BL8')), attempt('farther', looseLines('DMU'))],
    { elapsedMs: 200, hasMore: false, repair: repairStub },
  );

  assert.deepEqual(decision, { kind: 'reject', reason: 'disagreement' });
});

test('correção da sigla não fabrica consenso com uma leitura só', () => {
  const decision = evaluateAttempts([attempt('base', looseLines('BL8'))], {
    elapsedMs: 200,
    hasMore: false,
    repair: repairStub,
  });

  assert.deepEqual(decision, { kind: 'reject', reason: 'unconfirmed' });
});

test('sem repair, siglas com uma letra trocada seguem sendo discordância', () => {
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

test('leitura exata vence recortes que só leram texto de regra', () => {
  // Traço real (corpus HOB): base e farther caem no texto de regra
  // ("equip 1"), que se repete entre recortes; closer lê o rodapé real.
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

test('só lixo provável rejeita sem fabricar consenso', () => {
  const garbage = () => attempt('base', looseLines('EQUIP'));

  const decision = evaluateAttempts([garbage(), garbage()], {
    elapsedMs: 300,
    hasMore: false,
    repair: repairHob,
  });

  assert.deepEqual(decision, { kind: 'reject', reason: 'disagreement' });
});

test('leitura corrigida sozinha não é resgatada por lixo ao redor', () => {
  const decision = evaluateAttempts(
    [
      attempt('base', looseLines('BL8')),
      attempt('farther', looseLines('EQUIP')),
    ],
    { elapsedMs: 300, hasMore: false, repair: repairHob },
  );

  assert.deepEqual(decision, { kind: 'reject', reason: 'disagreement' });
});
