import type { ParsedCollectorInfo } from '../types/card';

export interface OcrLine {
  text: string;
  top: number;
  left: number;
  width: number;
  height: number;
}

export type ShotRejectReason = 'no_anchor' | 'no_number' | 'unsupported_number';

export type OcrRule = 'strict' | 'same_line' | 'pair';

export interface ShotParseResult {
  info: ParsedCollectorInfo | null;
  rejectReason: ShotRejectReason | null;
  candidate: Candidate | null;
  candidates: Candidate[];
}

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
 * Whole line containing only "SET • LANGUAGE" (and, at the tail, the rarity
 * letter OCR sometimes fuses into the anchor, e.g., "BLB • EN R"). Requiring
 * the complete line is what stops rules text from becoming a candidate: lone
 * words like "EN" (a preposition in Spanish/French) do not pass, and a tail
 * with more than one letter ("EN RARITY") does not either.
 */
const ANCHOR_PATTERN = new RegExp(
  `^([A-Z0-9]{2,5})\\s*(?:[•·.*\\-~»|]\\s*|\\s+)(${LANGUAGE_PATTERN})[\\s•·.*\\-~»|]*[CURMSLPT]?[\\s•·.*\\-~»|]*$`,
);

/** M15–2022 layout: "064/280 R" */
const FRACTION_NUMBER = /^(\d{1,4}[A-Z★]?)\s*\/\s*\d{2,4}\s*[A-Z★]?$/;
/** 2023+ layout: "R 0064" */
const RARITY_NUMBER = /^([CURMSLPT])\s*[•·-]?\s*(\d{1,4}[A-Z★]?)$/;
/** "0064 R" variant (reversed order, some sets) */
const NUMBER_RARITY = /^(\d{1,4}[A-Z★]?)\s*([CURMSLPT])$/;
/** Number-only line: "0064" */
const BARE_NUMBER = /^(\d{1,4}[A-Z★]?)$/;
/** PLST uses "CLB-662"; out of scope by product decision. */
const DASH_NUMBER = /^[A-Z0-9]{2,4}-\d+$/;

function normalizeLine(text: string): string {
  return text.toUpperCase().replace(/\s+/g, ' ').trim();
}

/** Fixes common OCR confusions only where digits are nearby. */
function fixDigitLookalikes(text: string): string {
  return text
    .replace(/O(?=\d)/g, '0')
    .replace(/(?<=\d)O/g, '0')
    .replace(/[Il|](?=\d)/g, '1')
    .replace(/(?<=\d)[Il|]/g, '1');
}

/**
 * Fixes common OCR swaps in numeric sequences (e.g., "O064" -> "0064")
 * and strips leading zeros while keeping valid suffixes like "125a" or "1410★".
 * The Scryfall API expects "64" instead of "0064".
 */
export function normalizeCollectorNumber(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\s+/g, '')
    // Fixes uppercase 'O' misread as zero when surrounded by or followed by digits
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
 * Parses manual input such as "FDN 125", "BLB • 0064", "mh3/241".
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

/** Tokens that are never a set code. */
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

/** Line that is exactly "SET • LANGUAGE". */
function strictSetLine(line: OcrLine): SetLineMatch | null {
  const match = normalizeLine(line.text).match(ANCHOR_PATTERN);
  return match ? { line, setCode: match[1].toLowerCase() } : null;
}

/**
 * First 3-5 alphanumeric token on the line. Only used when the line is proven
 * to be next to a footer number — covers a bullet/language OCR misread
 * (e.g., "BLB e EN").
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

  // "JOHN AVON" (the illustrator's name) has the same shape as a set code; we
  // only accept a multi-word line if there is a language code or the following
  // words look like a language code (1-2 characters).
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
  /** Minimum height of the lines involved: taller means closer to the camera. */
  score: number;
  /** Parser rule that produced the candidate. */
  rule: OcrRule;
}

function byScoreDesc(a: Candidate, b: Candidate): number {
  return b.score - a.score;
}

function toInfo(
  candidate: Candidate,
  candidates: Candidate[],
): ShotParseResult {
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

/** (1) "SET • LANGUAGE" line with the number right above it. */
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

/** (2) Set code and number on the same line (OCR merged the footer). */
function collectSameLineCandidates(lines: OcrLine[]): Candidate[] {
  const candidates: Candidate[] = [];

  for (const line of lines) {
    const text = normalizeLine(line.text);

    // PLST ("CLB-662") also has number + set code on the same line, but it is
    // out of scope: let the reject reason be reported correctly.
    if (DASH_NUMBER.test(text)) {
      continue;
    }

    const tokens = text.split(/[^A-Z0-9★]+/).filter(Boolean);

    // Long lines are rules text, not a footer.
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

/** (3) Footer number with the set code on the line below. */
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
  return lines.some((line) => DASH_NUMBER.test(normalizeLine(line.text)));
}

function sawSetLine(lines: OcrLine[]): boolean {
  return lines.some((line) => strictSetLine(line) !== null);
}

/**
 * Extracts `{ setCode, collectorNumber }` from the OCR lines of a footer crop.
 * Tries, in order: "SET • LANGUAGE" anchor + number above; set code and
 * number on the same line; number with the set code on the line below. No
 * searching for a number anywhere in the image and no "first 3-4 letter token".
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
