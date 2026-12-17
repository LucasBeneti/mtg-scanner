#!/usr/bin/env node
/**
 * Regenera `src/data/cardNames.ts` a partir do catálogo da Scryfall.
 *
 *   node scripts/generate-card-names.mjs
 *
 * A lista de nomes (~35 mil, ~0,7 MB) vai no bundle e serve para casar o
 * título lido pelo OCR com o nome canônico de uma carta — sem rede. Rode a
 * cada release, junto com `generate-set-codes.mjs`.
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const API = 'https://api.scryfall.com/catalog/card-names';
const USER_AGENT = 'MTGScannerMobile/0.1 (Expo React Native)';
const OUTPUT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../src/data/cardNames.ts',
);

async function main() {
  const response = await fetch(API, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(
      `Scryfall /catalog/card-names respondeu HTTP ${response.status}`,
    );
  }

  const payload = await response.json();
  const seen = new Set();
  const names = [];

  for (const value of payload.data ?? []) {
    const name = String(value ?? '').trim();

    if (name.length > 0 && !seen.has(name)) {
      seen.add(name);
      names.push(name);
    }
  }

  names.sort((a, b) => a.localeCompare(b, 'en'));

  const file = `// Gerado por scripts/generate-card-names.mjs — não edite à mão.
// Fonte: ${API} · ${names.length} nomes · gerado em ${new Date()
    .toISOString()
    .slice(0, 10)}
export const CARD_NAMES: readonly string[] = [
${chunk(names, 2)
  .map((line) => `  ${line.map((name) => JSON.stringify(name)).join(', ')},`)
  .join('\n')}
];
`;

  await writeFile(OUTPUT, file, 'utf8');
  console.log(`gravado ${OUTPUT} com ${names.length} nomes`);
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
