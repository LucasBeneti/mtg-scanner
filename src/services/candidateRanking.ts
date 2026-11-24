import type { SetCodeRepair } from './setCodeRepair';

/**
 * Ordena os candidatos de OCR para uma **única** consulta à Scryfall.
 *
 * A ordem é a da confiança: leitura exata de uma edição real primeiro, depois
 * a mesma leitura com a sigla corrigida, depois as demais leituras do parser
 * (cada uma com sua sigla corrigida). Tudo entra em um `POST /cards/collection`
 * só, então o custo de considerar 6 hipóteses é o mesmo de considerar 1.
 */

export type RankedRule = 'strict' | 'same_line' | 'pair';

export interface RankableCandidate {
  setCode: string;
  /** Número já normalizado (sem zeros à esquerda). */
  collectorNumber: string;
  rule: RankedRule | null;
}

export interface RankedCandidate {
  setCode: string;
  collectorNumber: string;
  /** Sigla como o OCR leu, antes de qualquer correção. */
  rawSetCode: string;
  setRepaired: boolean;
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
      rule,
      rank: ranked.length + 1,
    });
  };

  // 1ª passada: leitura exata + sigla corrigida, por candidato.
  for (const candidate of candidates) {
    const fixed = repair(candidate.setCode);

    push(
      fixed?.code ?? candidate.setCode,
      candidate.collectorNumber,
      candidate.setCode,
      Boolean(fixed && !fixed.exact),
      candidate.rule,
    );
  }

  // 2ª passada: sigla crua quando a correção não existiu (pode ser uma edição
  // que a lista local ainda não conhece).
  for (const candidate of candidates) {
    if (repair(candidate.setCode)) {
      continue;
    }

    push(
      candidate.setCode,
      candidate.collectorNumber,
      candidate.setCode,
      false,
      candidate.rule,
    );
  }

  return ranked;
}
