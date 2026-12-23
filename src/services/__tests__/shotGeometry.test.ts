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
    name: 'small Android',
    viewport: { width: 360, height: 800 },
    photo: { width: 3000, height: 4000 },
  },
  {
    name: '4:3 tablet',
    viewport: { width: 768, height: 1024 },
    photo: { width: 3024, height: 4032 },
  },
];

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
  assert.ok(variant, `variant ${id} should exist`);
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
  test(`${name}: base crop covers the guide window`, () => {
    const base = findVariant(buildShotVariants(viewport, photo), 'base');
    const window = viewRectToPhotoRect(
      windowForCardScale(viewport, 1),
      viewport,
      photo,
    );

    assert.ok(
      contains(base.rect, window),
      'the footer window must fit in the base crop',
    );
    const heightShare = window.height / base.rect.height;
    assert.ok(
      heightShare > 0.6,
      `window occupies ${(heightShare * 100).toFixed(0)}% of the height`,
    );
  });

  test(`${name}: scale variants cover cards larger and smaller than the guide`, () => {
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
      'the "closer" variant must cover the window of a card 15% larger',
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
      'the "farther" variant must cover the window of a card 15% smaller',
    );
  });

  test(`${name}: wide crop is the safety net for a small card`, () => {
    const wide = findVariant(buildShotVariants(viewport, photo), 'wide');
    const tiny = viewRectToPhotoRect(
      windowForCardScale(viewport, 0.55),
      viewport,
      photo,
    );

    assert.ok(
      contains(wide.rect, tiny),
      'the small card must fall inside the wide crop',
    );
  });

  test(`${name}: title band covers the title at every scale`, () => {
    const band = viewRectToPhotoRect(titleBandRect(viewport), viewport, photo);

    for (const scale of [0.85, 1, 1.15]) {
      const titleWindow = viewRectToPhotoRect(
        titleWindowForCardScale(viewport, scale),
        viewport,
        photo,
      );

      assert.ok(
        contains(band, titleWindow),
        `a card title at ${scale}× must fit in the band`,
      );
    }

    assert.ok(band.x >= 0 && band.y >= 0);
    assert.ok(band.x + band.width <= photo.width);
    assert.ok(band.y + band.height <= photo.height);
  });

  test(`${name}: no crop exceeds the photo bounds`, () => {
    for (const variant of buildShotVariants(viewport, photo)) {
      assert.ok(variant.rect.width > 0 && variant.rect.height > 0);
      assert.ok(variant.rect.x >= 0 && variant.rect.y >= 0);
      assert.ok(variant.rect.x + variant.rect.width <= photo.width);
      assert.ok(variant.rect.y + variant.rect.height <= photo.height);
    }
  });
}

test('the base crop is much tighter than the old 24% band of the photo', () => {
  const viewport = { width: 390, height: 844 };
  const photo = { width: 3024, height: 4032 };
  const base = findVariant(buildShotVariants(viewport, photo), 'base');

  assert.ok(
    base.rect.height <= photo.height * 0.12,
    `crop height = ${((base.rect.height / photo.height) * 100).toFixed(1)}% of the photo`,
  );
});

test('the ladder starts with the card fitted to the guide and ends with the wide crop', () => {
  const ids = buildShotVariants(
    { width: 390, height: 844 },
    { width: 3024, height: 4032 },
  ).map((variant) => variant.id);

  assert.deepEqual(ids, ['base', 'closer', 'farther', 'contrast', 'wide']);
});

test('vertical coverMapping is identity when preview and photo share the same ratio', () => {
  const mapping = coverMapping(
    { width: 768, height: 1024 },
    { width: 3024, height: 4032 },
  );

  assert.ok(
    Math.abs(mapping.offsetY) < 1e-6,
    'there should be no vertical margin left over',
  );
  assert.ok(
    Math.abs(mapping.offsetX) < 1e-6,
    'there should be no horizontal margin left over',
  );
  assert.ok(mapping.scale > 0);
});

test('coverMapping crops the photo sides on a 19.5:9 screen', () => {
  const mapping = coverMapping(
    { width: 390, height: 844 },
    { width: 3024, height: 4032 },
  );

  assert.ok(
    mapping.offsetX < 0,
    'the photo is wider than the screen: lateral cropping is expected',
  );
  assert.ok(
    Math.abs(mapping.offsetY) < 1e-6,
    'the photo height fills the entire screen',
  );
});

test('invalid dimensions produce no crops', () => {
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
