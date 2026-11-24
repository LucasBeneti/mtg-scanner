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

test('luma respeita a ordem de canais do iOS (BGRA)', () => {
  const image = bgraImage([
    [0, 0, 255, 255], // vermelho
    [255, 255, 255, 255], // branco
    [0, 0, 0, 255], // preto
  ]);

  const luma = lumaOf(image);

  assert.ok(luma[0] > 70 && luma[0] < 90, `vermelho ~76, veio ${luma[0]}`);
  assert.equal(luma[1], 255);
  assert.equal(luma[2], 0);
});

test('luma respeita a ordem de canais do Android (RGBA)', () => {
  const image: RawImageData = {
    data: new Uint8Array([0, 0, 255, 255]),
    width: 1,
    height: 1,
    pixelFormat: 'RGBA',
  };

  assert.ok(lumaOf(image)[0] > 20 && lumaOf(image)[0] < 40);
});

test('estica o histograma entre os percentis', () => {
  const gray = new Uint8Array(100);

  // 98 pixels entre 100 e 150, mais 1 preto e 1 branco isolados (ruído).
  for (let index = 1; index < 99; index += 1) {
    gray[index] = 100 + Math.round((index / 98) * 50);
  }

  const stretched = percentileStretch(gray);

  assert.equal(stretched[1], 0, 'o valor do percentil baixo vira preto');
  assert.ok(stretched[98] >= 250, 'o valor do percentil alto vira branco');
  assert.equal(stretched[0], 0, 'ruído abaixo do percentil não estoura');
});

test('não estica quando a faixa dinâmica é pequena demais', () => {
  const gray = new Uint8Array(64).fill(120);
  const stretched = percentileStretch(gray);

  assert.equal(stretched[0], 120, 'imagem chapada não deve virar ruído amplificado');
});

test('unsharp preserva o tamanho e não estoura os limites', () => {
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

test('blurScore distingue imagem nítida de imagem chapada', () => {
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

test('enhanceRawImage devolve cinza opaco no mesmo formato de pixel', () => {
  const image = bgraImage([
    [100, 100, 100, 0],
    [150, 150, 150, 0],
  ]);

  const enhanced = enhanceRawImage(image);

  assert.equal(enhanced.length, image.data.length);
  assert.equal(enhanced[3], 255, 'alpha precisa virar opaco (BGRA)');
  assert.equal(enhanced[0], enhanced[2], 'b e r iguais = cinza');
  assert.equal(enhanced[1], enhanced[0], 'g igual = cinza');
});

test('enhanceRawImage não modifica o buffer original', () => {
  const image = bgraImage([[100, 100, 100, 0]]);
  const before = Array.from(image.data);

  enhanceRawImage(image);

  assert.deepEqual(Array.from(image.data), before);
});
