import type { SetCodeRepair } from './setCodeRepair';

export type RankedRule = 'strict' | 'same_line' | 'pair';

export interface RankableCandidate {
  setCode: string;
  collectorNumber: string;
  rule: RankedRule | null;
}

export interface RankedCandidate {
  setCode: string;
  collectorNumber: string;
  rawSetCode: string;
  setRepaired: boolean;
  setKnown: boolean;
  rule: RankedRule | null;
  rank: number;
}

export const MAX_LOOKUP_CANDIDATES = 6;

export function rankCandidates(
  candidates: readonly RankableCandidate[],
  repair: (raw: string) => SetCodeRepair | null,
): RankedCandidate[] {
  const ranked: RankedCandidate[] = [];
  const seen = new Set<string>();

  const push = (
    setCode: string,
    collectorNumber: string,
    rawSetCode: string,
    setRepaired: boolean,
    setKnown: boolean,
    rule: RankedRule | null,
  ) => {
    if (!setCode || !collectorNumber) {
      return;
    }

    const key = `${setCode}:${collectorNumber}`;

    if (seen.has(key) || ranked.length >= MAX_LOOKUP_CANDIDATES) {
      return;
    }

    seen.add(key);
    ranked.push({
      setCode,
      collectorNumber,
      rawSetCode: rawSetCode.toLowerCase(),
      setRepaired,
      setKnown,
      rule,
      rank: ranked.length + 1,
    });
  };

  for (const candidate of candidates) {
    const fixed = repair(candidate.setCode);

    push(
      fixed?.code ?? candidate.setCode,
      candidate.collectorNumber,
      candidate.setCode,
      Boolean(fixed && !fixed.exact),
      Boolean(fixed),
      candidate.rule,
    );
  }

  for (const candidate of candidates) {
    if (repair(candidate.setCode)) {
      continue;
    }

    push(
      candidate.setCode,
      candidate.collectorNumber,
      candidate.setCode,
      false,
      false,
      candidate.rule,
    );
  }

  return ranked;
}

export function pickRescueCandidate(
  ranked: readonly RankedCandidate[],
): RankedCandidate | null {
  const known = new Map<string, RankedCandidate>();

  for (const candidate of ranked) {
    if (!candidate.setKnown) {
      continue;
    }

    const key = `${candidate.setCode}:${candidate.collectorNumber}`;

    if (!known.has(key)) {
      known.set(key, candidate);
    }
  }

  return known.size === 1 ? ([...known.values()][0] ?? null) : null;
}
