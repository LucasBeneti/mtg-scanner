import assert from 'node:assert/strict';
import test from 'node:test';
import {
  blurScore,
  enhanceRawImage,
  lumaOf,
  percentileStretch,
  unsharpMask,
  type RawImageData,
} from '../ocrPreprocess.ts';

function bgraImage(colors: [number, number, number, number][]): RawImageData {
  const data = new Uint8Array(colors.length * 4);

  colors.forEach(([b, g, r, a], index) => {
    data.set([b, g, r, a], index * 4);
  });

  return { data, width: colors.length, height: 1, pixelFormat: 'BGRA' };
}

test('luma respects iOS channel order (BGRA)', () => {
  const image = bgraImage([
    [0, 0, 255, 255], // red
    [255, 255, 255, 255], // white
    [0, 0, 0, 255], // black
  ]);

  const luma = lumaOf(image);

  assert.ok(luma[0] > 70 && luma[0] < 90, `vermelho ~76, veio ${luma[0]}`);
  assert.equal(luma[1], 255);
  assert.equal(luma[2], 0);
});

test('luma respects Android channel order (RGBA)', () => {
  const image: RawImageData = {
    data: new Uint8Array([0, 0, 255, 255]),
    width: 1,
    height: 1,
    pixelFormat: 'RGBA',
  };

  assert.ok(lumaOf(image)[0] > 20 && lumaOf(image)[0] < 40);
});

test('stretches the histogram between percentiles', () => {
  const gray = new Uint8Array(100);

  // 98 pixels between 100 and 150, plus 1 isolated black and 1 isolated white (noise).
  for (let index = 1; index < 99; index += 1) {
    gray[index] = 100 + Math.round((index / 98) * 50);
  }

  const stretched = percentileStretch(gray);

  assert.equal(stretched[1], 0, 'the low percentile value becomes black');
  assert.ok(stretched[98] >= 250, 'the high percentile value becomes white');
  assert.equal(stretched[0], 0, 'noise below the percentile does not overflow');
});

test('does not stretch when dynamic range is too small', () => {
  const gray = new Uint8Array(64).fill(120);
  const stretched = percentileStretch(gray);

  assert.equal(stretched[0], 120, 'a flat image must not become amplified noise');
});

test('unsharp preserves size and stays within bounds', () => {
  const width = 5;
  const height = 5;
  const gray = new Uint8Array(width * height).fill(128);
  gray[12] = 200;

  const sharpened = unsharpMask(gray, width, height);

  assert.equal(sharpened.length, gray.length);
  for (const value of sharpened) {
    assert.ok(value >= 0 && value <= 255);
  }
  assert.ok(sharpened[12] >= gray[12], 'a borda ganha destaque');
});

test('blurScore distinguishes a sharp image from a flat one', () => {
  const size = 32;
  const flat = new Uint8Array(size * size).fill(128);
  const checker = new Uint8Array(size * size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      checker[y * size + x] = (x + y) % 2 === 0 ? 255 : 0;
    }
  }

  assert.equal(blurScore(flat, size, size), 0);
  assert.ok(blurScore(checker, size, size) > 1000);
});

test('enhanceRawImage returns opaque gray in the same pixel format', () => {
  const image = bgraImage([
    [100, 100, 100, 0],
    [150, 150, 150, 0],
  ]);

  const enhanced = enhanceRawImage(image);

  assert.equal(enhanced.length, image.data.length);
  assert.equal(enhanced[3], 255, 'alpha must become opaque (BGRA)');
  assert.equal(enhanced[0], enhanced[2], 'b e r iguais = cinza');
  assert.equal(enhanced[1], enhanced[0], 'g igual = cinza');
});

test('enhanceRawImage does not modify the original buffer', () => {
  const image = bgraImage([[100, 100, 100, 0]]);
  const before = Array.from(image.data);

  enhanceRawImage(image);

  assert.deepEqual(Array.from(image.data), before);
});
