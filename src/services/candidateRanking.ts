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
  /** A sigla resolve para uma edição real (exata ou corrigida). */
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

  // 1ª passada: leitura exata + sigla corrigida, por candidato.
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
      false,
      candidate.rule,
    );
  }

  return ranked;
}

/**
 * Escolhe a hipótese do resgate de tiro rejeitado.
 *
 * O resgate só consulta quando as leituras que **são** edições reais apontam
 * para uma única impressão. Duas hipóteses válidas diferentes são discordância
 * de verdade: melhor devolver "não consegui" do que arriscar a carta errada.
 * Sem nenhuma hipótese válida (só leitura crua), também não resgata — lixo
 * sozinho não vira requisição.
 */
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
