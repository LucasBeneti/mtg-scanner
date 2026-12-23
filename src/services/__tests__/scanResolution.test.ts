import assert from 'node:assert/strict';
import test from 'node:test';
import type { ScryfallCard } from '../../types/card.ts';
import { pickRescueCandidate } from '../candidateRanking.ts';
import {
  cardNameMatchesTitle,
  CATALOG_MATCH_THRESHOLD,
  createNameMatcher,
} from '../cardTitle.ts';
import { normalizeCollectorNumber } from '../collectorParser.ts';
import { createSetCodeIndex } from '../setCodeRepair.ts';
import {
  createScanResolver,
  LookupTransportError,
  type CardCache,
  type CardRef,
  type ScanHypothesis,
  type ScanRules,
  type ScryfallGateway,
} from '../scanResolution.ts';

const CATALOG_NAMES = [
  'Thorin, Mountain-king',
  'Card Alpha',
  'Card Beta',
  'Another Card',
];

const RULES = makeRules(['blb', 'hob', 'mkm', 'dmu', 'fdn']);

function makeRules(
  knownSets: readonly string[],
  names: readonly string[] = CATALOG_NAMES,
): ScanRules {
  const sets = createSetCodeIndex(knownSets);
  const matcher = createNameMatcher(names);

  return {
    normalizeCollectorNumber,
    pickRescueCandidate: (hypotheses) => {
      const picked = pickRescueCandidate(
        hypotheses.map((hypothesis, index) => ({
          setCode: hypothesis.setCode,
          collectorNumber: hypothesis.collectorNumber,
          rawSetCode: hypothesis.rawSetCode ?? hypothesis.setCode,
          setRepaired: hypothesis.setRepaired ?? false,
          setKnown: hypothesis.setKnown ?? false,
          rule: null,
          rank: index + 1,
        })),
      );

      if (!picked) {
        return null;
      }

      return {
        setCode: picked.setCode,
        collectorNumber: picked.collectorNumber,
        rawSetCode: picked.rawSetCode,
        setRepaired: picked.setRepaired,
        setKnown: picked.setKnown,
      };
    },
    titleMatches: (title, cardName) => cardNameMatchesTitle(title, cardName),
    canonicalNameForTitle: (title, setCode) => {
      const normalizedSet = setCode.trim().toLowerCase();

      if (!sets.isKnown(normalizedSet)) {
        return null;
      }

      const match = matcher.find(title);

      if (!match || match.similarity < CATALOG_MATCH_THRESHOLD) {
        return null;
      }

      return match.name;
    },
  };
}

function card(
  name: string,
  set: string,
  collectorNumber: string,
): ScryfallCard {
  return {
    id: `${set}-${collectorNumber}`,
    name,
    lang: 'en',
    released_at: '2024-01-01',
    uri: `https://api.scryfall.com/cards/${set}/${collectorNumber}`,
    scryfall_uri: `https://scryfall.com/card/${set}/${collectorNumber}`,
    layout: 'normal',
    type_line: 'Creature',
    set,
    set_name: set.toUpperCase(),
    collector_number: collectorNumber,
    rarity: 'common',
    prices: {
      usd: '1.00',
      usd_foil: null,
      usd_etched: null,
      eur: null,
      eur_foil: null,
      tix: null,
    },
  };
}

function keyOf(ref: CardRef): string {
  return `${ref.setCode}:${ref.collectorNumber}`;
}

function hyp(
  setCode: string,
  collectorNumber: string,
  extra: Partial<ScanHypothesis> = {},
): ScanHypothesis {
  return { setCode, collectorNumber, ...extra };
}

class FakeCache implements CardCache {
  cards = new Map<string, ScryfallCard>();
  gets: string[] = [];
  puts: string[] = [];

  constructor(seed: Record<string, ScryfallCard> = {}) {
    for (const [key, value] of Object.entries(seed)) {
      this.cards.set(key, value);
    }
  }

  async get(ref: CardRef): Promise<ScryfallCard | null> {
    const key = keyOf(ref);
    this.gets.push(key);
    return this.cards.get(key) ?? null;
  }

  async put(ref: CardRef, value: ScryfallCard): Promise<void> {
    const key = keyOf(ref);
    this.puts.push(key);
    this.cards.set(key, value);
  }
}

class FakeGateway implements ScryfallGateway {
  calls: string[] = [];
  collectionCalls: CardRef[][] = [];
  single = new Map<string, ScryfallCard | Error>();
  named = new Map<string, ScryfallCard | Error>();
  collectionResult: readonly ScryfallCard[] | Error = [];

  async bySetAndNumber(ref: CardRef): Promise<ScryfallCard | null> {
    const key = keyOf(ref);
    this.calls.push(`single:${key}`);
    const result = this.single.get(key);

    if (result instanceof Error) {
      throw result;
    }

    return result ?? null;
  }

  async byNameInSet(
    exactName: string,
    setCode: string,
  ): Promise<ScryfallCard | null> {
    const key = `${setCode}:${exactName}`;
    this.calls.push(`named:${key}`);
    const result = this.named.get(key);

    if (result instanceof Error) {
      throw result;
    }

    return result ?? null;
  }

  async collection(
    identifiers: readonly CardRef[],
  ): Promise<readonly ScryfallCard[]> {
    this.calls.push(`collection:${identifiers.length}`);
    this.collectionCalls.push(
      identifiers.map((ref) => ({
        setCode: ref.setCode,
        collectorNumber: ref.collectorNumber,
      })),
    );

    if (this.collectionResult instanceof Error) {
      throw this.collectionResult;
    }

    return this.collectionResult;
  }
}

function setup(seed: Record<string, ScryfallCard> = {}) {
  const gateway = new FakeGateway();
  const cache = new FakeCache(seed);
  const resolver = createScanResolver({
    scryfall: gateway,
    cache,
    rules: RULES,
  });

  return { gateway, cache, resolver };
}

test('accepted auto resolves from the first hypothesis cache without network', async () => {
  const { gateway, cache, resolver } = setup({
    'blb:64': card('Card Alpha', 'blb', '64'),
  });

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: true,
    reading: { setCode: 'BLB', collectorNumber: '0064' },
    hypotheses: [hyp('blb', '64', { setKnown: true })],
  });

  assert.equal(outcome.status, 'found');
  assert.equal(outcome.status === 'found' && outcome.fromCache, true);
  assert.equal(outcome.status === 'found' && outcome.candidateRank, 1);
  assert.equal(outcome.candidatesTried, 1);
  assert.deepEqual(gateway.calls, []);
  assert.deepEqual(cache.gets, ['blb:64']);
});

test('without a title, a secondary hypothesis cache does not shorten the lookup', async () => {
  const { gateway, cache, resolver } = setup({
    'mkm:64': card('Card Beta', 'mkm', '64'),
  });

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: true,
    reading: { setCode: 'blb', collectorNumber: '64' },
    hypotheses: [
      hyp('blb', '64', { setKnown: true }),
      hyp('mkm', '64', { setKnown: true }),
    ],
  });

  assert.equal(outcome.status, 'unresolved');
  assert.deepEqual(gateway.calls, ['collection:2', 'single:blb:64']);
  assert.deepEqual(cache.gets, ['blb:64', 'blb:64']);
});

test('with a title, a contradicted cache is ignored and the next hypothesis wins', async () => {
  const { gateway, resolver } = setup({
    'hob:14': card('Card Alpha', 'hob', '14'),
    'hob:114': card('Thorin, Mountain-king', 'hob', '114'),
  });

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: true,
    reading: { setCode: 'hob', collectorNumber: '14' },
    hypotheses: [
      hyp('hob', '14', { setKnown: true }),
      hyp('hob', '114', { setKnown: true }),
    ],
    titleText: 'Thorin, Mountain-king',
  });

  assert.equal(outcome.status, 'found');
  assert.equal(outcome.status === 'found' && outcome.card.id, 'hob-114');
  assert.equal(outcome.status === 'found' && outcome.fromCache, true);
  assert.equal(outcome.candidateRank, 2);
  assert.deepEqual(gateway.calls, []);
});

test('a collection with all hypotheses; matches by content and confidence order', async () => {
  const { gateway, cache, resolver } = setup();
  const first = card('Card Alpha', 'blb', '64');
  const second = card('Card Beta', 'mkm', '64');
  gateway.collectionResult = [second, first];

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: true,
    reading: { setCode: 'blb', collectorNumber: '64' },
    hypotheses: [
      hyp('blb', '64', { setKnown: true }),
      hyp('mkm', '64', { setKnown: true }),
    ],
  });

  assert.equal(outcome.status, 'found');
  assert.equal(outcome.status === 'found' && outcome.card.id, 'blb-64');
  assert.equal(outcome.candidateRank, 1);
  assert.equal(outcome.fromCache, false);
  assert.equal(gateway.collectionCalls.length, 1);
  assert.deepEqual(gateway.collectionCalls[0].map(keyOf), ['blb:64', 'mkm:64']);
  assert.ok(cache.puts.includes('blb:64'));
  assert.ok(cache.puts.includes('mkm:64'));
});

test('title contradicts the hit and name fallback searches the hit set', async () => {
  const { gateway, resolver } = setup();
  gateway.collectionResult = [card('Card Alpha', 'hob', '14')];
  gateway.named.set(
    'hob:Thorin, Mountain-king',
    card('Thorin, Mountain-king', 'hob', '114'),
  );

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: true,
    reading: { setCode: 'hob', collectorNumber: '14' },
    hypotheses: [hyp('hob', '14', { setKnown: true })],
    titleText: 'Thorin, Mountain-king',
  });

  assert.equal(outcome.status, 'found');
  assert.equal(outcome.status === 'found' && outcome.card.id, 'hob-114');
  assert.equal(outcome.titleFallback, true);
  assert.equal(outcome.candidateRank, null);
  assert.deepEqual(gateway.calls, [
    'collection:1',
    'named:hob:Thorin, Mountain-king',
  ]);
});

test('title fallback failure is swallowed and accepts the contradicted hit', async () => {
  const { gateway, resolver } = setup();
  gateway.collectionResult = [card('Card Alpha', 'hob', '14')];
  gateway.named.set(
    'hob:Thorin, Mountain-king',
    new LookupTransportError('network'),
  );

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: true,
    reading: { setCode: 'hob', collectorNumber: '14' },
    hypotheses: [hyp('hob', '14', { setKnown: true })],
    titleText: 'Thorin, Mountain-king',
  });

  assert.equal(outcome.status, 'found');
  assert.equal(outcome.status === 'found' && outcome.card.id, 'hob-14');
  assert.equal(outcome.titleFallback, false);
  assert.equal(outcome.titleMismatch, true);
  assert.equal(outcome.candidateRank, 1);
});

test('fallback failure with no hit falls back to the reading single lookup', async () => {
  const { gateway, resolver } = setup();
  gateway.collectionResult = [];
  gateway.named.set(
    'hob:Thorin, Mountain-king',
    new LookupTransportError('rate_limited', 429),
  );
  gateway.single.set('hob:14', card('Card Alpha', 'hob', '14'));

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: true,
    reading: { setCode: 'hob', collectorNumber: '14' },
    hypotheses: [hyp('hob', '14', { setKnown: true })],
    titleText: 'Thorin, Mountain-king',
  });

  assert.equal(outcome.status, 'found');
  assert.equal(outcome.status === 'found' && outcome.card.id, 'hob-14');
  assert.equal(outcome.titleFallback, false);
  assert.equal(outcome.titleMismatch, false);
  assert.deepEqual(gateway.calls, [
    'collection:1',
    'named:hob:Thorin, Mountain-king',
    'single:hob:14',
  ]);
});

test('collection error is terminal and does not trigger title fallback', async () => {
  const { gateway, resolver } = setup();
  gateway.collectionResult = new LookupTransportError('http_error', 500);

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: true,
    reading: { setCode: 'hob', collectorNumber: '14' },
    hypotheses: [hyp('hob', '14', { setKnown: true })],
    titleText: 'Thorin, Mountain-king',
  });

  assert.equal(outcome.status, 'unresolved');
  assert.equal(
    outcome.status === 'unresolved' && outcome.problem,
    'http_error',
  );
  assert.equal(outcome.status === 'unresolved' && outcome.httpStatus, 500);
  assert.equal(outcome.attempted, true);
  assert.deepEqual(gateway.calls, ['collection:1']);
});

test('not_found in the single lookup returns the normalized reading', async () => {
  const { resolver } = setup();

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: true,
    reading: { setCode: 'BLB', collectorNumber: '0064' },
    hypotheses: [hyp('blb', '64', { setKnown: true })],
  });

  assert.equal(outcome.status, 'unresolved');
  assert.equal(outcome.status === 'unresolved' && outcome.problem, 'not_found');
  assert.equal(outcome.status === 'unresolved' && outcome.httpStatus, 404);
  assert.equal(outcome.attempted, true);
  assert.deepEqual(outcome.reading, { setCode: 'blb', collectorNumber: '64' });
});

test('rejected rescue does neither cache nor network read', async () => {
  const { gateway, cache, resolver } = setup();

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: false,
    reading: { setCode: 'blb', collectorNumber: '64' },
    hypotheses: [
      hyp('blb', '64', { setKnown: true }),
      hyp('mkm', '64', { setKnown: true }),
    ],
  });

  assert.equal(outcome.status, 'unresolved');
  assert.equal(outcome.attempted, false);
  assert.equal(outcome.status === 'unresolved' && outcome.httpStatus, null);
  assert.equal(outcome.candidatesTried, 2);
  assert.deepEqual(outcome.reading, { setCode: 'blb', collectorNumber: '64' });
  assert.deepEqual(gateway.calls, []);
  assert.deepEqual(cache.gets, []);
});

test('rescue with a single real printing uses it as the primary reading', async () => {
  const { gateway, resolver } = setup();
  gateway.collectionResult = [];
  gateway.single.set('blb:64', card('Card Alpha', 'blb', '64'));

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: false,
    reading: null,
    hypotheses: [hyp('zzz', '1'), hyp('blb', '64', { setKnown: true })],
  });

  assert.equal(outcome.status, 'found');
  assert.equal(outcome.status === 'found' && outcome.card.id, 'blb-64');
  assert.equal(outcome.candidatesTried, 2);
  assert.deepEqual(gateway.calls, ['collection:2', 'single:blb:64']);
});

test('set_repaired comes from the winning hypothesis', async () => {
  const { gateway, resolver } = setup();
  gateway.collectionResult = [card('Card Alpha', 'blb', '64')];

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: true,
    reading: { setCode: 'bl8', collectorNumber: '64' },
    hypotheses: [
      hyp('blb', '64', {
        setKnown: true,
        setRepaired: true,
        rawSetCode: 'bl8',
      }),
    ],
  });

  assert.equal(outcome.status, 'found');
  assert.equal(outcome.setRepaired, true);
});

test('manual normalizes the reading and only does the single lookup', async () => {
  const { gateway, resolver } = setup();
  gateway.single.set('blb:64', card('Card Alpha', 'blb', '64'));

  const outcome = await resolver.resolve({
    kind: 'manual',
    reading: { setCode: 'BLB', collectorNumber: '0064' },
  });

  assert.equal(outcome.status, 'found');
  assert.equal(outcome.candidatesTried, 1);
  assert.equal(outcome.candidateRank, null);
  assert.equal(outcome.fromCache, false);
  assert.deepEqual(gateway.calls, ['single:blb:64']);
});

test('manual uses cache before network', async () => {
  const { gateway, resolver } = setup({
    'blb:64': card('Card Alpha', 'blb', '64'),
  });

  const outcome = await resolver.resolve({
    kind: 'manual',
    reading: { setCode: 'blb', collectorNumber: '64' },
  });

  assert.equal(outcome.status, 'found');
  assert.equal(outcome.fromCache, true);
  assert.equal(outcome.candidatesTried, 1);
  assert.deepEqual(gateway.calls, []);
});

test('transport errors are classified into problem and httpStatus', async () => {
  for (const [error, problem, httpStatus] of [
    [new LookupTransportError('rate_limited', 429), 'rate_limited', 429],
    [new LookupTransportError('http_error', 503), 'http_error', 503],
    [new LookupTransportError('network'), 'network', null],
    [new Error('boom'), 'network', null],
  ] as const) {
    const { gateway, resolver } = setup();
    gateway.single.set('blb:64', error);

    const outcome = await resolver.resolve({
      kind: 'manual',
      reading: { setCode: 'blb', collectorNumber: '64' },
    });

    assert.equal(outcome.status, 'unresolved');
    assert.equal(outcome.status === 'unresolved' && outcome.problem, problem);
    assert.equal(
      outcome.status === 'unresolved' && outcome.httpStatus,
      httpStatus,
    );
    assert.equal(outcome.attempted, true);
  }
});

test('normalizes, deduplicates, and caps hypotheses at six', async () => {
  const { gateway, resolver } = setup();
  gateway.collectionResult = [];

  const hypotheses: ScanHypothesis[] = [
    hyp('BLB', '0064'),
    hyp('blb', '64'),
    ...Array.from({ length: 7 }, (_, index) => hyp('blb', String(index + 1))),
  ];

  const outcome = await resolver.resolve({
    kind: 'scan',
    confirmed: true,
    reading: { setCode: 'blb', collectorNumber: '64' },
    hypotheses,
  });

  assert.equal(outcome.status, 'unresolved');
  assert.equal(outcome.candidatesTried, 6);
  assert.equal(gateway.collectionCalls[0].length, 6);
  assert.deepEqual(gateway.collectionCalls[0].map(keyOf), [
    'blb:64',
    'blb:1',
    'blb:2',
    'blb:3',
    'blb:4',
    'blb:5',
  ]);
});
