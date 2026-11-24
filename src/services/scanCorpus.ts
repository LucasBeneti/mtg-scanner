import { Directory, File, Paths } from 'expo-file-system';
import { parseManualInput } from './collectorParser';
import { readCollectorFromPhoto, deleteFileQuietly } from './ocrPipeline';
import type { Size } from '../types/geometry';

/**
 * Corpus de fotos reais para medir o OCR (só em desenvolvimento).
 *
 * A foto em resolução cheia é a única coisa que precisa vir da câmera: todos
 * os recortes, formatos e pré-processamentos são deriváveis offline da mesma
 * foto. Guardar o par (foto, gabarito) permite rodar o replay a cada mudança
 * de pipeline e comparar "acertou a impressão" entre variantes.
 *
 * As fotos ficam no sandbox do app (mostram arte de carta), nunca no repo.
 */

export interface CorpusEntry {
  id: string;
  /** URI `file://` dentro do diretório do corpus. */
  photoUri: string;
  setCode: string;
  collectorNumber: string;
  note: string;
  createdAt: number;
}

export interface ReplayRow {
  id: string;
  expected: string;
  parsed: string | null;
  outcome: 'exact' | 'wrong' | 'empty' | 'error';
  rejectReason: string | null;
  rule: string | null;
  attempts: number;
  ocrMs: number;
  latencyMs: number;
}

export interface ReplaySummary {
  rows: ReplayRow[];
  exact: number;
  wrong: number;
  empty: number;
  error: number;
  total: number;
}

const CORPUS_DIR_NAME = 'ocr-corpus';
const INDEX_FILE_NAME = 'index.json';

function corpusDirectory(): Directory {
  return new Directory(Paths.document, CORPUS_DIR_NAME);
}

function ensureCorpusDirectory(): Directory {
  const directory = corpusDirectory();

  if (!directory.exists) {
    directory.create({ intermediates: true, idempotent: true });
  }

  return directory;
}

function indexFile(): File {
  return new File(ensureCorpusDirectory(), INDEX_FILE_NAME);
}

export async function listCorpusEntries(): Promise<CorpusEntry[]> {
  const file = indexFile();

  if (!file.exists) {
    return [];
  }

  try {
    const raw = await file.text();
    const parsed = JSON.parse(raw) as CorpusEntry[];

    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeIndex(entries: CorpusEntry[]): Promise<void> {
  const file = indexFile();

  if (!file.exists) {
    file.create({ intermediates: true });
  }

  await file.write(JSON.stringify(entries));
}

/**
 * Copia a foto para o corpus junto do gabarito digitado ("BLB 64").
 * Reaproveita `parseManualInput` para o gabarito ter o mesmo formato do resto
 * do app.
 */
export async function saveCorpusEntry(params: {
  photoUri: string;
  truth: string;
  note?: string;
}): Promise<CorpusEntry> {
  const parsed = parseManualInput(params.truth);

  if (!parsed) {
    throw new Error('Gabarito inválido: use o formato "BLB 64".');
  }

  const directory = ensureCorpusDirectory();
  const id = `shot-${Date.now()}`;
  const destination = new File(directory, `${id}.jpg`);

  if (destination.exists) {
    destination.delete();
  }

  await new File(params.photoUri).copy(destination);

  const entry: CorpusEntry = {
    id,
    photoUri: destination.uri,
    setCode: parsed.setCode,
    collectorNumber: parsed.collectorNumber,
    note: params.note?.trim() ?? '',
    createdAt: Date.now(),
  };

  const entries = await listCorpusEntries();
  await writeIndex([...entries, entry]);

  return entry;
}

export async function deleteCorpusEntry(id: string): Promise<void> {
  const entries = await listCorpusEntries();
  const entry = entries.find((candidate) => candidate.id === id);

  if (entry) {
    deleteFileQuietly(entry.photoUri);
  }

  await writeIndex(entries.filter((candidate) => candidate.id !== id));
}

export async function clearCorpus(): Promise<void> {
  for (const entry of await listCorpusEntries()) {
    deleteFileQuietly(entry.photoUri);
  }

  await writeIndex([]);
}

/**
 * Roda o pipeline inteiro em cada foto do corpus e compara com o gabarito.
 * "Exato" = a impressão devolvida é a mesma da carta fotografada.
 */
export async function replayCorpus(viewport: Size): Promise<ReplaySummary> {
  const entries = await listCorpusEntries();
  const rows: ReplayRow[] = [];

  for (const entry of entries) {
    const startedAt = Date.now();

    try {
      const result = await readCollectorFromPhoto({
        photoUri: entry.photoUri,
        photoSize: { width: 0, height: 0 },
        viewport,
      });

      deleteFileQuietly(result.croppedUri);

      rows.push({
        id: entry.id,
        expected: `${entry.setCode} ${entry.collectorNumber}`,
        parsed: result.info
          ? `${result.info.setCode} ${result.info.collectorNumber}`
          : null,
        outcome: result.info
          ? result.info.setCode === entry.setCode &&
            result.info.collectorNumber === entry.collectorNumber
            ? 'exact'
            : 'wrong'
          : 'empty',
        rejectReason: result.rejectReason,
        rule: result.rule,
        attempts: result.attempts.length,
        ocrMs: result.ocrMs,
        latencyMs: Date.now() - startedAt,
      });
    } catch (error) {
      rows.push({
        id: entry.id,
        expected: `${entry.setCode} ${entry.collectorNumber}`,
        parsed: null,
        outcome: 'error',
        rejectReason: error instanceof Error ? error.message : 'erro',
        rule: null,
        attempts: 0,
        ocrMs: 0,
        latencyMs: Date.now() - startedAt,
      });
    }
  }

  return summarize(rows);
}

export function summarize(rows: ReplayRow[]): ReplaySummary {
  const summary: ReplaySummary = {
    rows,
    exact: 0,
    wrong: 0,
    empty: 0,
    error: 0,
    total: rows.length,
  };

  for (const row of rows) {
    summary[row.outcome] += 1;
  }

  return summary;
}
