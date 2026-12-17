import type { ScryfallCard } from '../types/card';

const MAX_HYPOTHESES = 6;

export interface CardRef {
  setCode: string;
  collectorNumber: string;
}

export interface ScanHypothesis extends CardRef {
  setRepaired?: boolean;
  rawSetCode?: string;
  setKnown?: boolean;
}

export type ScanRequest =
  | {
      kind: 'scan';
      confirmed: boolean;
      reading?: CardRef | null;
      hypotheses: readonly ScanHypothesis[];
      titleText?: string | null;
    }
  | {
      kind: 'manual';
      reading: CardRef;
    };

export type LookupProblem =
  | 'not_found'
  | 'rate_limited'
  | 'network'
  | 'http_error';

export type TransportProblem = Exclude<LookupProblem, 'not_found'>;

export interface ResolutionFacts {
  fromCache: boolean;
  candidateRank: number | null;
  candidatesTried: number;
  setRepaired: boolean;
  titleFallback: boolean;
  titleMismatch: boolean;
}

export interface FoundResolution extends ResolutionFacts {
  status: 'found';
  card: ScryfallCard;
}

export interface UnresolvedResolution extends ResolutionFacts {
  status: 'unresolved';
  problem: LookupProblem;
  httpStatus: number | null;
  attempted: boolean;
  reading: CardRef | null;
}

export type Resolution = FoundResolution | UnresolvedResolution;

export interface ScryfallGateway {
  bySetAndNumber(ref: CardRef): Promise<ScryfallCard | null>;
  byNameInSet(exactName: string, setCode: string): Promise<ScryfallCard | null>;
  collection(identifiers: readonly CardRef[]): Promise<readonly ScryfallCard[]>;
}

export interface CardCache {
  get(ref: CardRef): Promise<ScryfallCard | null>;
  put(ref: CardRef, card: ScryfallCard): Promise<void>;
}

export interface ScanRules {
  normalizeCollectorNumber(raw: string): string;
  pickRescueCandidate(
    hypotheses: readonly ScanHypothesis[],
  ): ScanHypothesis | null;
  titleMatches(title: string, cardName: string): boolean;
  /** Nome canônico do catálogo quando o Set existe e a similaridade passa do limiar. */
  canonicalNameForTitle(title: string, setCode: string): string | null;
}

export class LookupTransportError extends Error {
  problem: TransportProblem;
  httpStatus: number | null;

  constructor(problem: TransportProblem, httpStatus: number | null = null) {
    super(problem);
    this.name = 'LookupTransportError';
    this.problem = problem;
    this.httpStatus = httpStatus;
  }
}

export interface ScanResolverDeps {
  scryfall: ScryfallGateway;
  cache: CardCache;
  rules: ScanRules;
}

export interface ScanResolver {
  resolve(request: ScanRequest): Promise<Resolution>;
}

interface PreparedHypothesis extends CardRef {
  setRepaired: boolean;
  setKnown: boolean;
}

interface AutoPipelineInput {
  title: string | null;
  primary: CardRef;
  hypotheses: readonly PreparedHypothesis[];
  reading: CardRef | null;
}

const ZERO_FACTS: ResolutionFacts = {
  fromCache: false,
  candidateRank: null,
  candidatesTried: 0,
  setRepaired: false,
  titleFallback: false,
  titleMismatch: false,
};

export function createScanResolver({
  scryfall,
  cache,
  rules,
}: ScanResolverDeps): ScanResolver {
  function normalizeRef(raw: CardRef | null | undefined): CardRef | null {
    if (!raw) {
      return null;
    }

    const setCode = String(raw.setCode ?? '')
      .trim()
      .toLowerCase();
    const collectorNumber = rules.normalizeCollectorNumber(
      String(raw.collectorNumber ?? ''),
    );

    if (!setCode || !collectorNumber) {
      return null;
    }

    return { setCode, collectorNumber };
  }

  function refFromCard(card: ScryfallCard): CardRef {
    return {
      setCode: String(card.set ?? '')
        .trim()
        .toLowerCase(),
      collectorNumber: rules.normalizeCollectorNumber(
        String(card.collector_number ?? ''),
      ),
    };
  }

  function keyOf(ref: CardRef): string {
    return `${ref.setCode}:${ref.collectorNumber}`;
  }

  async function cacheGet(ref: CardRef): Promise<ScryfallCard | null> {
    try {
      return await cache.get(ref);
    } catch {
      return null;
    }
  }

  async function cachePut(ref: CardRef, card: ScryfallCard): Promise<void> {
    try {
      await cache.put(ref, card);
    } catch {}
  }

  function prepareHypotheses(
    request: Extract<ScanRequest, { kind: 'scan' }>,
    primarySetCode: string | null,
  ): PreparedHypothesis[] {
    const prepared: PreparedHypothesis[] = [];
    const seen = new Set<string>();

    for (const raw of request.hypotheses ?? []) {
      const ref = normalizeRef(raw);

      if (!ref) {
        continue;
      }

      const key = keyOf(ref);

      if (seen.has(key)) {
        continue;
      }

      seen.add(key);
      prepared.push({
        ...ref,
        setRepaired:
          raw.setRepaired ??
          (primarySetCode != null && ref.setCode !== primarySetCode),
        setKnown: raw.setKnown ?? false,
      });

      if (prepared.length >= MAX_HYPOTHESES) {
        break;
      }
    }

    return prepared;
  }

  async function resolveManual(
    request: Extract<ScanRequest, { kind: 'manual' }>,
  ): Promise<Resolution> {
    const reading = normalizeRef(request.reading);
    const facts: ResolutionFacts = { ...ZERO_FACTS, candidatesTried: 1 };

    if (!reading) {
      return {
        status: 'unresolved',
        ...facts,
        problem: 'not_found',
        httpStatus: 404,
        attempted: true,
        reading: null,
      };
    }

    const cached = await cacheGet(reading);

    if (cached) {
      return {
        status: 'found',
        ...facts,
        card: cached,
        fromCache: true,
      };
    }

    try {
      const card = await scryfall.bySetAndNumber(reading);

      if (!card) {
        return {
          status: 'unresolved',
          ...facts,
          problem: 'not_found',
          httpStatus: 404,
          attempted: true,
          reading,
        };
      }

      await cachePut(reading, card);

      return { status: 'found', ...facts, card, fromCache: false };
    } catch (error) {
      return {
        status: 'unresolved',
        ...facts,
        ...classifyError(error),
        attempted: true,
        reading,
      };
    }
  }

  async function runAutoPipeline({
    title,
    primary,
    hypotheses,
    reading,
  }: AutoPipelineInput): Promise<Resolution> {
    const baseFacts: ResolutionFacts = {
      ...ZERO_FACTS,
      candidatesTried: hypotheses.length,
    };
    const failureReading: CardRef | null =
      hypotheses.length > 0
        ? {
            setCode: hypotheses[0].setCode,
            collectorNumber: hypotheses[0].collectorNumber,
          }
        : reading;

    const unresolved = (
      problem: LookupProblem,
      httpStatus: number | null,
    ): UnresolvedResolution => ({
      status: 'unresolved',
      ...baseFacts,
      problem,
      httpStatus,
      attempted: true,
      reading: failureReading,
    });

    if (title === null) {
      const first = hypotheses[0];

      if (first) {
        const cached = await cacheGet(first);

        if (cached) {
          return {
            status: 'found',
            ...baseFacts,
            card: cached,
            fromCache: true,
            candidateRank: 1,
            setRepaired: first.setRepaired,
          };
        }
      }
    } else {
      for (let index = 0; index < hypotheses.length; index += 1) {
        const hypothesis = hypotheses[index];
        const cached = await cacheGet(hypothesis);

        if (!cached) {
          continue;
        }

        if (rules.titleMatches(title, cached.name)) {
          return {
            status: 'found',
            ...baseFacts,
            card: cached,
            fromCache: true,
            candidateRank: index + 1,
            setRepaired: hypothesis.setRepaired,
          };
        }
      }
    }

    let returned: readonly ScryfallCard[];

    try {
      returned = await scryfall.collection(
        hypotheses.map((hypothesis) => ({
          setCode: hypothesis.setCode,
          collectorNumber: hypothesis.collectorNumber,
        })),
      );
    } catch (error) {
      const failure = classifyError(error);

      return unresolved(failure.problem, failure.httpStatus);
    }

    for (const card of returned) {
      await cachePut(refFromCard(card), card);
    }

    const byKey = new Map<string, ScryfallCard>();

    for (const card of returned) {
      byKey.set(keyOf(refFromCard(card)), card);
    }

    const existing: {
      card: ScryfallCard;
      hypothesis: PreparedHypothesis;
      rank: number;
    }[] = [];

    for (let index = 0; index < hypotheses.length; index += 1) {
      const hypothesis = hypotheses[index];
      const card = byKey.get(keyOf(hypothesis));

      if (card) {
        existing.push({ card, hypothesis, rank: index + 1 });
      }
    }

    let mismatchedHit: (typeof existing)[number] | null = null;

    if (existing.length > 0) {
      if (title === null) {
        const winner = existing[0];

        return {
          status: 'found',
          ...baseFacts,
          card: winner.card,
          candidateRank: winner.rank,
          setRepaired: winner.hypothesis.setRepaired,
        };
      }

      const matched = existing.find((entry) =>
        rules.titleMatches(title, entry.card.name),
      );

      if (matched) {
        return {
          status: 'found',
          ...baseFacts,
          card: matched.card,
          candidateRank: matched.rank,
          setRepaired: matched.hypothesis.setRepaired,
        };
      }

      mismatchedHit = existing[0];
    }

    if (title !== null) {
      const fallbackSet = mismatchedHit
        ? String(mismatchedHit.card.set ?? '')
            .trim()
            .toLowerCase()
        : primary.setCode;
      const canonicalName = fallbackSet
        ? rules.canonicalNameForTitle(title, fallbackSet)
        : null;

      if (canonicalName) {
        try {
          const named = await scryfall.byNameInSet(canonicalName, fallbackSet);

          if (named) {
            await cachePut(refFromCard(named), named);

            return {
              status: 'found',
              ...baseFacts,
              card: named,
              titleFallback: true,
            };
          }
        } catch {}
      }

      if (mismatchedHit) {
        return {
          status: 'found',
          ...baseFacts,
          card: mismatchedHit.card,
          candidateRank: mismatchedHit.rank,
          setRepaired: mismatchedHit.hypothesis.setRepaired,
          titleMismatch: true,
        };
      }
    }

    const target = primary;
    const cachedTarget = await cacheGet(target);

    if (cachedTarget) {
      return {
        status: 'found',
        ...baseFacts,
        card: cachedTarget,
        fromCache: true,
      };
    }

    try {
      const card = await scryfall.bySetAndNumber(target);

      if (!card) {
        return unresolved('not_found', 404);
      }

      await cachePut(target, card);

      return { status: 'found', ...baseFacts, card };
    } catch (error) {
      const failure = classifyError(error);

      return unresolved(failure.problem, failure.httpStatus);
    }
  }

  async function resolveScanRequest(
    request: Extract<ScanRequest, { kind: 'scan' }>,
  ): Promise<Resolution> {
    const title = request.titleText?.trim() || null;
    const reading = normalizeRef(request.reading);
    const hypotheses = prepareHypotheses(request, reading?.setCode ?? null);

    if (!request.confirmed) {
      const rescue =
        hypotheses.length > 0 ? rules.pickRescueCandidate(hypotheses) : null;
      const rescueRef = normalizeRef(rescue);

      if (!rescueRef) {
        return {
          status: 'unresolved',
          ...ZERO_FACTS,
          candidatesTried: hypotheses.length,
          problem: 'not_found',
          httpStatus: null,
          attempted: false,
          reading:
            hypotheses[0] != null
              ? {
                  setCode: hypotheses[0].setCode,
                  collectorNumber: hypotheses[0].collectorNumber,
                }
              : reading,
        };
      }

      return runAutoPipeline({
        title,
        primary: rescueRef,
        hypotheses,
        reading,
      });
    }

    if (hypotheses.length === 0) {
      if (!reading) {
        return {
          status: 'unresolved',
          ...ZERO_FACTS,
          problem: 'not_found',
          httpStatus: null,
          attempted: true,
          reading: null,
        };
      }

      const primary: PreparedHypothesis = {
        ...reading,
        setRepaired: false,
        setKnown: false,
      };

      return runAutoPipeline({
        title,
        primary,
        hypotheses: [primary],
        reading,
      });
    }

    return runAutoPipeline({
      title,
      primary: reading ?? {
        setCode: hypotheses[0].setCode,
        collectorNumber: hypotheses[0].collectorNumber,
      },
      hypotheses,
      reading,
    });
  }

  return {
    resolve(request) {
      return request.kind === 'manual'
        ? resolveManual(request)
        : resolveScanRequest(request);
    },
  };
}

function classifyError(error: unknown): {
  problem: LookupProblem;
  httpStatus: number | null;
} {
  if (error instanceof LookupTransportError) {
    return { problem: error.problem, httpStatus: error.httpStatus };
  }

  return { problem: 'network', httpStatus: null };
}
