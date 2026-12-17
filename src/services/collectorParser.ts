import type { ParsedCollectorInfo } from '../types/card';

export interface OcrLine {
  text: string;
  top: number;
  left: number;
  width: number;
  height: number;
}

export type ShotRejectReason =
  | 'no_anchor'
  | 'no_number'
  | 'unsupported_number';

/**
 * Regra do parser que encontrou a âncora do rodapé:
 * - `strict`: linha inteira "SET • IDIOMA" (a mais confiável);
 * - `same_line`: sigla e número na mesma linha (OCR fundiu o rodapé);
 * - `pair`: número do rodapé com a sigla na linha de baixo.
 */
export type OcrRule = 'strict' | 'same_line' | 'pair';

export interface ShotParseResult {
  info: ParsedCollectorInfo | null;
  rejectReason: ShotRejectReason | null;
  /** Melhor candidato, com a regra que o encontrou. */
  candidate: Candidate | null;
  /** Todos os candidatos da regra vencedora, do maior score para o menor. */
  candidates: Candidate[];
}

/**
 * Códigos de idioma impressos no rodapé logo após a sigla da edição
 * (ex.: "BLB • EN", "FDN • PT", "MH3 • JP").
 */
const LANGUAGE_CODES = [
  'EN',
  'PT',
  'ES',
  'FR',
  'DE',
  'IT',
  'JP',
  'JA',
  'KO',
  'RU',
  'CS',
  'CT',
  'ZHS',
  'ZHT',
  'PH',
] as const;

const LANGUAGE_PATTERN = LANGUAGE_CODES.join('|');

/**
 * Linha inteira com apenas "SET • IDIOMA" (e, na cauda, a letra de raridade
 * que o OCR às vezes funde na âncora, ex.: "BLB • EN R"). Exigir a linha
 * completa é o que impede texto de regras de virar candidato: palavras soltas
 * como "EN" (preposição em espanhol/francês) não passam, e uma cauda com mais
 * de uma letra ("EN RARITY") também não.
 */
const ANCHOR_PATTERN = new RegExp(
  `^([A-Z0-9]{2,5})\\s*(?:[•·.*\\-~»|]\\s*|\\s+)(${LANGUAGE_PATTERN})[\\s•·.*\\-~»|]*[CURMSLPT]?[\\s•·.*\\-~»|]*$`,
);

/** Layout M15–2022: "064/280 R" */
const FRACTION_NUMBER = /^(\d{1,4}[A-Z★]?)\s*\/\s*\d{2,4}\s*[A-Z★]?$/;
/** Layout 2023+: "R 0064" */
const RARITY_NUMBER = /^([CURMSLPT])\s*[•·-]?\s*(\d{1,4}[A-Z★]?)$/;
/** Variante "0064 R" (ordem invertida, alguns sets) */
const NUMBER_RARITY = /^(\d{1,4}[A-Z★]?)\s*([CURMSLPT])$/;
/** Linha só com o número: "0064" */
const BARE_NUMBER = /^(\d{1,4}[A-Z★]?)$/;
/** PLST usa "CLB-662"; fora do escopo por decisão de produto. */
const DASH_NUMBER = /^[A-Z0-9]{2,4}-\d+$/;

function normalizeLine(text: string): string {
  return text.toUpperCase().replace(/\s+/g, ' ').trim();
}

/** Corrige confusões comuns do OCR apenas onde há dígitos por perto. */
function fixDigitLookalikes(text: string): string {
  return text
    .replace(/O(?=\d)/g, '0')
    .replace(/(?<=\d)O/g, '0')
    .replace(/[Il|](?=\d)/g, '1')
    .replace(/(?<=\d)[Il|]/g, '1');
}

/**
 * Corrige trocas comuns de OCR em sequências numéricas (ex: "O064" -> "0064")
 * e remove zeros à esquerda mantendo sufixos válidos como "125a" ou "1410★".
 * A API da Scryfall espera "64" em vez de "0064".
 */
export function normalizeCollectorNumber(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\s+/g, '')
    // Corrige 'O' maiúsculo lido no lugar de zero quando cercado ou seguido de dígitos
    .replace(/O(?=\d)/gi, '0')
    .replace(/(?<=\d)O/gi, '0');

  const match = cleaned.match(/^0*(\d+)([a-zA-Z★☆]*)$/);
  if (!match) {
    return cleaned.toLowerCase();
  }

  const [, digits, suffix] = match;
  return `${digits}${suffix.toLowerCase()}`;
}

/**
 * Faz o parse de uma entrada manual como "FDN 125", "BLB • 0064", "mh3/241".
 */
export function parseManualInput(input: string): ParsedCollectorInfo | null {
  const cleaned = input
    .trim()
    .toUpperCase()
    .replace(/[•·/\\\-_]+/g, ' ')
    .replace(/\s+/g, ' ');

  const setFirst = cleaned.match(/^([A-Z0-9]{3,5})\s+0*(\d{1,4}[A-Z★]?)$/);
  if (setFirst) {
    return {
      setCode: setFirst[1].toLowerCase(),
      collectorNumber: normalizeCollectorNumber(setFirst[2]),
      rawMatch: `${setFirst[1]} • ${setFirst[2]}`,
    };
  }

  const numFirst = cleaned.match(/^0*(\d{1,4}[A-Z★]?)\s+([A-Z0-9]{3,5})$/);
  if (numFirst) {
    return {
      setCode: numFirst[2].toLowerCase(),
      collectorNumber: normalizeCollectorNumber(numFirst[1]),
      rawMatch: `${numFirst[2]} • ${numFirst[1]}`,
    };
  }

  return null;
}

type NumberMatch =
  | { kind: 'found'; number: string }
  | { kind: 'unsupported' }
  | null;

function matchNumberPatterns(text: string): NumberMatch {
  if (DASH_NUMBER.test(text)) {
    return { kind: 'unsupported' };
  }

  const fraction = text.match(FRACTION_NUMBER);
  if (fraction) {
    return { kind: 'found', number: fraction[1] };
  }

  const rarity = text.match(RARITY_NUMBER);
  if (rarity) {
    return { kind: 'found', number: rarity[2] };
  }

  const numberRarity = text.match(NUMBER_RARITY);
  if (numberRarity) {
    return { kind: 'found', number: numberRarity[1] };
  }

  const bare = text.match(BARE_NUMBER);
  if (bare) {
    return { kind: 'found', number: bare[1] };
  }

  return null;
}

function matchCollectorNumber(text: string): NumberMatch {
  for (const candidate of [text, fixDigitLookalikes(text)]) {
    const match = matchNumberPatterns(candidate);
    if (match) {
      return match;
    }
  }

  return null;
}

interface SetLineMatch {
  line: OcrLine;
  setCode: string;
}

/** Tokens que nunca são sigla de edição. */
const IGNORED_SET_TOKENS = new Set([
  'THE',
  'AND',
  'FOR',
  'NOT',
  'YOU',
  'ART',
  'ILL',
  'TM',
  'LLC',
  'WOTC',
  'COAST',
  'WIZARDS',
  'ALL',
  'ONE',
  'TWO',
]);

function isLanguageCode(token: string): boolean {
  return (LANGUAGE_CODES as readonly string[]).includes(token);
}

/** Linha que é exatamente "SET • IDIOMA". */
function strictSetLine(line: OcrLine): SetLineMatch | null {
  const match = normalizeLine(line.text).match(ANCHOR_PATTERN);
  return match ? { line, setCode: match[1].toLowerCase() } : null;
}

/**
 * Primeiro token 3-5 alfanumérico da linha. Só é usado quando a linha está
 * comprovadamente ao lado de um número do rodapé — cobre bullet/idioma que o
 * OCR leu errado (ex.: "BLB e EN").
 */
function looseSetLine(line: OcrLine): SetLineMatch | null {
  const tokens = normalizeLine(line.text)
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);

  if (tokens.length === 0) {
    return null;
  }

  const setToken = tokens.find(
    (token) =>
      /^[A-Z0-9]{3,5}$/.test(token) &&
      /[A-Z]/.test(token) &&
      !isLanguageCode(token) &&
      !IGNORED_SET_TOKENS.has(token),
  );
  if (!setToken) {
    return null;
  }

  // "JOHN AVON" (nome do ilustrador) tem o mesmo formato de uma sigla; só
  // aceitamos linha com várias palavras se houver código de idioma ou se as
  // palavras seguintes parecerem um código de idioma (1-2 caracteres).
  const hasLanguage = tokens.some(isLanguageCode);
  const shortTail = tokens
    .filter((token) => token !== setToken)
    .every((token) => token.length <= 2);

  if (!hasLanguage && !shortTail) {
    return null;
  }

  return { line, setCode: setToken.toLowerCase() };
}

function lineHeight(line: OcrLine): number {
  return Math.max(line.height, 1);
}

function nearestAbove(
  lines: OcrLine[],
  anchor: OcrLine,
  limit: number,
): OcrLine[] {
  return lines
    .filter((line) => line !== anchor && line.top < anchor.top)
    .sort((a, b) => b.top - a.top)
    .slice(0, limit);
}

function nearestBelow(
  lines: OcrLine[],
  anchor: OcrLine,
  limit: number,
): OcrLine[] {
  return lines
    .filter((line) => line !== anchor && line.top > anchor.top)
    .sort((a, b) => a.top - b.top)
    .slice(0, limit);
}

export interface Candidate {
  setCode: string;
  number: string;
  /** Altura mínima das linhas envolvidas: quanto maior, mais perto da câmera. */
  score: number;
  /** Regra do parser que produziu o candidato. */
  rule: OcrRule;
}

function byScoreDesc(a: Candidate, b: Candidate): number {
  return b.score - a.score;
}

function toInfo(candidate: Candidate, candidates: Candidate[]): ShotParseResult {
  return {
    info: {
      setCode: candidate.setCode,
      collectorNumber: normalizeCollectorNumber(candidate.number),
      rawMatch: `${candidate.setCode.toUpperCase()} • ${candidate.number}`,
    },
    rejectReason: null,
    candidate,
    candidates: [...candidates].sort(byScoreDesc),
  };
}

function bestCandidate(candidates: Candidate[]): Candidate {
  return [...candidates].sort(byScoreDesc)[0];
}

/** (1) Linha "SET • IDIOMA" com o número logo acima. */
function collectStrictCandidates(lines: OcrLine[]): Candidate[] {
  const candidates: Candidate[] = [];

  for (const line of lines) {
    const set = strictSetLine(line);
    if (!set) {
      continue;
    }

    for (const numberLine of nearestAbove(lines, line, 3)) {
      const match = matchCollectorNumber(normalizeLine(numberLine.text));
      if (!match || match.kind !== 'found') {
        continue;
      }

      candidates.push({
        setCode: set.setCode,
        number: match.number,
        score: Math.min(lineHeight(line), lineHeight(numberLine)),
        rule: 'strict',
      });
      break;
    }
  }

  return candidates;
}

/** (2) Sigla e número na mesma linha (OCR fundiu o rodapé). */
function collectSameLineCandidates(lines: OcrLine[]): Candidate[] {
  const candidates: Candidate[] = [];

  for (const line of lines) {
    const text = normalizeLine(line.text);

    // PLST ("CLB-662") também tem número + sigla na mesma linha, mas está
    // fora do escopo: deixa o motivo de rejeição ser reportado corretamente.
    if (DASH_NUMBER.test(text)) {
      continue;
    }

    const tokens = text.split(/[^A-Z0-9★]+/).filter(Boolean);

    // Linhas longas são texto de regras, não rodapé.
    if (tokens.length === 0 || tokens.length > 5) {
      continue;
    }

    const numberIndex = tokens.findIndex((token) =>
      /^\d{1,4}[A-Z★]?$/.test(token),
    );
    if (numberIndex === -1) {
      continue;
    }

    const setIndex = tokens.findIndex(
      (token, index) =>
        Math.abs(index - numberIndex) <= 2 &&
        /^[A-Z0-9]{3,5}$/.test(token) &&
        /[A-Z]/.test(token) &&
        !isLanguageCode(token) &&
        !IGNORED_SET_TOKENS.has(token),
    );
    if (setIndex === -1) {
      continue;
    }

    candidates.push({
      setCode: tokens[setIndex].toLowerCase(),
      number: tokens[numberIndex],
      score: lineHeight(line),
      rule: 'same_line',
    });
  }

  return candidates;
}

/** (3) Número do rodapé com a sigla na linha de baixo. */
function collectPairCandidates(lines: OcrLine[]): Candidate[] {
  const candidates: Candidate[] = [];

  for (const line of lines) {
    const match = matchCollectorNumber(normalizeLine(line.text));
    if (!match || match.kind !== 'found') {
      continue;
    }

    for (const setLine of nearestBelow(lines, line, 2)) {
      const set = looseSetLine(setLine);
      if (!set) {
        continue;
      }

      candidates.push({
        setCode: set.setCode,
        number: match.number,
        score: Math.min(lineHeight(line), lineHeight(setLine)),
        rule: 'pair',
      });
      break;
    }
  }

  return candidates;
}

function sawDashedNumber(lines: OcrLine[]): boolean {
  return lines.some((line) =>
    DASH_NUMBER.test(normalizeLine(line.text)),
  );
}

function sawSetLine(lines: OcrLine[]): boolean {
  return lines.some((line) => strictSetLine(line) !== null);
}

/**
 * Extrai `{ setCode, collectorNumber }` das linhas do OCR de um recorte do
 * rodapé. Tenta, nesta ordem: âncora "SET • IDIOMA" + número acima; sigla e
 * número na mesma linha; número com a sigla na linha de baixo. Sem busca por
 * número em qualquer lugar da imagem e sem "primeiro token de 3-4 letras".
 */
export function parseCollectorShot(lines: OcrLine[]): ShotParseResult {
  const strict = collectStrictCandidates(lines);
  if (strict.length > 0) {
    return toInfo(bestCandidate(strict), strict);
  }

  const sameLine = collectSameLineCandidates(lines);
  if (sameLine.length > 0) {
    return toInfo(bestCandidate(sameLine), sameLine);
  }

  const pair = collectPairCandidates(lines);
  if (pair.length > 0) {
    return toInfo(bestCandidate(pair), pair);
  }

  if (sawDashedNumber(lines)) {
    return rejected('unsupported_number');
  }

  if (sawSetLine(lines)) {
    return rejected('no_number');
  }

  return rejected('no_anchor');
}

function rejected(reason: ShotRejectReason): ShotParseResult {
  return { info: null, rejectReason: reason, candidate: null, candidates: [] };
}
