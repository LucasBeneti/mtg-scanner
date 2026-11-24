import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Camera,
  CommonResolutions,
  useCameraPermission,
  usePhotoOutput,
  type CameraRef,
} from 'react-native-vision-camera';
import { CameraOverlay } from '../components/CameraOverlay';
import {
  CardResultSheet,
  getCardPeekHeight,
} from '../components/CardResultSheet';
import { ManualFallbackModal } from '../components/ManualFallbackModal';
import { useScannerAnalytics } from '../hooks/useScannerAnalytics';
import { track } from '../services/analytics';
import { normalizeCollectorNumber } from '../services/collectorParser';
import {
  rankCandidates,
  type RankedCandidate,
} from '../services/candidateRanking';
import { measureBlurFromFile } from '../services/imageOps';
import type { LadderRejectReason } from '../services/ocrLadder';
import { BLUR_RETAKE_BELOW } from '../services/ocrPreprocess';
import {
  deleteFileQuietly,
  readCollectorFromPhoto,
  type AttemptRecord,
  type ShotReadResult,
} from '../services/ocrPipeline';
import {
  listCorpusEntries,
  replayCorpus,
  saveCorpusEntry,
  type ReplaySummary,
} from '../services/scanCorpus';
import { setCodeIndex } from '../services/setCodes';
import { cardFrameRect, collectorBoxRect } from '../services/shotGeometry';
import {
  addCardToList,
  getListById,
  getListItemsForCard,
  ListNotFoundError,
  touchListAccess,
} from '../services/listsRepository';
import {
  fetchCardBySetAndNumber,
  fetchFirstExistingCandidate,
  type CardCandidateRef,
  type FetchCardResult,
  ScryfallError,
} from '../services/scryfall';
import type { Rect } from '../types/geometry';
import type { ParsedCollectorInfo } from '../types/card';
import type { CardFinish, CardList } from '../types/list';
import { getAvailableFinishes } from '../utils/cardSnapshot';
import { getUsdPriceCentsForFinish } from '../utils/money';

/** Tempo máximo esperando o foco assentar antes de capturar mesmo assim */
const FOCUS_TIMEOUT_MS = 2_500;

function getLookupErrorKind(
  error: unknown,
): 'not_found' | 'rate_limited' | 'network' | 'http_error' {
  if (!(error instanceof ScryfallError)) {
    return 'network';
  }

  if (error.status === 404) {
    return 'not_found';
  }

  if (error.status === 429) {
    return 'rate_limited';
  }

  return 'http_error';
}

type ShotState = 'idle' | 'focusing' | 'capturing' | 'reading';

interface CapturedPhoto {
  uri: string;
  width: number;
  height: number;
}

/** Motivos de falha que o app reporta (parser + validação de sigla). */
type ShotFailureReason = LadderRejectReason | 'unknown_set';

interface ShotDebugSnapshot {
  /** Foto capturada — só é mantida em desenvolvimento (painel aberto). */
  photoUri: string;
  croppedUri: string;
  rawText: string;
  photoWidth: number;
  photoHeight: number;
  decodedWidth: number;
  decodedHeight: number;
  cropRect: Rect | null;
  focusMs: number;
  captureMs: number;
  ocrMs: number;
  totalMs: number;
  attempts: AttemptRecord[];
  parsedCandidate: ParsedCollectorInfo | null;
  rejectReason: ShotFailureReason | null;
  /** Regra do parser que aceitou a leitura. */
  parsedBy: string | null;
  blurScore: number | null;
  recaptured: boolean;
  errorMessage?: string;
}

const SHOT_REJECT_LABELS: Record<ShotFailureReason, string> = {
  no_anchor: 'não achei o rodapé na foto',
  no_number: 'achei a edição, mas não o número',
  unsupported_number: 'número no formato PLST (fora do escopo)',
  disagreement: 'duas leituras diferentes do rodapé',
  unconfirmed: 'leitura não confirmada',
  unknown_set: 'sigla de edição desconhecida',
};

const SHOT_REJECT_HINTS: Record<ShotFailureReason, string> = {
  no_anchor: 'Aproxime a câmera, evite reflexo e mantenha a carta reta.',
  no_number: 'Encaixe o código inteiro na caixa amarela.',
  unsupported_number: 'Esta carta usa o formato antigo PLST. Digite o código.',
  disagreement: 'Segure firme e tente de novo com a carta alinhada.',
  unconfirmed: 'Segure firme e tente de novo com a carta alinhada.',
  unknown_set: 'Confira a sigla da edição e digite o código.',
};

/**
 * Envolve uma promise com timeout: o foco nunca pode deixar o botão preso.
 * A promise original continua rodando, mas seu resultado é ignorado.
 */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}


interface ExistingItemsState {
  listId: number;
  cardId: string;
  quantities: Record<CardFinish, number>;
}

interface AddedToastState {
  message: string;
  listId: number;
  listName: string;
}

const DEBUG_PHOTO_BOX = { width: 132, height: 132 } as const;

/**
 * Foto com os retângulos de todas as variantes desenhados por cima.
 *
 * É a verificação visual da premissa de geometria (preview 4:3 → foto): se a
 * caixa do rodapé não cair sobre as letras, o mapeamento está errado naquele
 * aparelho.
 */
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

interface ScannerScreenProps {
  activeListId?: number | null;
}

export function ScannerScreen({ activeListId = null }: ScannerScreenProps) {
  const insets = useSafeAreaInsets();
  const { hasPermission, canRequestPermission, requestPermission } =
    useCameraPermission();

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const cardFrame = cardFrameRect({
    width: windowWidth,
    height: windowHeight,
  });

  const photoOutput = usePhotoOutput({
    // Foto única: vale usar a resolução cheia e priorizar qualidade.
    targetResolution: CommonResolutions.UHD_4_3,
    quality: 1,
    qualityPrioritization: 'quality',
  });

  const cameraRef = useRef<CameraRef>(null);

  const [isCameraConfigured, setIsCameraConfigured] = useState(false);
  const [isCameraStarted, setIsCameraStarted] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [hasToggledTorch, setHasToggledTorch] = useState(false);
  const [showDebugPanel, setShowDebugPanel] = useState(false);
  const [isScreenFocused, setIsScreenFocused] = useState(false);

  const [shotState, setShotState] = useState<ShotState>('idle');
  const [shotError, setShotError] = useState<string | null>(null);
  const [debugSnapshot, setDebugSnapshot] =
    useState<ShotDebugSnapshot | null>(null);
  const [confirmedCardInfo, setConfirmedCardInfo] =
    useState<ParsedCollectorInfo | null>(null);

  const [isFetchingScryfall, setIsFetchingScryfall] = useState(false);
  const [lastReadResult, setLastReadResult] = useState<FetchCardResult | null>(
    null,
  );
  const [scryfallError, setScryfallError] = useState<string | null>(null);
  const [manualModalVisible, setManualModalVisible] = useState(false);
  const [manualPrefill, setManualPrefill] = useState<string | null>(null);
  const [corpusCount, setCorpusCount] = useState(0);
  const [corpusTruth, setCorpusTruth] = useState('');
  const [replaySummary, setReplaySummary] = useState<ReplaySummary | null>(null);
  const [corpusBusy, setCorpusBusy] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [activeList, setActiveList] = useState<CardList | null>(null);
  const [listModeError, setListModeError] = useState<string | null>(null);
  const [existingItems, setExistingItems] = useState<ExistingItemsState | null>(
    null,
  );
  const [addedToast, setAddedToast] = useState<AddedToastState | null>(null);

  const lastCropUriRef = useRef<string | null>(null);
  const lastPhotoUriRef = useRef<string | null>(null);
  const shotInFlightRef = useRef(false);

  const {
    recordScanAttempt,
    recordOcrError,
    recordCodeDetected,
    recordLookupSucceeded,
    recordLookupFailed,
    recordManualEntry,
    recordCardAdded,
    recordCardSkipped,
    recordTorchUsed,
  } = useScannerAnalytics({
    mode: activeListId != null ? 'list' : 'quick',
    listId: activeListId,
  });

  // Remove o recorte anterior só depois que o novo já está na tela, para não
  // quebrar a miniatura do painel de debug.
  useEffect(() => {
    const currentUri = debugSnapshot?.croppedUri;
    if (!currentUri) {
      return;
    }

    const previousUri = lastCropUriRef.current;
    lastCropUriRef.current = currentUri;

    if (previousUri && previousUri !== currentUri) {
      deleteFileQuietly(previousUri);
    }
  }, [debugSnapshot?.croppedUri]);

  // A foto fica no cache para o overlay do painel e o corpus; a anterior é
  // descartada assim que a nova entra na tela.
  useEffect(() => {
    const currentUri = debugSnapshot?.photoUri;
    if (!currentUri) {
      return;
    }

    const previousUri = lastPhotoUriRef.current;
    lastPhotoUriRef.current = currentUri;

    if (previousUri && previousUri !== currentUri) {
      deleteFileQuietly(previousUri);
    }
  }, [debugSnapshot?.photoUri]);

  const refreshCorpusCount = useCallback(async () => {
    if (!__DEV__) {
      return;
    }

    try {
      setCorpusCount((await listCorpusEntries()).length);
    } catch {
      // Corpus é ferramenta de desenvolvimento: falha não pode atrapalhar.
    }
  }, []);

  useEffect(() => {
    void refreshCorpusCount();
  }, [refreshCorpusCount]);

  useEffect(() => {
    if (!hasPermission && canRequestPermission) {
      requestPermission();
    }
  }, [hasPermission, canRequestPermission, requestPermission]);

  useFocusEffect(
    useCallback(() => {
      setIsScreenFocused(true);
      return () => setIsScreenFocused(false);
    }, []),
  );

  useFocusEffect(
    useCallback(() => {
      if (activeListId == null) {
        setActiveList(null);
        setListModeError(null);
        return;
      }

      let active = true;

      void (async () => {
        try {
          await touchListAccess(activeListId).catch(() => undefined);
          const list = await getListById(activeListId);

          if (!active) return;

          if (list) {
            setActiveList(list);
            setListModeError(null);
          } else {
            setActiveList(null);
            setListModeError(
              'Lista não encontrada. Você pode continuar escaneando sem adicionar.',
            );
          }
        } catch (error) {
          console.warn('[lists] falha ao carregar lista ativa', error);

          if (active) {
            setActiveList(null);
            setListModeError(
              'Não foi possível carregar a lista. Escaneie sem adicionar.',
            );
          }
        }
      })();

      return () => {
        active = false;
      };
    }, [activeListId]),
  );

  useEffect(() => {
    if (!activeList || !lastReadResult) {
      return;
    }

    const listId = activeList.id;
    const cardId = lastReadResult.card.id;
    let active = true;

    void (async () => {
      try {
        const items = await getListItemsForCard(listId, cardId);

        if (!active) return;

        const quantities: Record<CardFinish, number> = {
          normal: 0,
          foil: 0,
          etched: 0,
        };

        for (const item of items) {
          quantities[item.finish] = item.quantity;
        }

        setExistingItems({ listId, cardId, quantities });
      } catch (error) {
        console.warn('[lists] falha ao carregar quantidades existentes', error);

        if (active) {
          setExistingItems({
            listId,
            cardId,
            quantities: { normal: 0, foil: 0, etched: 0 },
          });
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [activeList, lastReadResult]);

  useEffect(() => {
    if (!addedToast) return;

    const timer = setTimeout(() => setAddedToast(null), 5000);

    return () => clearTimeout(timer);
  }, [addedToast]);

  const lookupCardInScryfall = useCallback(
    async (
      parsed: ParsedCollectorInfo,
      source: 'auto' | 'manual',
      ranked: RankedCandidate[] = [],
    ) => {
      const startedAt = Date.now();

      setAddedToast(null);
      setIsFetchingScryfall(true);
      setScryfallError(null);

      const candidates: CardCandidateRef[] =
        ranked.length > 0
          ? ranked.map(({ setCode, collectorNumber }) => ({
              setCode,
              collectorNumber,
            }))
          : [{ setCode: parsed.setCode, collectorNumber: parsed.collectorNumber }];

      let candidateRank: number | null = null;

      try {
        // No fluxo automático todas as hipóteses vão em uma única requisição:
        // uma letra errada no rodapé deixa de virar "carta não encontrada".
        const hit =
          source === 'auto'
            ? await fetchFirstExistingCandidate(candidates)
            : null;

        const result =
          hit ??
          (await fetchCardBySetAndNumber(
            parsed.setCode,
            parsed.collectorNumber,
          ));
        const card = result.card;
        candidateRank = hit ? hit.candidateIndex + 1 : null;

        setLastReadResult(result);
        setSheetExpanded(true);
        setManualPrefill(null);

        recordLookupSucceeded();
        track('scan lookup succeeded', {
          source,
          from_cache: result.fromCache,
          latency_ms: Date.now() - startedAt,
          set_code: card.set,
          collector_number: card.collector_number,
          has_usd_price: Boolean(
            card.prices.usd || card.prices.usd_foil || card.prices.usd_etched,
          ),
          finish_count: getAvailableFinishes(card).length,
          candidate_rank: candidateRank,
          candidates_tried: candidates.length,
          set_repaired: hit
            ? hit.candidate.setCode !== parsed.setCode
            : false,
        });
        track('card sheet expanded', {
          source,
          from_cache: result.fromCache,
        });
      } catch (err) {
        const httpStatus =
          err instanceof ScryfallError ? (err.status ?? null) : null;

        recordLookupFailed();
        track('scan lookup failed', {
          source,
          error_kind: getLookupErrorKind(err),
          http_status: httpStatus,
          latency_ms: Date.now() - startedAt,
          set_code: parsed.setCode,
          collector_number: parsed.collectorNumber,
          candidate_rank: candidateRank,
        });

        if (err instanceof ScryfallError) {
          setScryfallError(err.message);
        } else {
          setScryfallError(
            'Falha de conexão ao consultar a Scryfall. Verifique a internet.',
          );
        }

        // Deixa o código lido pré-preenchido: corrigir uma letra é muito mais
        // rápido do que digitar os dois tokens de novo.
        const top = candidates[0];
        setManualPrefill(
          top
            ? `${top.setCode.toUpperCase()} ${top.collectorNumber}`
            : `${parsed.setCode.toUpperCase()} ${parsed.collectorNumber}`,
        );
      } finally {
        setIsFetchingScryfall(false);
      }
    },
    [recordLookupFailed, recordLookupSucceeded],
  );

  const handleAddToList = useCallback(
    async ({ finish, quantity }: { finish: CardFinish; quantity: number }) => {
      if (!activeList || !lastReadResult) {
        throw new Error('Lista ou carta indisponível para adicionar.');
      }

      const card = lastReadResult.card;
      const entryPriceUsdCents = getUsdPriceCentsForFinish(card, finish);
      const existingQuantity =
        existingItems &&
        existingItems.listId === activeList.id &&
        existingItems.cardId === card.id
          ? existingItems.quantities[finish]
          : 0;

      try {
        await addCardToList({
          listId: activeList.id,
          card,
          finish,
          quantity,
          entryPriceUsdCents,
          now: Date.now(),
        });
      } catch (error) {
        track('card add failed', {
          list_id: activeList.id,
          error_kind:
            error instanceof ListNotFoundError ? 'list_not_found' : 'unknown',
        });

        if (error instanceof ListNotFoundError) {
          setActiveList(null);
          setListModeError(
            'Lista não encontrada. Você pode continuar escaneando sem adicionar.',
          );
        }
        throw error;
      }

      recordCardAdded();
      track('card added to list', {
        list_id: activeList.id,
        set_code: card.set,
        collector_number: card.collector_number,
        finish,
        quantity,
        was_already_in_list: existingQuantity > 0,
        has_entry_price: entryPriceUsdCents != null,
      });

      setExistingItems((current) => {
        if (
          !current ||
          current.listId !== activeList.id ||
          current.cardId !== card.id
        ) {
          return current;
        }

        return {
          ...current,
          quantities: {
            ...current.quantities,
            [finish]: current.quantities[finish] + quantity,
          },
        };
      });

      setSheetExpanded(false);
      setAddedToast({
        message:
          quantity === 1
            ? 'Carta adicionada à lista'
            : `${quantity} cópias adicionadas à lista`,
        listId: activeList.id,
        listName: activeList.name,
      });
    },
    [activeList, existingItems, lastReadResult, recordCardAdded],
  );

  const handleViewAddedList = () => {
    if (!addedToast) return;

    const listId = addedToast.listId;
    setAddedToast(null);
    router.replace({
      pathname: '/lists/[id]',
      params: { id: String(listId) },
    });
  };

  const canShoot =
    isScreenFocused &&
    isCameraConfigured &&
    isCameraStarted &&
    !isFetchingScryfall &&
    !sheetExpanded &&
    !manualModalVisible;

  const readCardOnce = useCallback(async () => {
    if (shotInFlightRef.current || !canShoot) {
      return;
    }

    shotInFlightRef.current = true;
    setShotError(null);
    setScryfallError(null);
    setShotState('focusing');
    const startedAt = Date.now();
    const keepPhoto = __DEV__ && showDebugPanel;
    let focusMs = 0;
    let captureMs = 0;
    let blurScore: number | null = null;
    let recaptured = false;
    let currentPhoto: CapturedPhoto | null = null;
    let readResult: ShotReadResult | null = null;

    /** Captura uma foto e normaliza o URI. */
    const capturePhoto = async (): Promise<CapturedPhoto> => {
      setShotState('capturing');
      const captureStartedAt = Date.now();
      const photo = await photoOutput.capturePhotoToFile(
        { enableShutterSound: false, flashMode: 'off' },
        {},
      );
      captureMs += Date.now() - captureStartedAt;

      return {
        uri: photo.filePath.startsWith('file://')
          ? photo.filePath
          : `file://${photo.filePath}`,
        width: photo.width,
        height: photo.height,
      };
    };

    /** Roda a escada de recortes na foto atual. */
    const readPhoto = (photo: CapturedPhoto): Promise<ShotReadResult> => {
      setShotState('reading');

      return readCollectorFromPhoto({
        photoUri: photo.uri,
        photoSize: { width: photo.width, height: photo.height },
        viewport: { width: windowWidth, height: windowHeight },
      });
    };

    try {
      // 1. Foca no rodapé e espera o foco assentar (com timeout de segurança).
      const frame = cardFrameRect({ width: windowWidth, height: windowHeight });
      const box = collectorBoxRect(frame);
      const focusStartedAt = Date.now();

      await withTimeout(
        cameraRef.current?.focusTo(
          { x: box.x + box.width / 2, y: box.y + box.height / 2 },
          {
            responsiveness: 'snappy',
            adaptiveness: 'locked',
            autoResetAfter: null,
          },
        ) ?? Promise.resolve(),
        FOCUS_TIMEOUT_MS,
      ).catch(() => undefined);

      focusMs = Date.now() - focusStartedAt;

      // 2. Uma foto: todos os recortes derivam dela.
      currentPhoto = await capturePhoto();
      readResult = await readPhoto(currentPhoto);

      // 3. Foto tremida tem recorte ilegível: uma recaptura automática custa
      //    menos do que pedir ao usuário para apertar de novo num frame ruim.
      if (!readResult.info && readResult.croppedUri) {
        blurScore = await measureBlurFromFile(readResult.croppedUri);

        if (blurScore !== null && blurScore < BLUR_RETAKE_BELOW) {
          recaptured = true;
          deleteFileQuietly(readResult.croppedUri);
          deleteFileQuietly(currentPhoto.uri);
          currentPhoto = await capturePhoto();
          readResult = await readPhoto(currentPhoto);
        }
      }

      const parsed = readResult.info;
      let failureReason: ShotFailureReason | null = readResult.rejectReason;

      // A sigla precisa existir na Scryfall: assim "o OCR leu lixo" não vira
      // uma requisição e não vira "carta não encontrada".
      if (parsed && !failureReason && !setCodeIndex.repair(parsed.setCode)) {
        failureReason = 'unknown_set';
      }

      // O resultado aceito vai **primeiro**: o consenso entre recortes pode
      // discordar da ordem de score do parser, e a consulta à Scryfall devolve
      // a primeira hipótese que existir.
      const ranked: RankedCandidate[] =
        parsed && !failureReason
          ? rankCandidates(
              [
                {
                  setCode: parsed.setCode,
                  collectorNumber: parsed.collectorNumber,
                  rule: readResult.rule,
                },
                ...readResult.candidates.map((candidate) => ({
                  setCode: candidate.setCode,
                  collectorNumber: normalizeCollectorNumber(candidate.number),
                  rule: candidate.rule,
                })),
              ],
              (raw) => setCodeIndex.repair(raw),
            )
          : [];

      const accepted = parsed && !failureReason ? parsed : null;
      const totalMs = Date.now() - startedAt;

      recordScanAttempt(accepted);

      track('scan shot', {
        result: accepted ? 'parsed' : 'rejected',
        reject_reason: accepted ? null : failureReason,
        focus_ms: focusMs,
        capture_ms: captureMs,
        ocr_ms: readResult.ocrMs,
        total_ms: totalMs,
        rungs: readResult.attempts.length,
        parsed_by: readResult.rule,
        blur_score: blurScore,
        recaptured,
      });

      setDebugSnapshot({
        photoUri: keepPhoto ? currentPhoto.uri : '',
        croppedUri: readResult.croppedUri,
        rawText: readResult.rawText,
        photoWidth: readResult.photoWidth,
        photoHeight: readResult.photoHeight,
        decodedWidth: readResult.decodedWidth,
        decodedHeight: readResult.decodedHeight,
        cropRect: readResult.cropRect,
        focusMs,
        captureMs,
        ocrMs: readResult.ocrMs,
        totalMs,
        attempts: readResult.attempts,
        parsedCandidate: parsed,
        rejectReason: accepted ? null : failureReason,
        parsedBy: readResult.rule,
        blurScore,
        recaptured,
      });

      if (!accepted) {
        const reason = failureReason ?? 'no_anchor';

        setShotError(`Não consegui ler o código. ${SHOT_REJECT_HINTS[reason]}`);

        if (parsed) {
          setManualPrefill(
            `${parsed.setCode.toUpperCase()} ${parsed.collectorNumber}`,
          );
        }

        return;
      }

      setShotError(null);
      setConfirmedCardInfo(accepted);
      recordCodeDetected(
        accepted,
        {
          rungsUsed: readResult.attempts.length,
          parsedBy: readResult.rule ?? 'strict',
          setRepaired: ranked[0]?.setRepaired ?? false,
        },
        torchOn,
      );
      void lookupCardInScryfall(accepted, 'auto', ranked);
    } catch (err) {
      const totalMs = Date.now() - startedAt;

      recordScanAttempt(null);
      recordOcrError();
      track('scan shot', {
        result: 'error',
        reject_reason: null,
        focus_ms: focusMs,
        capture_ms: captureMs,
        ocr_ms: 0,
        total_ms: totalMs,
        rungs: 0,
        parsed_by: null,
        blur_score: blurScore,
        recaptured,
      });

      setShotError('Falha ao capturar a foto. Tente de novo.');
      setDebugSnapshot((prev) =>
        prev
          ? {
              ...prev,
              errorMessage:
                err instanceof Error ? err.message : 'Erro ao capturar a foto',
            }
          : null,
      );
    } finally {
      // A foto só sobrevive em desenvolvimento com o painel aberto: é dela que
      // saem o overlay de recorte e a captura para o corpus.
      if (!keepPhoto && currentPhoto) {
        deleteFileQuietly(currentPhoto.uri);
      }

      shotInFlightRef.current = false;
      setShotState('idle');
    }
  }, [
    canShoot,
    lookupCardInScryfall,
    photoOutput,
    recordCodeDetected,
    recordOcrError,
    recordScanAttempt,
    showDebugPanel,
    torchOn,
    windowHeight,
    windowWidth,
  ]);

  useEffect(() => {
    if (!sheetExpanded) return;

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        setSheetExpanded(false);
        return true;
      },
    );

    return () => subscription.remove();
  }, [sheetExpanded]);

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  };

  if (!hasPermission) {
    return (
      <View style={styles.permissionContainer}>
        <StatusBar style='light' />
        <Pressable
          style={[
            styles.backButton,
            styles.permissionBackButton,
            { top: insets.top + 12 },
          ]}
          onPress={handleGoBack}
          accessibilityRole='button'
          accessibilityLabel='Voltar para a tela inicial'
        >
          <Text style={styles.backButtonText}>‹ Início</Text>
        </Pressable>
        <Text style={styles.permissionTitle}>
          Permissão de Câmera Necessária
        </Text>
        <Text style={styles.permissionDescription}>
          Autorize o acesso à câmera para visualizar o scanner de cartas.
        </Text>
        <Pressable style={styles.primaryButton} onPress={requestPermission}>
          <Text style={styles.primaryButtonText}>Permitir Câmera</Text>
        </Pressable>
      </View>
    );
  }

  const activeCandidate = debugSnapshot?.parsedCandidate;
  const shotBannerMessage = scryfallError ?? shotError;
  const isShooting = shotState !== 'idle';

  const toggleTorch = () => {
    recordTorchUsed();
    setHasToggledTorch(true);
    setTorchOn((v) => !v);
  };

  const handleCollapseResultSheet = () => {
    setSheetExpanded(false);
  };

  const handleExpandResultSheet = () => {
    track('card sheet expanded', {
      source: 'peek',
      from_cache: lastReadResult?.fromCache ?? false,
    });
    setSheetExpanded(true);
  };

  const handleSkipCard = () => {
    if (activeList && lastReadResult) {
      track('card skipped', {
        list_id: activeList.id,
        set_code: lastReadResult.card.set,
      });
      recordCardSkipped();
    }

    handleCollapseResultSheet();
  };

  const openManualEntry = (source: 'banner' | 'button') => {
    track('manual entry opened', {
      source,
      reason: scryfallError ? 'lookup_error' : 'ocr_hint',
    });
    setManualModalVisible(true);
  };

  const dismissShotBanner = () => {
    setShotError(null);
    setScryfallError(null);
  };

  const handleSaveCorpus = async () => {
    const photoUri = debugSnapshot?.photoUri;

    if (!photoUri) {
      return;
    }

    setCorpusBusy(true);

    try {
      await saveCorpusEntry({ photoUri, truth: corpusTruth });
      setCorpusTruth('');
      setReplaySummary(null);
      await refreshCorpusCount();
    } catch (error) {
      setShotError(
        error instanceof Error ? error.message : 'Falha ao salvar no corpus.',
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
      setShotError(
        error instanceof Error ? error.message : 'Falha ao rodar o replay.',
      );
    } finally {
      setCorpusBusy(false);
    }
  };

  const isCameraActive =
    isScreenFocused && !sheetExpanded && !manualModalVisible;

  const peekHeight = getCardPeekHeight(insets.bottom);
  const bottomBarBottom = lastReadResult ? peekHeight + 12 : insets.bottom + 16;
  const fallbackBannerBottom = lastReadResult
    ? peekHeight + 84
    : insets.bottom + 84;

  const existingQuantitiesForCard =
    activeList &&
    lastReadResult &&
    existingItems &&
    existingItems.listId === activeList.id &&
    existingItems.cardId === lastReadResult.card.id
      ? existingItems.quantities
      : undefined;

  const hasListModeHeader = Boolean(activeList || listModeError);
  const listModeHeaderTop = insets.top + 56;
  const statusToastTop = insets.top + (hasListModeHeader ? 112 : 56);
  const debugPanelTop = insets.top + (hasListModeHeader ? 152 : 96);

  return (
    <View style={styles.container}>
      <StatusBar style='light' />

      <Camera
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        device='back'
        isActive={isCameraActive}
        torchMode={
          isCameraStarted && (torchOn || hasToggledTorch)
            ? torchOn
              ? 'on'
              : 'off'
            : undefined
        }
        outputs={[photoOutput]}
        enableNativeTapToFocusGesture={true}
        onConfigured={() => {
          setIsCameraConfigured(true);
          void photoOutput
            .prepareSettings([
              { flashMode: 'off', enableDistortionCorrection: false },
            ])
            .catch(() => undefined);
        }}
        onStarted={() => setIsCameraStarted(true)}
        onPreviewStarted={() => setIsCameraStarted(true)}
        onStopped={() => setIsCameraStarted(false)}
        onError={(e) => console.warn('[camera]', e)}
      />

      <CameraOverlay frame={cardFrame} />

      {/* Barra superior: voltar para a Home + toggle do painel de Debug OCR */}
      <View
        style={[styles.topBar, { top: insets.top + 12 }]}
        pointerEvents='box-none'
      >
        <Pressable
          style={styles.backButton}
          onPress={handleGoBack}
          accessibilityRole='button'
          accessibilityLabel='Voltar para a tela inicial'
        >
          <Text style={styles.backButtonText}>‹ Início</Text>
        </Pressable>

        <Pressable
          style={[
            styles.debugToggleButton,
            showDebugPanel && styles.debugToggleButtonActive,
          ]}
          onPress={() => setShowDebugPanel((v) => !v)}
        >
          <Text
            style={[
              styles.debugToggleText,
              showDebugPanel && styles.debugToggleTextActive,
            ]}
          >
            {showDebugPanel ? 'Ocultar Debug OCR' : 'Debug OCR'}
          </Text>
        </Pressable>
      </View>

      {/* Modo lista: indica para qual lista as próximas cartas serão adicionadas */}
      {activeList ? (
        <View
          style={[styles.listModeBar, { top: listModeHeaderTop }]}
          pointerEvents='none'
        >
          <Text style={styles.listModeLabel}>ADICIONANDO A</Text>
          <Text style={styles.listModeName} numberOfLines={1}>
            {activeList.name}
          </Text>
        </View>
      ) : listModeError ? (
        <View
          style={[
            styles.listModeBar,
            styles.listModeErrorBar,
            { top: listModeHeaderTop },
          ]}
          pointerEvents='none'
        >
          <Text style={styles.listModeErrorText}>{listModeError}</Text>
        </View>
      ) : null}

      {/* Toast de carregamento ao buscar na Scryfall */}
      {isFetchingScryfall ? (
        <View style={[styles.fetchingToast, { top: statusToastTop }]}>
          <ActivityIndicator size='small' color='#38BDF8' />
          <Text style={styles.fetchingToastText}>
            Buscando {confirmedCardInfo?.setCode.toUpperCase()} #
            {confirmedCardInfo?.collectorNumber}...
          </Text>
        </View>
      ) : null}

      {addedToast ? (
        <View style={[styles.addedToast, { top: statusToastTop }]}>
          <View style={styles.addedToastInfo}>
            <Text style={styles.addedToastTitle}>{addedToast.message}</Text>
            <Text style={styles.addedToastSubtitle} numberOfLines={1}>
              {addedToast.listName}
            </Text>
          </View>
          <Pressable
            style={styles.addedToastAction}
            onPress={handleViewAddedList}
            accessibilityRole='button'
            accessibilityLabel='Ver lista'
          >
            <Text style={styles.addedToastActionText}>Ver lista</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Painel de Debug opcional (foto + recortes + OCR + parser) */}
      {showDebugPanel ? (
        <View
          style={[styles.debugPanel, { top: debugPanelTop }]}
          pointerEvents='box-none'
        >
          <View style={styles.debugHeaderRow}>
            <Text style={styles.debugBadge}>DEBUG OCR + PARSER</Text>
            <Text style={styles.debugMeta}>
              {debugSnapshot
                ? `${debugSnapshot.attempts.length} recorte(s) · ${debugSnapshot.totalMs}ms`
                : 'Aguardando captura...'}
            </Text>
          </View>

          <View style={styles.debugBodyRow}>
            {debugSnapshot?.photoUri ? (
              <DebugPhotoOverlay snapshot={debugSnapshot} />
            ) : debugSnapshot?.croppedUri ? (
              <Image
                source={{ uri: debugSnapshot.croppedUri }}
                style={styles.cropPreview}
                resizeMode='contain'
              />
            ) : (
              <View style={[styles.cropPreview, styles.cropPlaceholder]}>
                <Text style={styles.cropPlaceholderText}>Recorte</Text>
              </View>
            )}

            <View style={styles.ocrTextBox}>
              <Text style={styles.ocrLabel}>OCR cru:</Text>
              <Text style={styles.ocrRawText} numberOfLines={3}>
                {debugSnapshot?.errorMessage
                  ? `Erro: ${debugSnapshot.errorMessage}`
                  : debugSnapshot?.rawText
                    ? debugSnapshot.rawText.replace(/\s+/g, ' ')
                    : '(nenhum texto detectado)'}
              </Text>

              <Text style={[styles.ocrLabel, styles.parsedLabel]}>
                Parser:
              </Text>
              <Text
                style={[
                  styles.parsedValue,
                  activeCandidate && styles.parsedValueConfirmed,
                  !activeCandidate &&
                    debugSnapshot?.rejectReason &&
                    styles.parsedValueRejected,
                ]}
              >
                {activeCandidate
                  ? `set="${activeCandidate.setCode}" • number="${activeCandidate.collectorNumber}"${debugSnapshot?.parsedBy ? ` (${debugSnapshot.parsedBy})` : ''}`
                  : debugSnapshot?.rejectReason
                    ? SHOT_REJECT_LABELS[debugSnapshot.rejectReason]
                    : 'Aguardando captura...'}
              </Text>

              <Text style={[styles.ocrLabel, styles.parsedLabel]}>
                Recortes:
              </Text>
              {debugSnapshot?.attempts.length ? (
                debugSnapshot.attempts.map((attempt) => (
                  <Text key={attempt.variantId} style={styles.debugAttemptText}>
                    {`${attempt.variantId} · ${attempt.width}×${attempt.height} · ${attempt.durationMs}ms · ${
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

          <View style={styles.debugFooter}>
            <Text style={styles.debugFooterText}>
              {debugSnapshot
                ? `foto ${debugSnapshot.photoWidth}×${debugSnapshot.photoHeight} → decod ${debugSnapshot.decodedWidth}×${debugSnapshot.decodedHeight}`
                : '—'}
            </Text>
            <Text style={styles.debugFooterText}>
              {debugSnapshot?.cropRect
                ? `recorte ${debugSnapshot.cropRect.width}×${debugSnapshot.cropRect.height} @ ${debugSnapshot.cropRect.x},${debugSnapshot.cropRect.y}`
                : 'recorte: —'}
            </Text>
            <Text style={styles.debugFooterText}>
              {debugSnapshot
                ? `foco ${debugSnapshot.focusMs}ms · captura ${debugSnapshot.captureMs}ms · ocr ${debugSnapshot.ocrMs}ms${
                    debugSnapshot.blurScore !== null
                      ? ` · nitidez ${Math.round(debugSnapshot.blurScore)}`
                      : ''
                  }${debugSnapshot.recaptured ? ' · recapturou' : ''}`
                : '—'}
            </Text>
          </View>

          {__DEV__ ? (
            <View style={styles.corpusBox}>
              <Text style={styles.ocrLabel}>
                {`Corpus (${corpusCount}) — gabarito da foto:`}
              </Text>
              <View style={styles.corpusRow}>
                <TextInput
                  style={styles.corpusInput}
                  value={corpusTruth}
                  onChangeText={setCorpusTruth}
                  placeholder='BLB 64'
                  placeholderTextColor='#64748B'
                  autoCapitalize='characters'
                  autoCorrect={false}
                />
                <Pressable
                  style={[
                    styles.corpusButton,
                    (!debugSnapshot?.photoUri || corpusBusy) &&
                      styles.corpusButtonDisabled,
                  ]}
                  onPress={() => void handleSaveCorpus()}
                  disabled={!debugSnapshot?.photoUri || corpusBusy}
                >
                  <Text style={styles.corpusButtonText}>Salvar</Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.corpusButton,
                    styles.corpusButtonSecondary,
                    corpusBusy && styles.corpusButtonDisabled,
                  ]}
                  onPress={() => void handleReplayCorpus()}
                  disabled={corpusBusy}
                >
                  <Text style={styles.corpusButtonText}>
                    {corpusBusy ? '…' : 'Replay'}
                  </Text>
                </Pressable>
              </View>
              {replaySummary ? (
                <Text style={styles.corpusResult}>
                  {`${replaySummary.exact}/${replaySummary.total} exatos · ${replaySummary.wrong} errados · ${replaySummary.empty} sem leitura · ${replaySummary.error} erros`}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Banner de falha da última foto / do lookup */}
      {shotBannerMessage && !sheetExpanded ? (
        <View style={[styles.shotBanner, { bottom: fallbackBannerBottom }]}>
          <Pressable
            style={styles.shotBannerClose}
            onPress={dismissShotBanner}
            hitSlop={8}
            accessibilityRole='button'
            accessibilityLabel='Fechar aviso'
          >
            <Text style={styles.shotBannerCloseText}>×</Text>
          </Pressable>
          <View style={styles.shotBannerRow}>
            {debugSnapshot?.croppedUri ? (
              <Image
                source={{ uri: debugSnapshot.croppedUri }}
                style={styles.shotBannerThumb}
                resizeMode='cover'
              />
            ) : null}
            <View style={styles.shotBannerInfo}>
              <Text style={styles.shotBannerTitle}>{shotBannerMessage}</Text>
              <Text style={styles.shotBannerSubtitle}>
                Aproxime a câmera, evite reflexo e mantenha a carta reta.
              </Text>
            </View>
          </View>
          <View style={styles.shotBannerActions}>
            <Pressable
              style={styles.shotBannerPrimaryAction}
              onPress={() => void readCardOnce()}
              disabled={isShooting}
            >
              <Text style={styles.shotBannerPrimaryActionText}>
                Tentar de novo
              </Text>
            </Pressable>
            <Pressable
              style={styles.shotBannerSecondaryAction}
              onPress={() => openManualEntry('banner')}
            >
              <Text style={styles.shotBannerSecondaryActionText}>
                Digitar código
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Controles inferiores */}
      <View style={[styles.bottomBar, { bottom: bottomBarBottom }]}>
        <Pressable
          style={[styles.controlButton, torchOn && styles.controlButtonActive]}
          onPress={toggleTorch}
          disabled={!isCameraActive}
        >
          <Text
            style={[
              styles.controlButtonText,
              torchOn && styles.controlButtonTextActive,
            ]}
          >
            {torchOn ? 'Luz: ON' : 'Luz: OFF'}
          </Text>
        </Pressable>

        <Pressable
          style={[
            styles.shotButton,
            (!canShoot || isShooting) && styles.shotButtonDisabled,
          ]}
          onPress={() => void readCardOnce()}
          disabled={!canShoot || isShooting}
          accessibilityRole='button'
          accessibilityLabel='Tirar foto e ler o código da carta'
        >
          {isShooting ? (
            <ActivityIndicator size='small' color='#0F172A' />
          ) : (
            <Text style={styles.shotButtonText}>Ler carta</Text>
          )}
        </Pressable>

        <Pressable
          style={styles.controlButton}
          onPress={() => openManualEntry('button')}
        >
          <Text style={styles.controlButtonText}>Digitar</Text>
        </Pressable>
      </View>

      {/* Bottom Sheet com detalhes da carta e todos os preços disponíveis */}
      <CardResultSheet
        card={lastReadResult?.card ?? null}
        fromCache={lastReadResult?.fromCache ?? false}
        expanded={sheetExpanded}
        onExpand={handleExpandResultSheet}
        onCollapse={handleCollapseResultSheet}
        activeListName={activeList?.name ?? null}
        existingQuantities={existingQuantitiesForCard}
        onAddToList={handleAddToList}
        onSkipCard={handleSkipCard}
      />

      {/* Modal de Fallback Manual */}
      {manualModalVisible ? (
        <ManualFallbackModal
          visible
          reasonMessage={scryfallError}
          initialValue={manualPrefill}
          onClose={() => setManualModalVisible(false)}
          onSubmit={(parsed) => {
            setManualModalVisible(false);
            setConfirmedCardInfo(parsed);
            recordManualEntry();
            void lookupCardInScryfall(parsed, 'manual');
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  permissionContainer: {
    flex: 1,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  permissionTitle: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 10,
  },
  permissionDescription: {
    color: '#94A3B8',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  primaryButton: {
    backgroundColor: '#38BDF8',
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 12,
  },
  primaryButtonText: {
    color: '#0F172A',
    fontSize: 15,
    fontWeight: '800',
  },
  topBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  backButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
    borderWidth: 1,
    borderColor: '#334155',
  },
  backButtonText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  permissionBackButton: {
    position: 'absolute',
    left: 16,
  },
  listModeBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.45)',
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    zIndex: 9,
  },
  listModeErrorBar: {
    borderColor: 'rgba(248, 113, 113, 0.55)',
  },
  listModeLabel: {
    color: '#38BDF8',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  listModeName: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  listModeErrorText: {
    color: '#FCA5A5',
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  addedToast: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(74, 222, 128, 0.5)',
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    zIndex: 12,
  },
  addedToastInfo: {
    flex: 1,
  },
  addedToastTitle: {
    color: '#4ADE80',
    fontSize: 13,
    fontWeight: '800',
  },
  addedToastSubtitle: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  addedToastAction: {
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#38BDF8',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  addedToastActionText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '800',
  },
  debugToggleButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
    borderWidth: 1,
    borderColor: '#334155',
  },
  debugToggleButtonActive: {
    backgroundColor: '#FACC15',
    borderColor: '#FACC15',
  },
  debugToggleText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '700',
  },
  debugToggleTextActive: {
    color: '#0F172A',
  },
  fetchingToast: {
    position: 'absolute',
    left: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderWidth: 1,
    borderColor: '#38BDF8',
  },
  fetchingToastText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
  },
  debugPanel: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#334155',
  },
  debugHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  debugBadge: {
    color: '#FACC15',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  debugMeta: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },
  debugBodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cropPreview: {
    width: 72,
    height: 100,
    borderRadius: 6,
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: '#FACC15',
  },
  cropPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cropPlaceholderText: {
    color: '#64748B',
    fontSize: 10,
  },
  ocrTextBox: {
    flex: 1,
  },
  ocrLabel: {
    color: '#94A3B8',
    fontSize: 11,
  },
  parsedLabel: {
    marginTop: 4,
  },
  ocrRawText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontFamily: 'monospace',
  },
  parsedValue: {
    color: '#FACC15',
    fontSize: 12,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  parsedValueConfirmed: {
    color: '#4ADE80',
  },
  parsedValueRejected: {
    color: '#FB923C',
  },
  debugFooter: {
    marginTop: 8,
    gap: 1,
  },
  debugFooterText: {
    color: '#7C8AA0',
    fontSize: 10,
    lineHeight: 13,
    fontFamily: 'monospace',
  },
  debugPhotoBox: {
    width: DEBUG_PHOTO_BOX.width,
    height: DEBUG_PHOTO_BOX.height,
    borderRadius: 6,
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: '#FACC15',
    overflow: 'hidden',
  },
  debugCropRect: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: '#38BDF8',
  },
  debugCropRectBase: {
    borderColor: '#FACC15',
  },
  debugAttemptText: {
    color: '#CBD5E1',
    fontSize: 10,
    lineHeight: 13,
    fontFamily: 'monospace',
  },
  corpusBox: {
    marginTop: 8,
    gap: 6,
    borderTopWidth: 1,
    borderTopColor: '#334155',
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
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
    color: '#F8FAFC',
    fontSize: 13,
  },
  corpusButton: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#38BDF8',
  },
  corpusButtonSecondary: {
    backgroundColor: '#475569',
  },
  corpusButtonDisabled: {
    opacity: 0.45,
  },
  corpusButtonText: {
    color: '#0F172A',
    fontSize: 12,
    fontWeight: '800',
  },
  corpusResult: {
    color: '#4ADE80',
    fontSize: 11,
  },
  shotBanner: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.96)',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#FACC15',
    gap: 10,
  },
  shotBannerClose: {
    position: 'absolute',
    top: 4,
    right: 4,
    zIndex: 1,
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  shotBannerCloseText: {
    color: '#94A3B8',
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 22,
  },
  shotBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  shotBannerThumb: {
    width: 48,
    height: 66,
    borderRadius: 6,
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: '#FACC15',
  },
  shotBannerInfo: {
    flex: 1,
    paddingRight: 20,
  },
  shotBannerTitle: {
    color: '#FACC15',
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 3,
  },
  shotBannerSubtitle: {
    color: '#E2E8F0',
    fontSize: 12,
    lineHeight: 17,
  },
  shotBannerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  shotBannerPrimaryAction: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#38BDF8',
    alignItems: 'center',
  },
  shotBannerPrimaryActionText: {
    color: '#0F172A',
    fontSize: 13,
    fontWeight: '800',
  },
  shotBannerSecondaryAction: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#38BDF8',
    alignItems: 'center',
  },
  shotBannerSecondaryActionText: {
    color: '#38BDF8',
    fontSize: 13,
    fontWeight: '800',
  },
  bottomBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  controlButton: {
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: '#334155',
  },
  controlButtonActive: {
    backgroundColor: '#FACC15',
    borderColor: '#FACC15',
  },
  controlButtonText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  controlButtonTextActive: {
    color: '#0F172A',
  },
  shotButton: {
    flex: 1,
    minHeight: 46,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: '#38BDF8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shotButtonDisabled: {
    opacity: 0.55,
  },
  shotButtonText: {
    color: '#0F172A',
    fontSize: 15,
    fontWeight: '800',
  },
});
