import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAppT } from '../i18n/useAppT';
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
  type GestureResponderEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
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
import { PressableScale } from '../components/motion/PressableScale';
import { useHaptics } from '../hooks/useHaptics';
import { useScannerAnalytics } from '../hooks/useScannerAnalytics';
import { track } from '../services/analytics';
import { durations } from '../theme/motion';
import { normalizeCollectorNumber } from '../services/collectorParser';
import {
  pickRescueCandidate,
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
import { cardFrameRect } from '../services/shotGeometry';
import { describeError } from '../i18n/describeError';
import {
  fonts,
  radius,
  scannerColors as colors,
  scannerShadows as shadows,
} from '../theme/tokens';
import {
  addCardToList,
  getListById,
  getListItemsForCard,
  ListNotFoundError,
  touchListAccess,
} from '../services/listsRepository';
import {
  fetchCardByNameInSet,
  fetchCardBySetAndNumber,
  fetchFirstExistingCandidate,
  type CandidateLookupResult,
  type CardCandidateRef,
  type FetchCardResult,
  ScryfallError,
} from '../services/scryfall';
import { getCardNameMatcher } from '../services/cardNameCatalog';
import { CATALOG_MATCH_THRESHOLD } from '../services/cardTitle';
import type { Rect } from '../types/geometry';
import type { ParsedCollectorInfo } from '../types/card';
import type { CardFinish, CardList } from '../types/list';
import { getAvailableFinishes } from '../utils/cardSnapshot';
import { getUsdPriceCentsForFinish } from '../utils/money';

const FOCUS_RING_SIZE = 56;
const FOCUS_RING_MS = 800;

async function lookupCardByTitle(
  titleText: string,
  setCode: string,
): Promise<FetchCardResult | null> {
  const normalizedSet = setCode.trim().toLowerCase();

  if (!setCodeIndex.isKnown(normalizedSet)) {
    return null;
  }

  const match = getCardNameMatcher().find(titleText);

  if (!match || match.similarity < CATALOG_MATCH_THRESHOLD) {
    return null;
  }

  try {
    return await fetchCardByNameInSet(match.name, normalizedSet);
  } catch {
    return null;
  }
}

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

type ShotState = 'idle' | 'capturing' | 'reading';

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
  /** Melhor leitura do título da carta, ou null se o OCR do topo falhou. */
  titleText: string | null;
  photoWidth: number;
  photoHeight: number;
  decodedWidth: number;
  decodedHeight: number;
  cropRect: Rect | null;
  /** A foto foi tirada com o foco travado por um toque do usuário. */
  focusLocked: boolean;
  captureMs: number;
  decodeMs: number;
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
  const t = useAppT();
  const { hasPermission, canRequestPermission, requestPermission } =
    useCameraPermission();

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const cardFrame = cardFrameRect({
    width: windowWidth,
    height: windowHeight,
  });

  const photoOutput = usePhotoOutput({
    // 'balanced' evita a sequência 3A de pré-captura do CameraX
    // (CAPTURE_MODE_MAXIMIZE_QUALITY), que refocava na hora do disparo.
    // O decode já reduz para 2600 px, então 0,95 é indistinguível do 1.0.
    targetResolution: CommonResolutions.UHD_4_3,
    quality: 0.95,
    qualityPrioritization: 'balanced',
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
  const [debugSnapshot, setDebugSnapshot] = useState<ShotDebugSnapshot | null>(
    null,
  );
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
  const [replaySummary, setReplaySummary] = useState<ReplaySummary | null>(
    null,
  );
  const [corpusBusy, setCorpusBusy] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [activeList, setActiveList] = useState<CardList | null>(null);
  const [listModeError, setListModeError] = useState<string | null>(null);
  const [existingItems, setExistingItems] = useState<ExistingItemsState | null>(
    null,
  );
  const [addedToast, setAddedToast] = useState<AddedToastState | null>(null);
  const [focusRing, setFocusRing] = useState<{
    x: number;
    y: number;
    key: number;
  } | null>(null);

  const haptics = useHaptics();

  const lastCropUriRef = useRef<string | null>(null);
  const lastPhotoUriRef = useRef<string | null>(null);
  const shotInFlightRef = useRef(false);
  const focusRingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusLockedRef = useRef(false);

  useEffect(
    () => () => {
      if (focusRingTimerRef.current) {
        clearTimeout(focusRingTimerRef.current);
      }
    },
    [],
  );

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
            setListModeError(t('scanner.listNotFound'));
          }
        } catch (error) {
          console.warn('[lists] falha ao carregar lista ativa', error);

          if (active) {
            setActiveList(null);
            setListModeError(t('errors.loadListScan'));
          }
        }
      })();

      return () => {
        active = false;
      };
    }, [activeListId, t]),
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
      onMiss?: () => void,
      titleText: string | null = null,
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
          : [
              {
                setCode: parsed.setCode,
                collectorNumber: parsed.collectorNumber,
              },
            ];

      const title = titleText?.trim() || null;
      let candidateRank: number | null = null;
      let titleFallback = false;

      try {
        // No fluxo automático todas as hipóteses vão em uma única requisição:
        // uma letra errada no rodapé deixa de virar "carta não encontrada".
        const hit =
          source === 'auto'
            ? await fetchFirstExistingCandidate(candidates, {
                titleText: title,
              })
            : null;

        let resolved: FetchCardResult | null = null;
        let usedHit: CandidateLookupResult | null = null;

        if (hit && !hit.titleMismatch) {
          resolved = hit;
          usedHit = hit;
        }

        if (!resolved && source === 'auto' && title) {
          // O título desmente as hipóteses do rodapé (ou nada existiu):
          // busca pelo nome canônico dentro da edição lida antes de aceitar o
          // número errado (ex.: "HOB 14" x "Thorin, Mountain-king").
          const named = await lookupCardByTitle(
            title,
            hit?.card.set ?? parsed.setCode,
          );

          if (named) {
            resolved = named;
            titleFallback = true;
          }
        }

        if (!resolved && hit) {
          resolved = hit;
          usedHit = hit;
        }

        if (!resolved) {
          resolved = await fetchCardBySetAndNumber(
            parsed.setCode,
            parsed.collectorNumber,
          );
        }

        const card = resolved.card;
        candidateRank = usedHit ? usedHit.candidateIndex + 1 : null;

        setLastReadResult(resolved);
        setSheetExpanded(true);
        setManualPrefill(null);

        recordLookupSucceeded();
        track('scan lookup succeeded', {
          source,
          rescued: Boolean(onMiss),
          title_fallback: titleFallback,
          from_cache: resolved.fromCache,
          latency_ms: Date.now() - startedAt,
          set_code: card.set,
          collector_number: card.collector_number,
          has_usd_price: Boolean(
            card.prices.usd || card.prices.usd_foil || card.prices.usd_etched,
          ),
          finish_count: getAvailableFinishes(card).length,
          candidate_rank: candidateRank,
          candidates_tried: candidates.length,
          set_repaired: usedHit
            ? usedHit.candidate.setCode !== parsed.setCode
            : false,
        });
        track('card sheet expanded', {
          source,
          from_cache: resolved.fromCache,
        });
      } catch (err) {
        const httpStatus =
          err instanceof ScryfallError ? (err.status ?? null) : null;

        recordLookupFailed();
        track('scan lookup failed', {
          source,
          rescued: Boolean(onMiss),
          title_fallback: titleFallback,
          error_kind: getLookupErrorKind(err),
          http_status: httpStatus,
          latency_ms: Date.now() - startedAt,
          set_code: parsed.setCode,
          collector_number: parsed.collectorNumber,
          candidate_rank: candidateRank,
        });

        onMiss?.();

        if (err instanceof ScryfallError) {
          setScryfallError(describeError(err, t, 'errors.scryfallHttp'));
        } else {
          setScryfallError(t('errors.network'));
        }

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
    [recordLookupFailed, recordLookupSucceeded, t],
  );

  const handleAddToList = useCallback(
    async ({ finish, quantity }: { finish: CardFinish; quantity: number }) => {
      if (!activeList || !lastReadResult) {
        throw new Error('List or card unavailable for adding.');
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
          setListModeError(t('scanner.listNotFound'));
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
      haptics.success();
      setAddedToast({
        message: t('scanner.addedToast', { count: quantity }),
        listId: activeList.id,
        listName: activeList.name,
      });
    },
    [activeList, existingItems, haptics, lastReadResult, recordCardAdded, t],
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

  const canTapFocus =
    isScreenFocused &&
    isCameraStarted &&
    isCameraConfigured &&
    !sheetExpanded &&
    !manualModalVisible;

  /**
   * Toque na pré-visualização = trava de foco do usuário: o foco desloca para
   * o ponto tocado e fica travado ali (`adaptiveness: 'locked'`,
   * `autoResetAfter: null`) até o próximo toque. Só AF é medido — exposição e
   * balanço de branco continuam adaptando. O disparo nunca chama isto.
   */
  const focusAtPoint = useCallback(
    async (point: { x: number; y: number }) => {
      if (!isCameraStarted || !isCameraConfigured) {
        return;
      }

      const wasLocked = focusLockedRef.current;
      focusLockedRef.current = true;

      try {
        await cameraRef.current?.focusTo(point, {
          responsiveness: 'snappy',
          adaptiveness: 'locked',
          autoResetAfter: null,
          modes: ['AF'],
        });
      } catch {
        // Câmera não pronta ou metering AF não suportado: segue com o foco atual.
        focusLockedRef.current = wasLocked;
      }
    },
    [isCameraConfigured, isCameraStarted],
  );

  const showFocusRing = useCallback((point: { x: number; y: number }) => {
    if (focusRingTimerRef.current) {
      clearTimeout(focusRingTimerRef.current);
    }

    setFocusRing({ ...point, key: Date.now() });
    focusRingTimerRef.current = setTimeout(() => {
      setFocusRing(null);
      focusRingTimerRef.current = null;
    }, FOCUS_RING_MS);
  }, []);

  const handleFocusTap = useCallback(
    (event: GestureResponderEvent) => {
      const { locationX, locationY } = event.nativeEvent;

      if (!Number.isFinite(locationX) || !Number.isFinite(locationY)) {
        return;
      }

      const point = {
        x: Math.min(Math.max(locationX, 0), windowWidth),
        y: Math.min(Math.max(locationY, 0), windowHeight),
      };

      showFocusRing(point);
      void focusAtPoint(point);
    },
    [focusAtPoint, showFocusRing, windowHeight, windowWidth],
  );

  const readCardOnce = useCallback(async () => {
    if (shotInFlightRef.current || !canShoot) {
      return;
    }

    shotInFlightRef.current = true;
    setShotError(null);
    setScryfallError(null);
    const startedAt = Date.now();
    const keepPhoto = __DEV__ && showDebugPanel;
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
      // O disparo nunca mexe no foco: a foto sai com o foco atual (AF contínuo
      // padrão ou a trava definida pelo toque do usuário). Uma foto: todos os
      // recortes derivam dela.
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
      //
      // Mesmo com o tiro rejeitado, as hipóteses seguem valendo: cada sigla
      // já passou pelo consenso (ou vai crua como último recurso) e todas
      // cabem em uma única consulta. O consenso rejeitou a leitura, não as
      // hipóteses.
      const ranked: RankedCandidate[] = rankCandidates(
        [
          ...(parsed
            ? [
                {
                  setCode: parsed.setCode,
                  collectorNumber: parsed.collectorNumber,
                  rule: readResult.rule,
                },
              ]
            : []),
          ...readResult.candidates.map((candidate) => ({
            setCode: candidate.setCode,
            collectorNumber: normalizeCollectorNumber(candidate.number),
            rule: candidate.rule,
          })),
        ],
        (raw) => setCodeIndex.repair(raw),
      );

      const accepted = parsed && !failureReason ? parsed : null;
      const totalMs = Date.now() - startedAt;

      recordScanAttempt(accepted);

      track('scan shot', {
        result: accepted ? 'parsed' : 'rejected',
        reject_reason: accepted ? null : failureReason,
        focus_locked: focusLockedRef.current,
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
        titleText: readResult.titleText,
        photoWidth: readResult.photoWidth,
        photoHeight: readResult.photoHeight,
        decodedWidth: readResult.decodedWidth,
        decodedHeight: readResult.decodedHeight,
        cropRect: readResult.cropRect,
        focusLocked: focusLockedRef.current,
        captureMs,
        decodeMs: readResult.decodeMs,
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

        // Última rede: o consenso rejeitou a leitura, mas pode existir uma
        // hipótese real entre os candidatos (ex.: recortes que leram texto de
        // regra e um que leu o rodapé). Só resgata quando as hipóteses que são
        // edições reais apontam para uma única impressão — discordância de
        // verdade continua sendo "não consegui". Uma consulta só; sem card, o
        // erro do tiro aparece com a dica do motivo.
        const rescue = pickRescueCandidate(ranked);

        if (rescue) {
          const top = rescue;

          setShotError(null);

          void lookupCardInScryfall(
            {
              setCode: top.setCode,
              collectorNumber: top.collectorNumber,
              rawMatch: `${top.rawSetCode.toUpperCase()} • ${top.collectorNumber}`,
            },
            'auto',
            ranked,
            () => {
              setScryfallError(null);
              setShotError(
                t('scanner.readFailed', {
                  hint: t(`scanner.hint.${reason}`),
                }),
              );
            },
            readResult.titleText,
          );

          return;
        }

        setShotError(
          t('scanner.readFailed', { hint: t(`scanner.hint.${reason}`) }),
        );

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
      void lookupCardInScryfall(
        accepted,
        'auto',
        ranked,
        undefined,
        readResult.titleText,
      );
    } catch (err) {
      const totalMs = Date.now() - startedAt;

      recordScanAttempt(null);
      recordOcrError();
      track('scan shot', {
        result: 'error',
        reject_reason: null,
        focus_locked: focusLockedRef.current,
        capture_ms: captureMs,
        ocr_ms: 0,
        total_ms: totalMs,
        rungs: 0,
        parsed_by: null,
        blur_score: blurScore,
        recaptured,
      });

      setShotError(t('scanner.captureFailed'));
      setDebugSnapshot((prev) =>
        prev
          ? {
              ...prev,
              errorMessage:
                err instanceof Error
                  ? err.message
                  : t('scanner.captureErrorShort'),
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
    t,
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
          accessibilityLabel={t('a11y.backToHome')}
        >
          <Text style={styles.backButtonText}>{t('common.homeArrow')}</Text>
        </Pressable>
        <Text style={styles.permissionTitle}>
          {t('scanner.permissionTitle')}
        </Text>
        <Text style={styles.permissionDescription}>
          {t('scanner.permissionText')}
        </Text>
        <Pressable style={styles.primaryButton} onPress={requestPermission}>
          <Text style={styles.primaryButtonText}>
            {t('scanner.grantCamera')}
          </Text>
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
      setShotError(
        error instanceof Error ? error.message : t('scanner.replayFailed'),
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

      {canTapFocus ? (
        <View
          style={styles.focusTapLayer}
          onStartShouldSetResponder={() => true}
          onResponderRelease={handleFocusTap}
        />
      ) : null}

      {focusRing ? (
        <View
          pointerEvents='none'
          style={[
            styles.focusRing,
            {
              left: focusRing.x - FOCUS_RING_SIZE / 2,
              top: focusRing.y - FOCUS_RING_SIZE / 2,
            },
          ]}
        />
      ) : null}

      {/* Barra superior: voltar para a Home + toggle do painel de Debug OCR */}
      <View
        style={[styles.topBar, { top: insets.top + 12 }]}
        pointerEvents='box-none'
      >
        <Pressable
          style={styles.backButton}
          onPress={handleGoBack}
          accessibilityRole='button'
          accessibilityLabel={t('a11y.backToHome')}
        >
          <Text style={styles.backButtonText}>{t('common.homeArrow')}</Text>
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
            {showDebugPanel ? t('scanner.debugHide') : t('scanner.debugShow')}
          </Text>
        </Pressable>
      </View>

      {/* Modo lista: indica para qual lista as próximas cartas serão adicionadas */}
      {activeList ? (
        <Animated.View
          style={[styles.listModeBar, { top: listModeHeaderTop }]}
          pointerEvents='none'
          entering={FadeInDown.duration(durations.base)}
          exiting={FadeOutDown.duration(durations.fast)}
        >
          <Text style={styles.listModeLabel}>{t('scanner.addingTo')}</Text>
          <Text style={styles.listModeName} numberOfLines={1}>
            {activeList.name}
          </Text>
        </Animated.View>
      ) : listModeError ? (
        <Animated.View
          style={[
            styles.listModeBar,
            styles.listModeErrorBar,
            { top: listModeHeaderTop },
          ]}
          pointerEvents='none'
          entering={FadeInDown.duration(durations.base)}
          exiting={FadeOutDown.duration(durations.fast)}
        >
          <Text style={styles.listModeErrorText}>{listModeError}</Text>
        </Animated.View>
      ) : null}

      {/* Toast de carregamento ao buscar na Scryfall */}
      {isFetchingScryfall ? (
        <Animated.View
          style={[styles.fetchingToast, { top: statusToastTop }]}
          entering={FadeInDown.duration(durations.base)}
          exiting={FadeOutDown.duration(durations.fast)}
        >
          <ActivityIndicator size='small' color={colors.jadeLight} />
          <Text style={styles.fetchingToastText}>
            {t('scanner.fetching', {
              code: `${confirmedCardInfo?.setCode.toUpperCase() ?? ''} #${confirmedCardInfo?.collectorNumber ?? ''}`,
            })}
          </Text>
        </Animated.View>
      ) : null}

      {addedToast ? (
        <Animated.View
          style={[styles.addedToast, { top: statusToastTop }]}
          entering={FadeInDown.duration(durations.base)}
          exiting={FadeOutDown.duration(durations.fast)}
        >
          <View style={styles.addedToastInfo}>
            <Text style={styles.addedToastTitle}>{addedToast.message}</Text>
            <Text style={styles.addedToastSubtitle} numberOfLines={1}>
              {addedToast.listName}
            </Text>
          </View>
          <PressableScale
            style={styles.addedToastAction}
            onPress={handleViewAddedList}
            accessibilityRole='button'
            accessibilityLabel={t('scanner.viewList')}
          >
            <Text style={styles.addedToastActionText}>
              {t('scanner.viewList')}
            </Text>
          </PressableScale>
        </Animated.View>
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
                ? t('scanner.debugCrops', {
                    count: debugSnapshot.attempts.length,
                    ms: debugSnapshot.totalMs,
                  })
                : t('scanner.waiting')}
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
                <Text style={styles.cropPlaceholderText}>
                  {t('scanner.crop')}
                </Text>
              </View>
            )}

            <View style={styles.ocrTextBox}>
              <Text style={styles.ocrLabel}>{t('scanner.rawOcr')}</Text>
              <Text style={styles.ocrRawText} numberOfLines={3}>
                {debugSnapshot?.errorMessage
                  ? t('scanner.errorColon', {
                      message: debugSnapshot.errorMessage,
                    })
                  : debugSnapshot?.rawText
                    ? debugSnapshot.rawText.replace(/\s+/g, ' ')
                    : t('scanner.noTextDetected')}
              </Text>

              <Text style={[styles.ocrLabel, styles.parsedLabel]}>
                {t('scanner.titleLabel')}
              </Text>
              <Text style={styles.ocrRawText} numberOfLines={1}>
                {debugSnapshot?.titleText ?? '—'}
              </Text>

              <Text style={[styles.ocrLabel, styles.parsedLabel]}>
                {t('scanner.parser')}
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
                    ? t(`scanner.reject.${debugSnapshot.rejectReason}`)
                    : t('scanner.waiting')}
              </Text>

              <Text style={[styles.ocrLabel, styles.parsedLabel]}>
                {t('scanner.crops')}
              </Text>
              {debugSnapshot?.attempts.length ? (
                debugSnapshot.attempts.map((attempt) => (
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

          <View style={styles.debugFooter}>
            <Text style={styles.debugFooterText}>
              {debugSnapshot
                ? t('scanner.debugPhoto', {
                    width: debugSnapshot.photoWidth,
                    height: debugSnapshot.photoHeight,
                    decodedWidth: debugSnapshot.decodedWidth,
                    decodedHeight: debugSnapshot.decodedHeight,
                  })
                : '—'}
            </Text>
            <Text style={styles.debugFooterText}>
              {debugSnapshot?.cropRect
                ? t('scanner.debugCropRect', {
                    width: debugSnapshot.cropRect.width,
                    height: debugSnapshot.cropRect.height,
                    x: debugSnapshot.cropRect.x,
                    y: debugSnapshot.cropRect.y,
                  })
                : t('scanner.cropNone')}
            </Text>
            <Text style={styles.debugFooterText}>
              {debugSnapshot
                ? t('scanner.debugTimings', {
                    capture: debugSnapshot.captureMs,
                    decode: debugSnapshot.decodeMs,
                    ocr: debugSnapshot.ocrMs,
                  }) +
                  ' · ' +
                  t(
                    debugSnapshot.focusLocked
                      ? 'scanner.debugFocusLocked'
                      : 'scanner.debugFocusAuto',
                  ) +
                  (debugSnapshot.blurScore !== null
                    ? t('scanner.debugSharpness', {
                        score: Math.round(debugSnapshot.blurScore),
                      })
                    : '') +
                  (debugSnapshot.recaptured ? t('scanner.debugRecaptured') : '')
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
                    (!debugSnapshot?.photoUri || corpusBusy) &&
                      styles.corpusButtonDisabled,
                  ]}
                  onPress={() => void handleSaveCorpus()}
                  disabled={!debugSnapshot?.photoUri || corpusBusy}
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
      ) : null}

      {/* Banner de falha da última foto / do lookup */}
      {shotBannerMessage && !sheetExpanded ? (
        <View style={[styles.shotBanner, { bottom: fallbackBannerBottom }]}>
          <Pressable
            style={styles.shotBannerClose}
            onPress={dismissShotBanner}
            hitSlop={8}
            accessibilityRole='button'
            accessibilityLabel={t('a11y.dismissBanner')}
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
                {t('scanner.bannerHint')}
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
                {t('scanner.tryAgain')}
              </Text>
            </Pressable>
            <Pressable
              style={styles.shotBannerSecondaryAction}
              onPress={() => openManualEntry('banner')}
            >
              <Text style={styles.shotBannerSecondaryActionText}>
                {t('scanner.typeCode')}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Controles inferiores */}
      <View style={[styles.bottomBar, { bottom: bottomBarBottom }]}>
        <View style={styles.controlColumn}>
          <Pressable
            style={[
              styles.controlButton,
              torchOn && styles.controlButtonActive,
            ]}
            onPress={toggleTorch}
            disabled={!isCameraActive}
            accessibilityRole='button'
            accessibilityLabel={t('a11y.toggleTorch')}
          >
            <Text
              style={[
                styles.controlButtonText,
                torchOn && styles.controlButtonTextActive,
              ]}
            >
              {torchOn ? 'ON' : 'OFF'}
            </Text>
          </Pressable>
          <Text style={styles.controlLabel}>{t('scanner.light')}</Text>
        </View>

        <View style={styles.shutterColumn}>
          <PressableScale
            style={[
              styles.shotButton,
              (!canShoot || isShooting) && styles.shotButtonDisabled,
            ]}
            onPress={() => void readCardOnce()}
            disabled={!canShoot || isShooting}
            accessibilityRole='button'
            accessibilityLabel={t('a11y.shoot')}
          >
            {isShooting ? (
              <ActivityIndicator size='small' color={colors.white} />
            ) : (
              <View style={styles.shotButtonInner}>
                <View style={styles.shotButtonCore} />
              </View>
            )}
          </PressableScale>
          <Text style={styles.shotLabel}>{t('scanner.readCard')}</Text>
        </View>

        <View style={styles.controlColumn}>
          <Pressable
            style={styles.controlButton}
            onPress={() => openManualEntry('button')}
            accessibilityRole='button'
            accessibilityLabel={t('a11y.typeCodeA11y')}
          >
            <Text style={styles.controlButtonText}>123</Text>
          </Pressable>
          <Text style={styles.controlLabel}>{t('scanner.type')}</Text>
        </View>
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
    backgroundColor: colors.sumi,
  },
  focusTapLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  focusRing: {
    position: 'absolute',
    width: FOCUS_RING_SIZE,
    height: FOCUS_RING_SIZE,
    borderRadius: FOCUS_RING_SIZE / 2,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  permissionContainer: {
    flex: 1,
    backgroundColor: colors.sumi,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  permissionTitle: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
    color: colors.white,
    textAlign: 'center',
    marginBottom: 10,
  },
  permissionDescription: {
    fontFamily: fonts.ui,
    fontSize: 16,
    lineHeight: 20,
    color: colors.scannerMuted,
    textAlign: 'center',
    marginBottom: 24,
  },
  primaryButton: {
    backgroundColor: colors.jade,
    paddingHorizontal: 26,
    paddingVertical: 15,
    borderRadius: radius.md,
    ...shadows.button,
  },
  primaryButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    color: colors.white,
  },
  topBar: {
    position: 'absolute',
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  backButton: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.scannerPanel,
    borderWidth: 1,
    borderColor: colors.scannerHairline,
  },
  backButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    letterSpacing: 0.3,
    color: colors.white,
  },
  permissionBackButton: {
    position: 'absolute',
    left: 20,
  },
  listModeBar: {
    position: 'absolute',
    left: 20,
    right: 20,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(79, 185, 157, 0.38)',
    backgroundColor: colors.scannerPanel,
    paddingHorizontal: 14,
    paddingVertical: 10,
    zIndex: 9,
  },
  listModeErrorBar: {
    borderColor: 'rgba(184, 69, 34, 0.55)',
  },
  listModeLabel: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.jadeLight,
  },
  listModeName: {
    marginTop: 3,
    fontFamily: fonts.uiMedium,
    fontSize: 16,
    color: colors.white,
  },
  listModeErrorText: {
    fontFamily: fonts.ui,
    fontSize: 14,
    lineHeight: 17,
    color: '#F0A18A',
  },
  addedToast: {
    position: 'absolute',
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(79, 185, 157, 0.4)',
    backgroundColor: 'rgba(14, 21, 18, 0.94)',
    paddingHorizontal: 14,
    paddingVertical: 12,
    zIndex: 12,
  },
  addedToastInfo: {
    flex: 1,
  },
  addedToastTitle: {
    fontFamily: fonts.uiBold,
    fontSize: 14,
    color: colors.jadeLight,
  },
  addedToastSubtitle: {
    marginTop: 2,
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.scannerMuted,
  },
  addedToastAction: {
    borderRadius: radius.pill,
    backgroundColor: 'rgba(79, 185, 157, 0.16)',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  addedToastActionText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    color: colors.jadeLight,
  },
  debugToggleButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.scannerPanel,
    borderWidth: 1,
    borderColor: colors.scannerHairline,
  },
  debugToggleButtonActive: {
    backgroundColor: colors.brassBright,
    borderColor: colors.brassBright,
  },
  debugToggleText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.5,
    color: colors.scannerMuted,
  },
  debugToggleTextActive: {
    color: colors.ink,
  },
  fetchingToast: {
    position: 'absolute',
    left: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.scannerPanel,
    borderWidth: 1,
    borderColor: 'rgba(79, 185, 157, 0.35)',
  },
  fetchingToastText: {
    fontFamily: fonts.uiMedium,
    fontSize: 14,
    color: colors.white,
  },
  debugPanel: {
    position: 'absolute',
    left: 20,
    right: 20,
    backgroundColor: 'rgba(14, 21, 18, 0.94)',
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.scannerHairline,
  },
  debugHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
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
  },
  ocrLabel: {
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.scannerMuted,
  },
  parsedLabel: {
    marginTop: 4,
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
    marginTop: 8,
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
    marginTop: 8,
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
  shotBanner: {
    position: 'absolute',
    left: 20,
    right: 20,
    backgroundColor: 'rgba(14, 21, 18, 0.96)',
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.ember,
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
    color: colors.scannerMuted,
    fontSize: 20,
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
    borderRadius: 8,
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: colors.ember,
  },
  shotBannerInfo: {
    flex: 1,
    paddingRight: 20,
  },
  shotBannerTitle: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    color: '#F0A18A',
    marginBottom: 3,
  },
  shotBannerSubtitle: {
    fontFamily: fonts.ui,
    fontSize: 14,
    lineHeight: 16,
    color: colors.white,
  },
  shotBannerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  shotBannerPrimaryAction: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.jade,
    alignItems: 'center',
    ...shadows.button,
  },
  shotBannerPrimaryActionText: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    color: colors.white,
  },
  shotBannerSecondaryAction: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: colors.scannerHairline,
    alignItems: 'center',
  },
  shotBannerSecondaryActionText: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    color: colors.white,
  },
  bottomBar: {
    position: 'absolute',
    left: 24,
    right: 24,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  controlColumn: {
    width: 56,
    alignItems: 'center',
  },
  controlButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.scannerPanel,
    borderWidth: 1,
    borderColor: colors.scannerHairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlButtonActive: {
    backgroundColor: colors.white,
    borderColor: colors.white,
  },
  controlButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    color: colors.white,
  },
  controlButtonTextActive: {
    color: colors.ink,
  },
  controlLabel: {
    marginTop: 8,
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 1.1,
    color: colors.scannerMuted,
  },
  shutterColumn: {
    alignItems: 'center',
  },
  shotButton: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shotButtonInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
    elevation: 8,
  },
  shotButtonCore: {
    width: 16,
    height: 16,
    borderRadius: 4,
    backgroundColor: colors.ink,
  },
  shotButtonDisabled: {
    opacity: 0.55,
  },
  shotLabel: {
    marginTop: 10,
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 1.3,
    color: colors.white,
  },
});
