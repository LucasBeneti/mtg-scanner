import TextRecognition, {
  TextRecognitionScript,
  type TextRecognitionResult,
} from '@react-native-ml-kit/text-recognition';
import { File } from 'expo-file-system';
import type { Rect, Size } from '../types/geometry';
import type { ParsedCollectorInfo } from '../types/card';
import {
  parseCollectorShot,
  type Candidate,
  type OcrLine,
  type OcrRule,
  type ShotRejectReason,
} from './collectorParser';
import {
  loadPhoto,
  saveCrop,
  saveEnhancedCrop,
  type SavedCrop,
} from './imageOps';
import {
  evaluateAttempts,
  OCR_DEADLINE_MS,
  type LadderAttempt,
  type LadderRejectReason,
} from './ocrLadder';
import { setCodeIndex } from './setCodes';
import { extractTitleText } from './cardTitle';
import {
  buildShotVariants,
  titleBandRect,
  viewRectToPhotoRect,
  type ShotVariant,
  type ShotVariantId,
} from './shotGeometry';

export interface AttemptRecord {
  variantId: ShotVariantId;
  cardScale: number;
  enhanced: boolean;
  rect: Rect;
  prepMs: number;
  durationMs: number;
  width: number;
  height: number;
  parsed: ParsedCollectorInfo | null;
  rule: OcrRule | null;
  rejectReason: ShotRejectReason | null;
  text: string;
  uri: string | null;
}

export interface ShotReadResult {
  info: ParsedCollectorInfo | null;
  rule: OcrRule | null;
  rejectReason: LadderRejectReason | null;
  candidates: Candidate[];
  attempts: AttemptRecord[];
  cropRect: Rect | null;
  rawText: string;
  croppedUri: string;
  /** Melhor leitura do título da carta (nome), ou null se falhou. */
  titleText: string | null;
  photoWidth: number;
  photoHeight: number;
  decodedWidth: number;
  decodedHeight: number;
  /** Decode da foto para a largura de trabalho (fora do estágio de OCR). */
  decodeMs: number;
  ocrMs: number;
  totalMs: number;
}

export interface ReadCollectorOptions {
  photoUri: string;
  /** Dimensões da foto capturada (só para diagnóstico). */
  photoSize: Size;
  /** Tamanho da view onde o guia foi desenhado. */
  viewport: Size;
  deadlineMs?: number;
}

export async function readCollectorFromPhoto({
  photoUri,
  photoSize,
  viewport,
  deadlineMs = OCR_DEADLINE_MS,
}: ReadCollectorOptions): Promise<ShotReadResult> {
  const startedAt = Date.now();
  const decodeStartedAt = Date.now();
  const photo = await loadPhoto(photoUri);
  const decodeMs = Date.now() - decodeStartedAt;
  const decodedSize = photo.size;

  const variants = buildShotVariants(viewport, decodedSize);

  // O título é o maior texto da carta: um recorte único cobre ±15 % de escala
  // e roda em paralelo à escada do rodapé. Falha aqui nunca derruba o tiro.
  const titleRect = viewRectToPhotoRect(
    titleBandRect(viewport),
    viewport,
    decodedSize,
  );
  let titleCropUri = '';

  try {
    titleCropUri = (await saveCrop(photo.image, titleRect)).uri;
  } catch (error) {
    console.warn('[ocr] falha ao preparar recorte do título', error);
  }

  const titleTask: Promise<string | null> = (async () => {
    if (!titleCropUri) {
      return null;
    }

    try {
      const ocr = await TextRecognition.recognize(
        titleCropUri,
        TextRecognitionScript.LATIN,
      );

      return extractTitleText(toOcrLines(ocr.blocks));
    } catch (error) {
      console.warn('[ocr] falha ao ler o título', error);
      return null;
    } finally {
      deleteFileQuietly(titleCropUri);
    }
  })();

  const attempts: LadderAttempt[] = [];
  const records: AttemptRecord[] = [];
  const cropUris: string[] = [];
  let ocrMs = 0;
  const ocrStageStartedAt = Date.now();
  let keptUri = '';
  let baseCropUri = '';
  let keptText = '';
  let keptRect: Rect | null = null;
  /** Depois de `build`, qualquer preparo tardio apaga o próprio arquivo. */
  let built = false;

  const build = async (
    info: ParsedCollectorInfo | null,
    rule: OcrRule | null,
    rejectReason: LadderRejectReason | null,
  ): Promise<ShotReadResult> => {
    built = true;
    const titleText = await titleTask;

    for (const uri of cropUris) {
      if (uri !== keptUri && uri !== baseCropUri) {
        deleteFileQuietly(uri);
      }
    }

    return {
      info,
      rule,
      rejectReason,
      candidates: collectAllCandidates(attempts),
      attempts: records,
      cropRect: keptRect,
      rawText: keptText,
      croppedUri: keptUri,
      titleText,
      photoWidth: photoSize.width,
      photoHeight: photoSize.height,
      decodedWidth: decodedSize.width,
      decodedHeight: decodedSize.height,
      decodeMs,
      ocrMs,
      totalMs: Date.now() - startedAt,
    };
  };

  interface PreparedCrop {
    saved: SavedCrop;
    prepMs: number;
  }

  const startPrep = (variant: ShotVariant): Promise<PreparedCrop | null> => {
    const prepStartedAt = Date.now();

    return (async () => {
      try {
        const saved = variant.enhanced
          ? baseCropUri
            ? await saveEnhancedCrop(baseCropUri)
            : null
          : await saveCrop(photo.image, variant.rect);

        if (!saved) {
          return null;
        }

        const prepMs = Date.now() - prepStartedAt;

        if (built) {
          deleteFileQuietly(saved.uri);
          return null;
        }

        cropUris.push(saved.uri);

        return { saved, prepMs };
      } catch (error) {
        console.warn('[ocr] falha ao preparar recorte', variant.id, error);
        return null;
      }
    })();
  };

  let pendingPrep: Promise<PreparedCrop | null> | null =
    variants.length > 0 ? startPrep(variants[0]) : null;

  for (let index = 0; index < variants.length; index += 1) {
    const variant = variants[index];
    const prepared = await (pendingPrep ?? startPrep(variant));
    pendingPrep = null;

    if (!prepared) {
      continue;
    }

    const { saved, prepMs } = prepared;

    if (variant.id === 'base') {
      baseCropUri = saved.uri;
    }

    if (index + 1 < variants.length) {
      pendingPrep = startPrep(variants[index + 1]);
    }

    const ocrStartedAt = Date.now();
    let ocr: TextRecognitionResult;

    try {
      ocr = await TextRecognition.recognize(
        saved.uri,
        TextRecognitionScript.LATIN,
      );
    } catch (error) {
      deleteFileQuietly(saved.uri);
      throw error;
    }

    const durationMs = Date.now() - ocrStartedAt;
    ocrMs += durationMs;

    const parsed = parseCollectorShot(toOcrLines(ocr.blocks));
    attempts.push({ variantId: variant.id, parsed, durationMs });

    records.push({
      variantId: variant.id,
      cardScale: variant.cardScale,
      enhanced: variant.enhanced,
      rect: variant.rect,
      prepMs,
      durationMs,
      width: saved.width,
      height: saved.height,
      parsed: parsed.info,
      rule: parsed.candidate?.rule ?? null,
      rejectReason: parsed.rejectReason,
      text: ocr.text.trim(),
      uri: saved.uri,
    });

    if (!keptUri) {
      keptUri = saved.uri;
      keptText = ocr.text.trim();
      keptRect = variant.rect;
    }

    const decision = evaluateAttempts(attempts, {
      elapsedMs: Date.now() - ocrStageStartedAt,
      hasMore: records.length < variants.length,
      deadlineMs,
      repair: setCodeIndex.repair,
    });

    if (decision.kind === 'accept') {
      return build(decision.info, decision.rule, null);
    }

    if (decision.kind === 'reject') {
      return build(null, null, decision.reason);
    }
  }

  return build(null, null, attempts.length === 0 ? 'no_anchor' : 'unconfirmed');
}

function collectAllCandidates(attempts: LadderAttempt[]): Candidate[] {
  const byRule = { strict: 3, same_line: 2, pair: 1 } as const;

  return attempts
    .flatMap((attempt) => attempt.parsed.candidates)
    .sort((a, b) => byRule[b.rule] - byRule[a.rule] || b.score - a.score);
}

export function toOcrLines(blocks: TextRecognitionResult['blocks']): OcrLine[] {
  const lines: OcrLine[] = [];

  for (const block of blocks) {
    for (const line of block.lines) {
      lines.push({
        text: line.text,
        top: Math.round(line.frame?.top ?? 0),
        left: Math.round(line.frame?.left ?? 0),
        width: Math.round(line.frame?.width ?? 0),
        height: Math.round(line.frame?.height ?? 0),
      });
    }
  }

  return lines.sort((a, b) => a.top - b.top || a.left - b.left);
}

export function deleteFileQuietly(uri: string | null | undefined): void {
  if (!uri) {
    return;
  }

  try {
    new File(uri).delete();
  } catch {
    // Arquivo já removido ou inacessível: nada a fazer.
  }
}
