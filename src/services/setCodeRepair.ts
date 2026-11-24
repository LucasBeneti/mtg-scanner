/**
 * Validação e correção da sigla da edição lida pelo OCR.
 *
 * O parser aceita qualquer token de 3–5 caracteres como sigla; aqui a sigla é
 * comparada com a lista real de edições da Scryfall. Isso separa "o OCR leu
 * lixo" de "o OCR leu uma edição real e só o número está errado" — e permite
 * corrigir uma letra trocada (BL8 → blb) sem arriscar outra carta.
 *
 * Regra de ouro: só corrigimos quando existe **uma única** edição possível.
 * Duas candidatas = nenhuma correção.
 */

export interface SetCodeRepair {
  code: string;
  /** `true` quando a leitura já era exatamente uma edição conhecida. */
  exact: boolean;
}

export interface SetCodeIndex {
  isKnown(code: string): boolean;
  repair(raw: string): SetCodeRepair | null;
}

/**
 * Trocas que o OCR comete com a fonte do rodapé. Só pares visualmente
 * parecidos — cada substituição é testada contra a lista real de edições.
 */
const LOOKALIKES: Record<string, readonly string[]> = {
  '0': ['o'],
  o: ['0'],
  '1': ['i', 'l'],
  i: ['1', 'l'],
  l: ['1', 'i'],
  '2': ['z'],
  z: ['2'],
  '4': ['a'],
  a: ['4'],
  '5': ['s'],
  s: ['5'],
  '6': ['g'],
  g: ['6'],
  '8': ['b'],
  b: ['8'],
};

const MAX_LOOKALIKE_VARIANTS = 48;

export function createSetCodeIndex(codes: readonly string[]): SetCodeIndex {
  const known = new Set(codes.map((code) => code.toLowerCase()));
  const sorted = [...known].sort();

  function isKnown(code: string): boolean {
    return known.has(code.toLowerCase());
  }

  function repair(raw: string): SetCodeRepair | null {
    const code = normalizeSetCode(raw);

    if (!code) {
      return null;
    }

    if (known.has(code)) {
      return { code, exact: true };
    }

    const lookalikeMatches = findLookalikeMatches(code, known);

    if (lookalikeMatches.length === 1) {
      return { code: lookalikeMatches[0], exact: false };
    }

    if (lookalikeMatches.length > 1) {
      return null;
    }

    const editMatches = sorted.filter((candidate) =>
      withinOneEdit(candidate, code),
    );

    return editMatches.length === 1
      ? { code: editMatches[0], exact: false }
      : null;
  }

  return { isKnown, repair };
}

/** Minúsculo, sem separadores, apenas 2–5 caracteres alfanuméricos. */
export function normalizeSetCode(raw: string): string | null {
  const code = raw
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();

  return /^[a-z0-9]{2,5}$/.test(code) ? code : null;
}

function findLookalikeMatches(code: string, known: Set<string>): string[] {
  const matches = new Set<string>();
  const variants = lookalikeVariants(code);

  for (const variant of variants) {
    if (known.has(variant)) {
      matches.add(variant);
    }
  }

  return [...matches];
}

/** Variantes com até duas substituições confundíveis (limite para custo baixo). */
function lookalikeVariants(code: string): string[] {
  const variants = new Set<string>();
  const characters = [...code];

  const single: string[][] = characters.map((character, index) => {
    const alternatives = LOOKALIKES[character] ?? [];

    return alternatives.map((alternative) => {
      const copy = [...characters];
      copy[index] = alternative;
      return copy.join('');
    });
  });

  for (const variant of single.flat()) {
    variants.add(variant);
    if (variants.size >= MAX_LOOKALIKE_VARIANTS) {
      return [...variants];
    }
  }

  for (let first = 0; first < characters.length; first += 1) {
    for (let second = first + 1; second < characters.length; second += 1) {
      for (const a of LOOKALIKES[characters[first]] ?? []) {
        for (const b of LOOKALIKES[characters[second]] ?? []) {
          const copy = [...characters];
          copy[first] = a;
          copy[second] = b;
          variants.add(copy.join(''));

          if (variants.size >= MAX_LOOKALIKE_VARIANTS) {
            return [...variants];
          }
        }
      }
    }
  }

  return [...variants];
}

/** Distância de edição ≤ 1 (substituição, inserção ou remoção). */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }

  if (Math.abs(a.length - b.length) > 1) {
    return false;
  }

  if (a.length === b.length) {
    let differences = 0;

    for (let index = 0; index < a.length; index += 1) {
      if (a[index] !== b[index]) {
        differences += 1;
        if (differences > 1) {
          return false;
        }
      }
    }

    return differences === 1;
  }

  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  let shortIndex = 0;
  let longIndex = 0;
  let skipped = false;

  while (shortIndex < shorter.length && longIndex < longer.length) {
    if (shorter[shortIndex] === longer[longIndex]) {
      shortIndex += 1;
      longIndex += 1;
      continue;
    }

    if (skipped) {
      return false;
    }

    skipped = true;
    longIndex += 1;
  }

  return true;
}
