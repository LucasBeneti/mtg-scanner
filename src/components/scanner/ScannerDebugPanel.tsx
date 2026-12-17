import React, { useEffect, useState } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useAppT } from '../../i18n/useAppT';
import type { LadderRejectReason } from '../../services/ocrLadder';
import type { AttemptRecord } from '../../services/ocrPipeline';
import {
  listCorpusEntries,
  replayCorpus,
  saveCorpusEntry,
  type ReplaySummary,
} from '../../services/scanCorpus';
import { fonts, radius, scannerColors as colors } from '../../theme/tokens';
import type { ParsedCollectorInfo } from '../../types/card';
import type { Rect } from '../../types/geometry';

export type ShotFailureReason = LadderRejectReason | 'unknown_set';

export interface ShotDebugSnapshot {
  photoUri: string;
  croppedUri: string;
  rawText: string;
  titleText: string | null;
  photoWidth: number;
  photoHeight: number;
  decodedWidth: number;
  decodedHeight: number;
  cropRect: Rect | null;
  focusLocked: boolean;
  captureMs: number;
  decodeMs: number;
  ocrMs: number;
  totalMs: number;
  attempts: AttemptRecord[];
  parsedCandidate: ParsedCollectorInfo | null;
  rejectReason: ShotFailureReason | null;
  parsedBy: string | null;
  blurScore: number | null;
  recaptured: boolean;
  errorMessage?: string;
}

interface ScannerDebugPanelProps {
  top: number;
  snapshot: ShotDebugSnapshot | null;
  onError: (message: string) => void;
}

const DEBUG_PHOTO_BOX = { width: 132, height: 132 } as const;
const WHITESPACE_PATTERN = /\s+/g;

function DebugPhotoOverlay({ snapshot }: { snapshot: ShotDebugSnapshot }) {
  const { decodedWidth, decodedHeight } = snapshot;

  if (!decodedWidth || !decodedHeight || !snapshot.photoUri) {
    return null;
  }

  const scale = Math.min(
    DEBUG_PHOTO_BOX.width / decodedWidth,
    DEBUG_PHOTO_BOX.height / decodedHeight,
  );
  const drawWidth = decodedWidth * scale;
  const drawHeight = decodedHeight * scale;
  const offsetX = (DEBUG_PHOTO_BOX.width - drawWidth) / 2;
  const offsetY = (DEBUG_PHOTO_BOX.height - drawHeight) / 2;

  return (
    <View style={styles.debugPhotoBox}>
      <Image
        source={{ uri: snapshot.photoUri }}
        style={{
          position: 'absolute',
          left: offsetX,
          top: offsetY,
          width: drawWidth,
          height: drawHeight,
        }}
        resizeMode='stretch'
      />
      {snapshot.attempts.map((attempt) => (
        <View
          key={attempt.variantId}
          style={[
            styles.debugCropRect,
            attempt.variantId === 'base' && styles.debugCropRectBase,
            {
              left: offsetX + attempt.rect.x * scale,
              top: offsetY + attempt.rect.y * scale,
              width: Math.max(2, attempt.rect.width * scale),
              height: Math.max(2, attempt.rect.height * scale),
            },
          ]}
        />
      ))}
    </View>
  );
}

async function countCorpusEntries(): Promise<number | null> {
  if (!__DEV__) {
    return null;
  }

  try {
    return (await listCorpusEntries()).length;
  } catch {
    return null;
  }
}

export const ScannerDebugPanel = React.memo(function ScannerDebugPanel({
  top,
  snapshot,
  onError,
}: ScannerDebugPanelProps) {
  const t = useAppT();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [corpusCount, setCorpusCount] = useState(0);
  const [corpusTruth, setCorpusTruth] = useState('');
  const [replaySummary, setReplaySummary] = useState<ReplaySummary | null>(
    null,
  );
  const [corpusBusy, setCorpusBusy] = useState(false);
  const activeCandidate = snapshot?.parsedCandidate;

  useEffect(() => {
    let active = true;

    void countCorpusEntries().then((count) => {
      if (active && count !== null) {
        setCorpusCount(count);
      }
    });

    return () => {
      active = false;
    };
  }, []);

  const handleSaveCorpus = async () => {
    const photoUri = snapshot?.photoUri;

    if (!photoUri) {
      return;
    }

    setCorpusBusy(true);

    try {
      await saveCorpusEntry({ photoUri, truth: corpusTruth });
      setCorpusTruth('');
      setReplaySummary(null);
      const count = await countCorpusEntries();

      if (count !== null) {
        setCorpusCount(count);
      }
    } catch (error) {
      onError(
        error instanceof Error ? error.message : t('scanner.corpusSaveFailed'),
      );
    } finally {
      setCorpusBusy(false);
    }
  };

  const handleReplayCorpus = async () => {
    setCorpusBusy(true);

    try {
      setReplaySummary(
        await replayCorpus({ width: windowWidth, height: windowHeight }),
      );
    } catch (error) {
      onError(
        error instanceof Error ? error.message : t('scanner.replayFailed'),
      );
    } finally {
      setCorpusBusy(false);
    }
  };

  return (
    <View style={[styles.debugPanel, { top }]} pointerEvents='box-none'>
      <View style={styles.debugHeaderRow}>
        <Text style={styles.debugBadge}>DEBUG OCR + PARSER</Text>
        <Text style={styles.debugMeta}>
          {snapshot
            ? t('scanner.debugCrops', {
                count: snapshot.attempts.length,
                ms: snapshot.totalMs,
              })
            : t('scanner.waiting')}
        </Text>
      </View>

      <View style={styles.debugBodyRow}>
        {snapshot?.photoUri ? (
          <DebugPhotoOverlay snapshot={snapshot} />
        ) : snapshot?.croppedUri ? (
          <Image
            source={{ uri: snapshot.croppedUri }}
            style={styles.cropPreview}
            resizeMode='contain'
          />
        ) : (
          <View style={[styles.cropPreview, styles.cropPlaceholder]}>
            <Text style={styles.cropPlaceholderText}>{t('scanner.crop')}</Text>
          </View>
        )}

        <View style={styles.ocrTextBox}>
          <View>
            <Text style={styles.ocrLabel}>{t('scanner.rawOcr')}</Text>
            <Text style={styles.ocrRawText} numberOfLines={3}>
              {snapshot?.errorMessage
                ? t('scanner.errorColon', { message: snapshot.errorMessage })
                : snapshot?.rawText
                  ? snapshot.rawText.replace(WHITESPACE_PATTERN, ' ')
                  : t('scanner.noTextDetected')}
            </Text>
          </View>

          <View>
            <Text style={styles.ocrLabel}>{t('scanner.titleLabel')}</Text>
            <Text style={styles.ocrRawText} numberOfLines={1}>
              {snapshot?.titleText ?? '—'}
            </Text>
          </View>

          <View>
            <Text style={styles.ocrLabel}>{t('scanner.parser')}</Text>
            <Text
              style={[
                styles.parsedValue,
                activeCandidate && styles.parsedValueConfirmed,
                !activeCandidate &&
                  snapshot?.rejectReason &&
                  styles.parsedValueRejected,
              ]}
            >
              {activeCandidate
                ? `set="${activeCandidate.setCode}" • number="${activeCandidate.collectorNumber}"${snapshot?.parsedBy ? ` (${snapshot.parsedBy})` : ''}`
                : snapshot?.rejectReason
                  ? t(`scanner.reject.${snapshot.rejectReason}`)
                  : t('scanner.waiting')}
            </Text>
          </View>

          <View>
            <Text style={styles.ocrLabel}>{t('scanner.crops')}</Text>
            {snapshot?.attempts.length ? (
              snapshot.attempts.map((attempt) => (
                <Text key={attempt.variantId} style={styles.debugAttemptText}>
                  {`${attempt.variantId} · ${attempt.width}×${attempt.height} · prep ${attempt.prepMs}ms · ocr ${attempt.durationMs}ms · ${
                    attempt.parsed
                      ? `${attempt.parsed.setCode} ${attempt.parsed.collectorNumber}`
                      : (attempt.rejectReason ?? '—')
                  }`}
                </Text>
              ))
            ) : (
              <Text style={styles.debugAttemptText}>—</Text>
            )}
          </View>
        </View>
      </View>

      <View style={styles.debugFooter}>
        <Text style={styles.debugFooterText}>
          {snapshot
            ? t('scanner.debugPhoto', {
                width: snapshot.photoWidth,
                height: snapshot.photoHeight,
                decodedWidth: snapshot.decodedWidth,
                decodedHeight: snapshot.decodedHeight,
              })
            : '—'}
        </Text>
        <Text style={styles.debugFooterText}>
          {snapshot?.cropRect
            ? t('scanner.debugCropRect', {
                width: snapshot.cropRect.width,
                height: snapshot.cropRect.height,
                x: snapshot.cropRect.x,
                y: snapshot.cropRect.y,
              })
            : t('scanner.cropNone')}
        </Text>
        <Text style={styles.debugFooterText}>
          {snapshot
            ? t('scanner.debugTimings', {
                capture: snapshot.captureMs,
                decode: snapshot.decodeMs,
                ocr: snapshot.ocrMs,
              }) +
              ' · ' +
              t(
                snapshot.focusLocked
                  ? 'scanner.debugFocusLocked'
                  : 'scanner.debugFocusAuto',
              ) +
              (snapshot.blurScore !== null
                ? t('scanner.debugSharpness', {
                    score: Math.round(snapshot.blurScore),
                  })
                : '') +
              (snapshot.recaptured ? t('scanner.debugRecaptured') : '')
            : '—'}
        </Text>
      </View>

      {__DEV__ ? (
        <View style={styles.corpusBox}>
          <Text style={styles.ocrLabel}>
            {t('scanner.corpusLabel', { count: corpusCount })}
          </Text>
          <View style={styles.corpusRow}>
            <TextInput
              style={styles.corpusInput}
              value={corpusTruth}
              onChangeText={setCorpusTruth}
              placeholder='BLB 64'
              placeholderTextColor={colors.scannerMuted}
              autoCapitalize='characters'
              autoCorrect={false}
            />
            <Pressable
              style={[
                styles.corpusButton,
                (!snapshot?.photoUri || corpusBusy) &&
                  styles.corpusButtonDisabled,
              ]}
              onPress={() => void handleSaveCorpus()}
              disabled={!snapshot?.photoUri || corpusBusy}
              accessibilityRole='button'
            >
              <Text style={styles.corpusButtonText}>
                {t('scanner.corpusSave')}
              </Text>
            </Pressable>
            <Pressable
              style={[
                styles.corpusButton,
                styles.corpusButtonSecondary,
                corpusBusy && styles.corpusButtonDisabled,
              ]}
              onPress={() => void handleReplayCorpus()}
              disabled={corpusBusy}
              accessibilityRole='button'
            >
              <Text style={styles.corpusButtonText}>
                {corpusBusy ? '…' : t('scanner.corpusReplay')}
              </Text>
            </Pressable>
          </View>
          {replaySummary ? (
            <Text style={styles.corpusResult}>
              {t('scanner.corpusSummary', {
                exact: replaySummary.exact,
                total: replaySummary.total,
                wrong: replaySummary.wrong,
                empty: replaySummary.empty,
                error: replaySummary.error,
              })}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  debugPanel: {
    position: 'absolute',
    left: 20,
    right: 20,
    backgroundColor: 'rgba(14, 21, 18, 0.94)',
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    padding: 14,
    borderWidth: 1,
    borderColor: colors.scannerHairline,
    gap: 8,
  },
  debugHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  debugBadge: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.6,
    color: colors.brassBright,
  },
  debugMeta: {
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.scannerMuted,
  },
  debugBodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cropPreview: {
    width: 72,
    height: 100,
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: colors.brassBright,
  },
  cropPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cropPlaceholderText: {
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.scannerMuted,
  },
  ocrTextBox: {
    flex: 1,
    gap: 4,
  },
  ocrLabel: {
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.scannerMuted,
  },
  ocrRawText: {
    color: '#E8E3D8',
    fontSize: 12,
    fontFamily: 'monospace',
  },
  parsedValue: {
    color: colors.brassBright,
    fontSize: 12,
    fontFamily: 'monospace',
  },
  parsedValueConfirmed: {
    color: colors.jadeLight,
  },
  parsedValueRejected: {
    color: '#F0A18A',
  },
  debugFooter: {
    gap: 1,
  },
  debugFooterText: {
    color: '#8C877C',
    fontSize: 12,
    lineHeight: 12,
    fontFamily: 'monospace',
  },
  debugPhotoBox: {
    width: DEBUG_PHOTO_BOX.width,
    height: DEBUG_PHOTO_BOX.height,
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: colors.brassBright,
    overflow: 'hidden',
  },
  debugCropRect: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: colors.jadeLight,
  },
  debugCropRectBase: {
    borderColor: colors.brassBright,
  },
  debugAttemptText: {
    color: '#E8E3D8',
    fontSize: 12,
    lineHeight: 12,
    fontFamily: 'monospace',
  },
  corpusBox: {
    gap: 6,
    borderTopWidth: 1,
    borderTopColor: colors.scannerHairline,
    paddingTop: 8,
  },
  corpusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  corpusInput: {
    flex: 1,
    minHeight: 34,
    paddingHorizontal: 8,
    borderRadius: 9,
    borderCurve: 'continuous',
    backgroundColor: '#1A211D',
    borderWidth: 1,
    borderColor: colors.scannerHairline,
    color: colors.white,
    fontFamily: fonts.ui,
    fontSize: 16,
  },
  corpusButton: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 9,
    borderCurve: 'continuous',
    backgroundColor: colors.jade,
  },
  corpusButtonSecondary: {
    backgroundColor: '#2A322D',
  },
  corpusButtonDisabled: {
    opacity: 0.45,
  },
  corpusButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    color: colors.white,
  },
  corpusResult: {
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.jadeLight,
  },
});
