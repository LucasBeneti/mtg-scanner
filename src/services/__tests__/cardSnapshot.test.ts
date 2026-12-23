import assert from 'node:assert/strict';
import test from 'node:test';
import type { ScryfallCard } from '../../types/card.ts';
import {
  buildCardSnapshot,
  getCardImageUriLarge,
  withSnapshotImageUris,
} from '../../utils/cardSnapshot.ts';

function card(overrides: Partial<ScryfallCard> = {}): ScryfallCard {
  return {
    id: 'card-id',
    name: 'Test Card',
    lang: 'en',
    released_at: '2024-01-01',
    uri: 'https://api.scryfall.com/cards/card-id',
    scryfall_uri: 'https://scryfall.com/card/tst/1',
    layout: 'normal',
    type_line: 'Creature — Test',
    set: 'tst',
    set_name: 'Test Set',
    collector_number: '1',
    rarity: 'common',
    prices: {
      usd: null,
      usd_foil: null,
      usd_etched: null,
      eur: null,
      eur_foil: null,
      tix: null,
    },
    ...overrides,
  };
}

test('large uses the largest available image and falls back to normal', () => {
  const withLarge = card({
    image_uris: {
      normal: 'https://img/normal/a.jpg',
      large: 'https://img/large/a.jpg',
    },
  });
  assert.equal(getCardImageUriLarge(withLarge), 'https://img/large/a.jpg');

  const normalOnly = card({
    image_uris: { normal: 'https://img/normal/a.jpg' },
  });
  assert.equal(getCardImageUriLarge(normalOnly), 'https://img/normal/a.jpg');

  const withoutImages = card();
  assert.equal(getCardImageUriLarge(withoutImages), null);
});

test('large considers the first face of double-faced cards', () => {
  const doubleFaced = card({
    card_faces: [
      {
        name: 'Front',
        image_uris: {
          normal: 'https://img/normal/front.jpg',
          large: 'https://img/large/front.jpg',
        },
      },
    ],
  });

  assert.equal(getCardImageUriLarge(doubleFaced), 'https://img/large/front.jpg');
});

test('new snapshot stores the large image', () => {
  const snapshot = buildCardSnapshot(
    card({
      image_uris: {
        normal: 'https://img/normal/a.jpg',
        large: 'https://img/large/a.jpg',
      },
    }),
  );

  assert.equal(snapshot.imageUriNormal, 'https://img/normal/a.jpg');
  assert.equal(snapshot.imageUriLarge, 'https://img/large/a.jpg');
});

test('backfill updates only images and preserves the rest of the snapshot', () => {
  const original = JSON.stringify({
    id: 'card-id',
    name: 'Nome congelado',
    printedName: 'Nome impresso',
    setCode: 'tst',
    setName: 'Test Set',
    collectorNumber: '1',
    rarity: 'rare',
    typeLine: 'Creature',
    imageUriNormal: 'https://img/normal/old.jpg',
    finishes: ['normal', 'foil'],
  });

  const updated = JSON.parse(
    withSnapshotImageUris(original, {
      normal: 'https://img/normal/new.jpg',
      large: 'https://img/large/new.jpg',
    }),
  );

  assert.equal(updated.imageUriNormal, 'https://img/normal/new.jpg');
  assert.equal(updated.imageUriLarge, 'https://img/large/new.jpg');
  assert.equal(updated.name, 'Nome congelado');
  assert.equal(updated.printedName, 'Nome impresso');
  assert.equal(updated.rarity, 'rare');
  assert.deepEqual(updated.finishes, ['normal', 'foil']);
});

test('backfill does not erase existing URIs when the new one is null', () => {
  const original = JSON.stringify({
    id: 'card-id',
    name: 'Test Card',
    setCode: 'tst',
    setName: 'Test Set',
    collectorNumber: '1',
    rarity: 'common',
    typeLine: 'Creature',
    imageUriNormal: 'https://img/normal/a.jpg',
    imageUriLarge: 'https://img/large/a.jpg',
    finishes: ['normal'],
  });

  const updated = JSON.parse(
    withSnapshotImageUris(original, { normal: null, large: null }),
  );

  assert.equal(updated.imageUriNormal, 'https://img/normal/a.jpg');
  assert.equal(updated.imageUriLarge, 'https://img/large/a.jpg');
});

test('backfill returns the same JSON when nothing changed', () => {
  const original = JSON.stringify({
    id: 'card-id',
    name: 'Test Card',
    setCode: 'tst',
    setName: 'Test Set',
    collectorNumber: '1',
    rarity: 'common',
    typeLine: 'Creature',
    imageUriNormal: 'https://img/normal/a.jpg',
    finishes: ['normal'],
  });

  assert.equal(
    withSnapshotImageUris(original, {
      normal: 'https://img/normal/a.jpg',
      large: null,
    }),
    original,
  );
});

test('backfill ignores corrupted JSON', () => {
  const corrupted = '{"id":';

  assert.equal(
    withSnapshotImageUris(corrupted, {
      normal: 'https://img/normal/a.jpg',
      large: 'https://img/large/a.jpg',
    }),
    corrupted,
  );
});
