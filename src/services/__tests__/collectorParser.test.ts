import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeCollectorNumber,
  parseCollectorShot,
  type OcrLine,
} from '../collectorParser.ts';

function line(text: string, top: number, height = 16): OcrLine {
  return { text, top, left: 0, width: 100, height };
}

test('reads the 2023+ layout (rarity + number, SET • LANGUAGE)', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN', 220),
  ]);

  assert.deepEqual(result.info, {
    setCode: 'blb',
    collectorNumber: '64',
    rawMatch: 'BLB • 0064',
  });
  assert.equal(result.rejectReason, null);
});

test('reads the M15–2022 layout (fraction + rarity)', () => {
  const result = parseCollectorShot([
    line('064/280 R', 200),
    line('DMU • EN', 220),
  ]);

  assert.equal(result.info?.setCode, 'dmu');
  assert.equal(result.info?.collectorNumber, '64');
});

test('reads the variant with number before rarity', () => {
  const result = parseCollectorShot([
    line('0064 R', 200),
    line('MKM • EN', 220),
  ]);

  assert.equal(result.info?.collectorNumber, '64');
});

test('reads a number alone on the line', () => {
  const result = parseCollectorShot([
    line('1410★', 200),
    line('SLD • EN', 220),
  ]);

  assert.equal(result.info?.collectorNumber, '1410★');
});

test('ignores lines below the anchor', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN', 220),
    line('TM & © 2024 WIZARDS OF THE COAST', 240),
  ]);

  assert.equal(result.info?.collectorNumber, '64');
});

test('accepts the number two lines above the anchor', () => {
  const result = parseCollectorShot([
    line('R 0064', 180),
    line('JOHN AVON', 200),
    line('BLB • EN', 220),
  ]);

  assert.equal(result.info?.collectorNumber, '64');
});

test('reads a footer merged into a single line', () => {
  const result = parseCollectorShot([line('R 0064 BLB • EN', 200)]);

  assert.equal(result.info?.setCode, 'blb');
  assert.equal(result.info?.collectorNumber, '64');
});

test('reads the set code on the line below even with wrong bullet/language', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB E EN', 220),
  ]);

  assert.equal(result.info?.setCode, 'blb');
  assert.equal(result.info?.collectorNumber, '64');
});

test('rejects number in PLST format (SET-NUMBER)', () => {
  const result = parseCollectorShot([
    line('CLB-662', 200),
    line('PLST • EN', 220),
  ]);

  assert.equal(result.info, null);
  assert.equal(result.rejectReason, 'unsupported_number');
});

test('does not confuse the illustrator name with the set code', () => {
  const result = parseCollectorShot([
    line('JOHN AVON', 200),
    line('064/280 R', 180),
  ]);

  assert.equal(result.info, null);
  assert.equal(result.rejectReason, 'no_anchor');
});

test('rejects when only the anchor was read', () => {
  const result = parseCollectorShot([line('BLB • EN', 220)]);

  assert.equal(result.info, null);
  assert.equal(result.rejectReason, 'no_number');
});

test('reads the anchor with rarity fused at the end of the line', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN R', 220),
  ]);

  assert.equal(result.info?.setCode, 'blb');
  assert.equal(result.info?.collectorNumber, '64');
  assert.equal(result.candidate?.rule, 'strict');
});

test('reads the anchor with rarity and space separator', () => {
  const result = parseCollectorShot([
    line('064/280', 200),
    line('BLB EN R', 220),
  ]);

  assert.equal(result.info?.setCode, 'blb');
  assert.equal(result.info?.collectorNumber, '64');
  assert.equal(result.candidate?.rule, 'strict');
});

test('accepts each rarity letter in the anchor tail', () => {
  for (const rarity of ['C', 'U', 'R', 'M', 'S', 'L', 'P', 'T']) {
    const result = parseCollectorShot([
      line('R 0064', 200),
      line(`BLB • EN ${rarity}`, 220),
    ]);

    assert.equal(result.candidate?.rule, 'strict', rarity);
  }
});

test('rarity letter fused into the language is also a strict anchor', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • ENR', 220),
  ]);

  assert.equal(result.info?.setCode, 'blb');
  assert.equal(result.candidate?.rule, 'strict');
});

test('anchor remains strict without rarity (and with punctuation in the tail)', () => {
  const plain = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN', 220),
  ]);
  assert.equal(plain.candidate?.rule, 'strict');

  const dotted = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN.', 220),
  ]);
  assert.equal(dotted.candidate?.rule, 'strict');
});

test('does not treat a long tail as rarity (falls back to the loose rule)', () => {
  const longTail = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN RARITY', 220),
  ]);
  assert.equal(longTail.candidate?.rule, 'pair');

  const wordTail = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN XYZ', 220),
  ]);
  assert.equal(wordTail.candidate?.rule, 'pair');
});

test('anchor with rarity and no number above is no_number, not no_anchor', () => {
  const result = parseCollectorShot([line('BLB • EN R', 220)]);

  assert.equal(result.info, null);
  assert.equal(result.rejectReason, 'no_number');
});

test('fixes O in place of zero', () => {
  const result = parseCollectorShot([
    line('R O064', 200),
    line('BLB • EN', 220),
  ]);

  assert.equal(result.info?.collectorNumber, '64');
});

test('lowercases the suffix (0317Z -> 317z)', () => {
  const result = parseCollectorShot([
    line('R 0317Z', 200),
    line('MH3 • EN', 220),
  ]);

  assert.equal(result.info?.collectorNumber, '317z');
});

test('prefers the anchor with larger text when another card is in the crop', () => {
  const result = parseCollectorShot([
    line('R 0064', 100, 10),
    line('BLB • EN', 120, 10),
    line('R 0125', 200, 30),
    line('FDN • EN', 230, 30),
  ]);

  assert.equal(result.info?.setCode, 'fdn');
  assert.equal(result.info?.collectorNumber, '125');
});

test('does not read rules text as a footer', () => {
  assert.equal(
    parseCollectorShot([line('DEAL 3 DAMAGE TO ANY TARGET', 100)]).rejectReason,
    'no_anchor',
  );
});

test('normalizeCollectorNumber strips leading zeros and suffixes', () => {
  assert.equal(normalizeCollectorNumber('0064'), '64');
  assert.equal(normalizeCollectorNumber('0317Z'), '317z');
  assert.equal(normalizeCollectorNumber('1410★'), '1410★');
});

test('exposes candidates with the rule that found them', () => {
  const result = parseCollectorShot([
    line('R 0064', 200),
    line('BLB • EN', 220),
  ]);

  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].rule, 'strict');
  assert.equal(result.candidates[0].number, '0064');
  assert.deepEqual(result.candidate, result.candidates[0]);
});

test('loose reading also reports the rule used', () => {
  const result = parseCollectorShot([
    line('064/280 R', 200),
    line('DMU e EN', 220),
  ]);

  assert.equal(result.candidates[0]?.rule, 'pair');
});
