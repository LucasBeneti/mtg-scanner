import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { aboutEnUS } from '../locales/about.en-US.ts';
import { aboutPtBR } from '../locales/about.pt-BR.ts';

const here = dirname(fileURLToPath(import.meta.url));

function flatten(
  node: unknown,
  prefix = '',
): Map<string, { placeholders: Set<string> }> {
  const entries = new Map<string, { placeholders: Set<string> }>();

  if (typeof node === 'string') {
    entries.set(prefix, {
      placeholders: new Set(node.match(/\{\{(\w+)\}\}/g) ?? []),
    });
    return entries;
  }

  if (node != null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      const nextPrefix = prefix ? `${prefix}.${key}` : key;

      for (const [path, meta] of flatten(value, nextPrefix)) {
        entries.set(path, meta);
      }
    }
  }

  return entries;
}

function readLocale(name: string): Map<string, { placeholders: Set<string> }> {
  const raw = readFileSync(join(here, '..', 'locales', name), 'utf8');
  return flatten(JSON.parse(raw));
}

test('pt-BR tem exatamente as mesmas chaves de en-US', () => {
  const en = readLocale('en-US.json');
  const pt = readLocale('pt-BR.json');

  const missingInPt = [...en.keys()].filter((key) => !pt.has(key));
  const extraInPt = [...pt.keys()].filter((key) => !en.has(key));

  assert.deepEqual(
    { missingInPt, extraInPt },
    { missingInPt: [], extraInPt: [] },
    'arquivos de locale divergem: traduza as chaves faltantes em ambos',
  );
});

test('placeholders de interpolação batem entre os idiomas', () => {
  const en = readLocale('en-US.json');
  const pt = readLocale('pt-BR.json');

  for (const [key, meta] of en) {
    const other = pt.get(key);

    assert.ok(other, `chave ausente no pt-BR: ${key}`);
    assert.deepEqual(
      [...other.placeholders].sort(),
      [...meta.placeholders].sort(),
      `placeholders divergem em ${key}`,
    );
  }
});

test('conteúdo longo do Sobre tem a mesma estrutura nos dois idiomas', () => {
  const en = JSON.stringify(aboutEnUS, (_key, value) =>
    typeof value === 'string' ? (value ? 'text' : '') : value,
  );
  const pt = JSON.stringify(aboutPtBR, (_key, value) =>
    typeof value === 'string' ? (value ? 'text' : '') : value,
  );

  assert.equal(en, pt, 'estrutura do AboutContent divergiu entre idiomas');
});
