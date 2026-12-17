import type { OcrLine } from './collectorParser';

export const TITLE_MATCH_THRESHOLD = 0.6;

export const CATALOG_MATCH_THRESHOLD = 0.75;

function cleanName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function normalizeCardName(input: string): string {
  return cleanName(input).replace(/[^a-z0-9]/g, '');
}

function tokenizeName(input: string): string[] {
  return cleanName(input)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

function levenshtein(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  const current = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;

    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost,
      );
    }

    for (let j = 1; j <= b.length; j += 1) {
      previous[j] = current[j];
    }
  }

  return previous[b.length];
}

/** 0..1 — 1 é igual ignorando caixa, acento e pontuação. */
export function nameSimilarity(rawA: string, rawB: string): number {
  const a = normalizeCardName(rawA);
  const b = normalizeCardName(rawB);

  if (!a || !b) {
    return 0;
  }

  if (a === b) {
    return 1;
  }

  const shorter = Math.min(a.length, b.length);
  const longer = Math.max(a.length, b.length);

  // OCR cortou parte do título ou sobrou ruído nas pontas.
  if (shorter >= 5 && (a.includes(b) || b.includes(a))) {
    return 0.9;
  }

  return Math.max(0, 1 - levenshtein(a, b) / longer);
}

/** O título lido confirma o nome da carta? Rostos de DFC contam separados. */
export function cardNameMatchesTitle(
  titleText: string,
  cardName: string,
): boolean {
  const names = [cardName, ...cardName.split('//')];

  return names.some(
    (name) => nameSimilarity(titleText, name) >= TITLE_MATCH_THRESHOLD,
  );
}

/**
 * Extrai o texto do título das linhas do recorte do topo. Escolhe a linha com
 * o maior glifo (altura × letras): o título domina; custo de mana e ruído
 * pequeno ficam de fora.
 */
export function extractTitleText(lines: readonly OcrLine[]): string | null {
  let best: { text: string; score: number; top: number } | null = null;

  for (const line of lines) {
    const text = line.text.replace(/\s+/g, ' ').trim();
    const letters = (text.match(/[A-Za-z\u00C0-\u024F]/g) ?? []).length;

    if (letters < 2) {
      continue;
    }

    const score = Math.max(1, line.height) * Math.min(letters, 28);

    if (
      !best ||
      score > best.score ||
      (score === best.score && line.top < best.top)
    ) {
      best = { text, score, top: line.top };
    }
  }

  if (!best) {
    return null;
  }

  const cleaned = best.text.replace(
    /^[\s•·.,;:!|_~»-]+|[\s•·.,;:!|_~»-]+$/g,
    '',
  );

  return cleaned.length >= 3 ? cleaned : null;
}

export interface TitleSelection {
  index: number;
  titleMatched: boolean;
}

/**
 * Escolhe qual carta existente fica com o título. As cartas chegam na ordem de
 * confiança do rodapé; a primeira cujo nome bate com o título vence. Sem
 * nenhuma batida (ou sem título), volta para a primeira (comportamento antigo).
 */
export function selectExistingByTitle(
  titleText: string | null | undefined,
  cardNames: readonly string[],
): TitleSelection | null {
  if (cardNames.length === 0) {
    return null;
  }

  if (titleText) {
    for (let index = 0; index < cardNames.length; index += 1) {
      if (cardNameMatchesTitle(titleText, cardNames[index])) {
        return { index, titleMatched: true };
      }
    }
  }

  return { index: 0, titleMatched: false };
}

export interface CatalogMatch {
  name: string;
  similarity: number;
}

export interface NameMatcher {
  /** Melhor nome do catálogo para o título lido, ou null se nada parecido. */
  find(titleText: string): CatalogMatch | null;
}

/** Palavras que não ajudam a indexar nomes de carta. */
const STOP_TOKENS = new Set([
  'the',
  'and',
  'of',
  'for',
  'from',
  'with',
  'into',
  'over',
  'under',
  'a',
  'an',
  'to',
  'in',
  'on',
  'at',
  'by',
  'or',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'e',
  'em',
  'no',
  'na',
  'y',
  'la',
  'el',
  'le',
  'les',
  'et',
  'der',
  'die',
]);

/**
 * Índice de nomes para casar o título lido com o catálogo local sem varrer
 * 35 mil nomes: tokens do título puxam os candidatos pelo índice invertido e
 * só eles passam pela similaridade. Título com palavra ilegível ainda casa
 * pelas outras palavras; título inteiramente ilegível devolve null.
 */
export function createNameMatcher(names: readonly string[]): NameMatcher {
  const byToken = new Map<string, number[]>();

  names.forEach((name, index) => {
    for (const token of new Set(tokenizeName(name))) {
      if (token.length < 3 || STOP_TOKENS.has(token)) {
        continue;
      }

      const bucket = byToken.get(token);

      if (bucket) {
        bucket.push(index);
      } else {
        byToken.set(token, [index]);
      }
    }
  });

  return {
    find(titleText: string): CatalogMatch | null {
      if (!titleText) {
        return null;
      }

      const candidates = new Set<number>();

      for (const token of tokenizeName(titleText)) {
        if (token.length < 3 || STOP_TOKENS.has(token)) {
          continue;
        }

        for (const index of byToken.get(token) ?? []) {
          candidates.add(index);
        }
      }

      let best: CatalogMatch | null = null;

      for (const index of candidates) {
        const similarity = nameSimilarity(titleText, names[index]);

        if (!best || similarity > best.similarity) {
          best = { name: names[index], similarity };
        }
      }

      return best;
    },
  };
}
