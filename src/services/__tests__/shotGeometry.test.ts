import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildShotVariants,
  cardFrameRect,
  collectorBoxRect,
  coverMapping,
  titleBandRect,
  titleBoxRect,
  viewRectToPhotoRect,
  type ShotVariantId,
} from '../shotGeometry.ts';
import type { Rect, Size } from '../../types/geometry.ts';

const DEVICES: { name: string; viewport: Size; photo: Size }[] = [
  {
    name: 'iPhone 14',
    viewport: { width: 390, height: 844 },
    photo: { width: 3024, height: 4032 },
  },
  {
    name: 'Pixel 7',
    viewport: { width: 412, height: 915 },
    photo: { width: 3000, height: 4000 },
  },
  {
    name: 'Android pequeno',
    viewport: { width: 360, height: 800 },
    photo: { width: 3000, height: 4000 },
  },
  {
    name: 'tablet 4:3',
    viewport: { width: 768, height: 1024 },
    photo: { width: 3024, height: 4032 },
  },
];

/** Janela do rodapé de uma carta cuja moldura é `cardScale` × a do guia. */
function windowForCardScale(viewport: Size, cardScale: number): Rect {
  const frame = cardFrameRect(viewport);
  const center = { x: viewport.width / 2, y: viewport.height / 2 };
  const box = collectorBoxRect(frame);

  return {
    x: center.x + (box.x - center.x) * cardScale,
    y: center.y + (box.y - center.y) * cardScale,
    width: box.width * cardScale,
    height: box.height * cardScale,
  };
}

/** Faixa do título de uma carta cuja moldura é `cardScale` × a do guia. */
function titleWindowForCardScale(viewport: Size, cardScale: number): Rect {
  const frame = cardFrameRect(viewport);
  const center = { x: viewport.width / 2, y: viewport.height / 2 };
  const box = titleBoxRect(frame);

  return {
    x: center.x + (box.x - center.x) * cardScale,
    y: center.y + (box.y - center.y) * cardScale,
    width: box.width * cardScale,
    height: box.height * cardScale,
  };
}

function findVariant(
  variants: ReturnType<typeof buildShotVariants>,
  id: ShotVariantId,
) {
  const variant = variants.find((candidate) => candidate.id === id);
  assert.ok(variant, `variante ${id} deveria existir`);
  return variant;
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

for (const { name, viewport, photo } of DEVICES) {
  test(`${name}: o recorte base cobre a janela do guia`, () => {
    const base = findVariant(buildShotVariants(viewport, photo), 'base');
    const window = viewRectToPhotoRect(
      windowForCardScale(viewport, 1),
      viewport,
      photo,
    );

    assert.ok(
      contains(base.rect, window),
      'a janela do rodapé precisa caber no recorte base',
    );
    const heightShare = window.height / base.rect.height;
    assert.ok(
      heightShare > 0.6,
      `janela ocupa ${(heightShare * 100).toFixed(0)}% da altura`,
    );
  });

  test(`${name}: variantes de escala cobrem carta maior e menor que o guia`, () => {
    const variants = buildShotVariants(viewport, photo);
    const closer = findVariant(variants, 'closer');
    const farther = findVariant(variants, 'farther');

    assert.ok(
      contains(
        closer.rect,
        viewRectToPhotoRect(
          windowForCardScale(viewport, 1.15),
          viewport,
          photo,
        ),
      ),
      'a variante "closer" precisa cobrir a janela de uma carta 15% maior',
    );
    assert.ok(
      contains(
        farther.rect,
        viewRectToPhotoRect(
          windowForCardScale(viewport, 0.85),
          viewport,
          photo,
        ),
      ),
      'a variante "farther" precisa cobrir a janela de uma carta 15% menor',
    );
  });

  test(`${name}: o recorte amplo é a rede de segurança para carta pequena`, () => {
    const wide = findVariant(buildShotVariants(viewport, photo), 'wide');
    const tiny = viewRectToPhotoRect(
      windowForCardScale(viewport, 0.55),
      viewport,
      photo,
    );

    assert.ok(
      contains(wide.rect, tiny),
      'a carta pequena precisa cair no recorte amplo',
    );
  });

  test(`${name}: a faixa do título cobre o título em todas as escalas`, () => {
    const band = viewRectToPhotoRect(titleBandRect(viewport), viewport, photo);

    for (const scale of [0.85, 1, 1.15]) {
      const titleWindow = viewRectToPhotoRect(
        titleWindowForCardScale(viewport, scale),
        viewport,
        photo,
      );

      assert.ok(
        contains(band, titleWindow),
        `o título de uma carta ${scale}× precisa caber na faixa`,
      );
    }

    assert.ok(band.x >= 0 && band.y >= 0);
    assert.ok(band.x + band.width <= photo.width);
    assert.ok(band.y + band.height <= photo.height);
  });

  test(`${name}: nenhum recorte passa dos limites da foto`, () => {
    for (const variant of buildShotVariants(viewport, photo)) {
      assert.ok(variant.rect.width > 0 && variant.rect.height > 0);
      assert.ok(variant.rect.x >= 0 && variant.rect.y >= 0);
      assert.ok(variant.rect.x + variant.rect.width <= photo.width);
      assert.ok(variant.rect.y + variant.rect.height <= photo.height);
    }
  });
}

test('o recorte base é bem mais justo que a antiga faixa de 24% da foto', () => {
  const viewport = { width: 390, height: 844 };
  const photo = { width: 3024, height: 4032 };
  const base = findVariant(buildShotVariants(viewport, photo), 'base');

  assert.ok(
    base.rect.height <= photo.height * 0.12,
    `altura do recorte = ${((base.rect.height / photo.height) * 100).toFixed(1)}% da foto`,
  );
});

test('a escada começa pela carta encaixada no guia e termina no recorte amplo', () => {
  const ids = buildShotVariants(
    { width: 390, height: 844 },
    { width: 3024, height: 4032 },
  ).map((variant) => variant.id);

  assert.deepEqual(ids, ['base', 'closer', 'farther', 'contrast', 'wide']);
});

test('coverMapping vertical é identidade quando preview e foto têm a mesma proporção', () => {
  const mapping = coverMapping(
    { width: 768, height: 1024 },
    { width: 3024, height: 4032 },
  );

  assert.ok(
    Math.abs(mapping.offsetY) < 1e-6,
    'não deveria sobrar sobra vertical',
  );
  assert.ok(
    Math.abs(mapping.offsetX) < 1e-6,
    'não deveria sobrar sobra horizontal',
  );
  assert.ok(mapping.scale > 0);
});

test('coverMapping recorta as laterais da foto em tela 19.5:9', () => {
  const mapping = coverMapping(
    { width: 390, height: 844 },
    { width: 3024, height: 4032 },
  );

  assert.ok(
    mapping.offsetX < 0,
    'a foto é mais larga que a tela: sobra corte lateral',
  );
  assert.ok(
    Math.abs(mapping.offsetY) < 1e-6,
    'a altura da foto preenche a tela inteira',
  );
});

test('dimensões inválidas não geram recortes', () => {
  assert.deepEqual(
    buildShotVariants({ width: 0, height: 0 }, { width: 0, height: 0 }),
    [],
  );
  assert.deepEqual(
    buildShotVariants(
      { width: 390, height: 844 },
      { width: Number.NaN, height: 1000 },
    ),
    [],
  );
});
