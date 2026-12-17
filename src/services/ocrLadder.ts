import type {
  Candidate,
  OcrRule,
  ShotParseResult,
  ShotRejectReason,
} from './collectorParser';
import type { ParsedCollectorInfo } from '../types/card';
import type { SetCodeRepair } from './setCodeRepair';

export type LadderRejectReason =
  | ShotRejectReason
  | 'disagreement'
  | 'unconfirmed';

export const OCR_DEADLINE_MS = 1200;

export const MIN_RUNG_BUDGET_MS = 220;

export interface LadderAttempt {
  variantId: string;
  parsed: ShotParseResult;
  durationMs: number;
}

export type LadderDecision =
  | { kind: 'accept'; info: ParsedCollectorInfo; rule: OcrRule }
  | { kind: 'continue' }
  | { kind: 'reject'; reason: LadderRejectReason };

export interface LadderPolicy {
  elapsedMs: number;
  hasMore: boolean;
  deadlineMs?: number;
  repair?: (raw: string) => SetCodeRepair | null;
}

/**
 * Decide o que fazer depois de cada degrau.
 *
 * - Uma âncora **estrita** ("SET • IDIOMA" completo) é aceita na hora: é a
 *   regra que menos erra e não precisa de corroboração.
 * - Uma leitura **frouxa** (sigla e número na mesma linha, ou sigla na linha
 *   de baixo) só é aceita quando dois degraus diferentes concordam com o mesmo
 *   código. Rodapé inventado pelo OCR costuma variar entre recortes; uma
 *   leitura real se repete.
 * - Siglas que corrigem para a **mesma** edição votam juntas no consenso
 *   (`policy.repair`): `bl8` e `blb` são uma leitura confirmada, não duas.
 * - Sigla que **não corresponde a nenhuma edição real** não vota: texto de
 *   regra ("equip 1") se repete entre recortes tanto quanto um rodapé real, e
 *   não pode fabricar maioria. Uma leitura **exata** de edição real vence
 *   sozinha quando todo o resto é lixo provável.
 * - Sem consenso e sem degraus restantes, o resultado é `disagreement` — nunca
 *   uma consulta à Scryfall.
 */
export function evaluateAttempts(
  attempts: LadderAttempt[],
  policy: LadderPolicy,
): LadderDecision {
  const strict = bestStrict(attempts);
  if (strict) {
    return { kind: 'accept', info: strict, rule: 'strict' };
  }

  const consensus = looseConsensus(attempts, policy.repair);
  if (consensus) {
    return { kind: 'accept', info: consensus.info, rule: consensus.rule };
  }

  const deadlineMs = policy.deadlineMs ?? OCR_DEADLINE_MS;
  const budgetLeft = deadlineMs - policy.elapsedMs;

  if (policy.hasMore && budgetLeft > MIN_RUNG_BUDGET_MS) {
    return { kind: 'continue' };
  }

  if (attempts.length === 0) {
    return { kind: 'reject', reason: 'no_anchor' };
  }

  const loose = looseAttempts(attempts);

  // Duas leituras frouxas diferentes: o OCR leu duas coisas, então nenhuma é
  // confiável. Preferimos devolver "não consegui" a arriscar a carta errada.
  if (loose.length >= 2) {
    return { kind: 'reject', reason: 'disagreement' };
  }

  // Existe uma leitura plausível, mas nada confirma: não é "não achei texto",
  // é "achei e não deu para confirmar".
  if (loose.length === 1) {
    return { kind: 'reject', reason: 'unconfirmed' };
  }

  return { kind: 'reject', reason: pickRejectReason(attempts) };
}

function looseAttempts(attempts: LadderAttempt[]): LadderAttempt[] {
  return attempts.filter(
    (attempt) =>
      attempt.parsed.info !== null &&
      attempt.parsed.candidate?.rule !== 'strict',
  );
}

function bestStrict(attempts: LadderAttempt[]): ParsedCollectorInfo | null {
  let bestInfo: ParsedCollectorInfo | null = null;
  let bestScore = -1;

  for (const attempt of attempts) {
    const candidate = attempt.parsed.candidate;
    const info = attempt.parsed.info;

    if (!candidate || !info || candidate.rule !== 'strict') {
      continue;
    }

    // Empate fica com a primeira leitura: o primeiro recorte é o que mais se
    // parece com o guia que o usuário alinhou.
    if (candidate.score > bestScore) {
      bestScore = candidate.score;
      bestInfo = info;
    }
  }

  return bestInfo;
}

interface LooseVote {
  info: ParsedCollectorInfo;
  count: number;
  rule: OcrRule;
  score: number;
  /** Sigla do voto já corrigida contra a lista real de edições. */
  normalizedCode: string;
  /** O representante tinha sigla exatamente conhecida (nenhuma correção). */
  exact: boolean;
}

function looseConsensus(
  attempts: LadderAttempt[],
  repair?: (raw: string) => SetCodeRepair | null,
): { info: ParsedCollectorInfo; rule: OcrRule } | null {
  const votes = new Map<string, LooseVote>();
  let invalidCount = 0;

  for (const attempt of attempts) {
    const candidate = attempt.parsed.candidate;
    const info = attempt.parsed.info;

    if (!candidate || !info || candidate.rule === 'strict') {
      continue;
    }

    const fixed = repair?.(candidate.setCode) ?? null;

    if (repair && !fixed) {
      invalidCount += 1;
      continue;
    }

    const normalizedCode = fixed?.code ?? candidate.setCode;
    const key = `${normalizedCode}:${info.collectorNumber}`;
    const existing = votes.get(key);

    if (existing) {
      existing.count += 1;

      // O representante do consenso é a leitura mais confiável entre as
      // fundidas: sigla exatamente conhecida vence, depois o score.
      const exact = fixed?.exact ?? false;
      if (
        (!existing.exact && exact) ||
        (existing.exact === exact && candidate.score > existing.score)
      ) {
        existing.info = info;
        existing.rule = candidate.rule;
        existing.score = candidate.score;
        existing.exact = exact;
      }
    } else {
      votes.set(key, {
        info,
        count: 1,
        rule: candidate.rule,
        score: candidate.score,
        normalizedCode,
        exact: fixed?.exact ?? false,
      });
    }
  }

  const winner = [...votes.values()]
    .filter((vote) => vote.count >= 2)
    .sort((a, b) => b.count - a.count || b.score - a.score)[0];

  // Resgate de leitura única: uma sigla **exata** de edição real contra só
  // lixo provável. O texto repetido entre recortes ("equip 1") não é opinião
  // concorrente — é ruído que a lista de edições já desmente. Exigir `exact`
  // mantém leitura corrigida sozinha como "não confirmada" (regra antiga).
  if (!winner && invalidCount > 0 && votes.size === 1) {
    const [lone] = votes.values();

    if (lone.exact) {
      return {
        info: { ...lone.info, setCode: lone.normalizedCode },
        rule: lone.rule,
      };
    }
  }

  // A leitura aceita leva a sigla normalizada (o voto é sobre a edição real),
  // mas `rawMatch` continua sendo o que o OCR imprimiu.
  return winner
    ? {
        info: { ...winner.info, setCode: winner.normalizedCode },
        rule: winner.rule,
      }
    : null;
}

const REJECT_PRIORITY: ShotRejectReason[] = [
  'no_number',
  'unsupported_number',
  'no_anchor',
];

function pickRejectReason(attempts: LadderAttempt[]): ShotRejectReason {
  for (const reason of REJECT_PRIORITY) {
    if (attempts.some((attempt) => attempt.parsed.rejectReason === reason)) {
      return reason;
    }
  }

  return 'no_anchor';
}

/** Candidatos de todos os degraus, ordenados por confiança da regra e score. */
export function collectCandidates(attempts: LadderAttempt[]): Candidate[] {
  const ruleWeight: Record<OcrRule, number> = {
    strict: 3,
    same_line: 2,
    pair: 1,
  };

  return attempts
    .flatMap((attempt) => attempt.parsed.candidates)
    .sort(
      (a, b) => ruleWeight[b.rule] - ruleWeight[a.rule] || b.score - a.score,
    );
}
