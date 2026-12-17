import assert from 'node:assert/strict';
import test from 'node:test';
import type { OcrLine } from '../collectorParser.ts';
import {
  CATALOG_MATCH_THRESHOLD,
  TITLE_MATCH_THRESHOLD,
  cardNameMatchesTitle,
  createNameMatcher,
  extractTitleText,
  nameSimilarity,
  normalizeCardName,
  selectExistingByTitle,
} from '../cardTitle.ts';

function line(text: string, top: number, height = 16): OcrLine {
  return { text, top, left: 0, width: 100, height };
}

test('normaliza nome ignorando caixa, acento e pontuação', () => {
  assert.equal(
    normalizeCardName('Thorin, Mountain-king'),
    'thorinmountainking',
  );
  assert.equal(normalizeCardName('Fíli the Pathfinder'), 'filithepathfinder');
});

test('similaridade tolera erro de OCR mas separa nomes diferentes', () => {
  assert.equal(
    nameSimilarity('Thorin, Mountain-king', 'Thorin Mountain-king'),
    1,
  );

  const typo = nameSimilarity('Thoren Mountain-king', 'Thorin, Mountain-king');
  assert.ok(typo > 0.9, `erro de uma letra deveria ficar > 0.9 (${typo})`);

  const different = nameSimilarity(
    'Thorin, Mountain-king',
    'Fíli the Pathfinder',
  );
  assert.ok(
    different < TITLE_MATCH_THRESHOLD,
    `cartas diferentes não podem casar (${different})`,
  );
});

test('título desmente a carta errada e confirma a certa', () => {
  const title = 'Thorin, Mountain-king';

  assert.equal(cardNameMatchesTitle(title, 'Thorin, Mountain-king'), true);
  assert.equal(cardNameMatchesTitle(title, 'Fíli the Pathfinder'), false);
});

test('título parcial ou de uma face de DFC casa com o nome', () => {
  assert.equal(
    cardNameMatchesTitle('Thorin Mountain', 'Thorin, Mountain-king'),
    true,
  );
  assert.equal(cardNameMatchesTitle('Fire', 'Fire // Ice'), true);
  assert.equal(cardNameMatchesTitle('Ice', 'Fire // Ice'), true);
});

test('extrai o título pela linha de maior glifo e ignora custo de mana', () => {
  const lines = [
    line('{2}{R}', 8, 40),
    line('Thorin, Mountain-king', 10, 40),
    line('EN', 60, 8),
  ];

  assert.equal(extractTitleText(lines), 'Thorin, Mountain-king');
});

test('sem letras suficientes não há título', () => {
  assert.equal(
    extractTitleText([line('{2}{R}', 8, 40), line('12', 20, 10)]),
    null,
  );
  assert.equal(extractTitleText([]), null);
});

test('seleção por título ignora a carta mais prioritária que não casa', () => {
  const names = ['Fíli the Pathfinder', 'Thorin, Mountain-king'];

  assert.deepEqual(selectExistingByTitle('Thorin, Mountain-king', names), {
    index: 1,
    titleMatched: true,
  });
});

test('sem título ou sem batida a seleção volta para a primeira hipótese', () => {
  const names = ['Fíli the Pathfinder', 'Thorin, Mountain-king'];

  assert.deepEqual(selectExistingByTitle(null, names), {
    index: 0,
    titleMatched: false,
  });
  assert.deepEqual(selectExistingByTitle('Garbage Unknown Name', names), {
    index: 0,
    titleMatched: false,
  });
  assert.equal(selectExistingByTitle('Thorin, Mountain-king', []), null);
});

test('catálogo local acha o nome canônico mesmo com título torto do OCR', () => {
  const matcher = createNameMatcher([
    'Thorin, Mountain-king',
    'Fíli the Pathfinder',
    'Fíli and Kíli, Joyous',
    'Opt',
    'Fire // Ice',
  ]);

  const typo = matcher.find('Thoren Mountain-king');
  assert.equal(typo?.name, 'Thorin, Mountain-king');
  assert.ok((typo?.similarity ?? 0) >= CATALOG_MATCH_THRESHOLD);

  const exact = matcher.find('Thorin, Mountain-king');
  assert.equal(exact?.name, 'Thorin, Mountain-king');
  assert.equal(exact?.similarity, 1);

  const accented = matcher.find('Fili the Pathfinder');
  assert.equal(accented?.name, 'Fíli the Pathfinder');
  assert.equal(accented?.similarity, 1);

  assert.equal(matcher.find('Zzz Qqq'), null);
  assert.equal(matcher.find(''), null);
});
