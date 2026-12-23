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

test('normalizes name ignoring case, accents, and punctuation', () => {
  assert.equal(
    normalizeCardName('Thorin, Mountain-king'),
    'thorinmountainking',
  );
  assert.equal(normalizeCardName('Fíli the Pathfinder'), 'filithepathfinder');
});

test('similarity tolerates OCR error but separates different names', () => {
  assert.equal(
    nameSimilarity('Thorin, Mountain-king', 'Thorin Mountain-king'),
    1,
  );

  const typo = nameSimilarity('Thoren Mountain-king', 'Thorin, Mountain-king');
  assert.ok(typo > 0.9, `one-letter error should stay > 0.9 (${typo})`);

  const different = nameSimilarity(
    'Thorin, Mountain-king',
    'Fíli the Pathfinder',
  );
  assert.ok(
    different < TITLE_MATCH_THRESHOLD,
    `different cards must not match (${different})`,
  );
});

test('title contradicts the wrong card and confirms the right one', () => {
  const title = 'Thorin, Mountain-king';

  assert.equal(cardNameMatchesTitle(title, 'Thorin, Mountain-king'), true);
  assert.equal(cardNameMatchesTitle(title, 'Fíli the Pathfinder'), false);
});

test('partial title or one DFC face matches the name', () => {
  assert.equal(
    cardNameMatchesTitle('Thorin Mountain', 'Thorin, Mountain-king'),
    true,
  );
  assert.equal(cardNameMatchesTitle('Fire', 'Fire // Ice'), true);
  assert.equal(cardNameMatchesTitle('Ice', 'Fire // Ice'), true);
});

test('extracts the title from the line with the largest glyph and ignores mana cost', () => {
  const lines = [
    line('{2}{R}', 8, 40),
    line('Thorin, Mountain-king', 10, 40),
    line('EN', 60, 8),
  ];

  assert.equal(extractTitleText(lines), 'Thorin, Mountain-king');
});

test('no title without enough letters', () => {
  assert.equal(
    extractTitleText([line('{2}{R}', 8, 40), line('12', 20, 10)]),
    null,
  );
  assert.equal(extractTitleText([]), null);
});

test('title selection ignores the highest-priority card that does not match', () => {
  const names = ['Fíli the Pathfinder', 'Thorin, Mountain-king'];

  assert.deepEqual(selectExistingByTitle('Thorin, Mountain-king', names), {
    index: 1,
    titleMatched: true,
  });
});

test('without a title or a match, selection falls back to the first hypothesis', () => {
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

test('local catalog finds the canonical name even with an OCR-garbled title', () => {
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
