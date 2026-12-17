#!/usr/bin/env node
/**
 * Regenera `src/data/setCodes.ts` a partir da Scryfall.
 *
 *   node scripts/generate-set-codes.mjs
 *
 * Rode a cada release: a lista é usada para validar (e corrigir) a sigla da
 * edição lida pelo OCR antes de consultar a Scryfall. Hoje são ~1.070 códigos
 * (~10 KB), barato o suficiente para ir no bundle e funcionar offline.
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const API = 'https://api.scryfall.com/sets';
const USER_AGENT = 'MTGScannerMobile/0.1 (Expo React Native)';
const OUTPUT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../src/data/setCodes.ts',
);

async function main() {
  const response = await fetch(API, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Scryfall /sets respondeu HTTP ${response.status}`);
  }

  const payload = await response.json();
  const seen = new Set();
  const codes = [];

  for (const set of payload.data ?? []) {
    const code = String(set.code ?? '')
      .trim()
      .toLowerCase();

    if (/^[a-z0-9]{2,5}$/.test(code) && !seen.has(code)) {
      seen.add(code);
      codes.push(code);
    }
  }

  codes.sort();

  const file = `// Gerado por scripts/generate-set-codes.mjs — não edite à mão.
// Fonte: ${API} · ${codes.length} edições · gerado em ${new Date()
    .toISOString()
    .slice(0, 10)}
export const SET_CODES: readonly string[] = [
${chunk(codes, 8)
  .map((line) => `  ${line.map((code) => `'${code}'`).join(', ')},`)
  .join('\n')}
];
`;

  await writeFile(OUTPUT, file, 'utf8');
  console.log(`gravado ${OUTPUT} com ${codes.length} códigos`);
}

function chunk(items, size) {
  const chunks = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
