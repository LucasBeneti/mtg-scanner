import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAppT } from '../i18n/useAppT';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeInDown,
  FadeOutDown,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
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
import {
  ScannerDebugPanel,
  type ShotDebugSnapshot,
  type ShotFailureReason,
} from '../components/scanner/ScannerDebugPanel';
import { PressableScale } from '../components/motion/PressableScale';
import { useHaptics } from '../hooks/useHaptics';
import { useScannerAnalytics } from '../hooks/useScannerAnalytics';
import { track } from '../services/analytics';
import { durations } from '../theme/motion';
import { normalizeCollectorNumber } from '../services/collectorParser';
import {
  rankCandidates,
  type RankedCandidate,
} from '../services/candidateRanking';
import { measureBlurFromFile } from '../services/imageOps';
import { BLUR_RETAKE_BELOW } from '../services/ocrPreprocess';
import {
  deleteFileQuietly,
  readCollectorFromPhoto,
  type ShotReadResult,
} from '../services/ocrPipeline';
import { resolveScan } from '../services/scanResolver';
import type {
  CardRef,
  Resolution,
  ScanRequest,
} from '../services/scanResolution';
import { setCodeIndex } from '../services/setCodes';
import { cardFrameRect } from '../services/shotGeometry';
import { describeLookupFailure } from '../i18n/describeError';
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
import type { ParsedCollectorInfo, ScryfallCard } from '../types/card';
import type { CardFinish, CardList } from '../types/list';
import { getAvailableFinishes } from '../utils/cardSnapshot';
import { getUsdPriceCentsForFinish } from '../utils/money';

const FOCUS_RING_SIZE = 56;
const FOCUS_RING_MS = 800;
const FOCUS_RING_FADE_IN_MS = 120;
const FOCUS_RING_FADE_OUT_MS = 220;
const FOCUS_RING_HOLD_MS =
  FOCUS_RING_MS - FOCUS_RING_FADE_IN_MS - FOCUS_RING_FADE_OUT_MS;

function formatReading(reading: CardRef | null): string | null {
  return reading
    ? `${reading.setCode.toUpperCase()} ${reading.collectorNumber}`
    : null;
}

interface ResolvedCardResult {
  card: ScryfallCard;
  fromCache: boolean;
}

type ShotState = 'idle' | 'capturing' | 'reading';

interface CapturedPhoto {
  uri: string;
  width: number;
  height: number;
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

type ListModeErrorKey = 'scanner.listNotFound' | 'errors.loadListScan';

interface ScannerScreenProps {
  activeListId?: number | null;
}

export function ScannerScreen({ activeListId = null }: ScannerScreenProps) {
  const insets = useSafeAreaInsets();
  const t = useAppT();
  const { hasPermission, canRequestPermission, requestPermission } =
    useCameraPermission();

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const cardFrame = useMemo(
    () => cardFrameRect({ width: windowWidth, height: windowHeight }),
    [windowWidth, windowHeight],
  );

  const photoOutput = usePhotoOutput({
    targetResolution: CommonResolutions.UHD_4_3,
    quality: 0.95,
    qualityPrioritization: 'balanced',
  });
  const cameraOutputs = useMemo(() => [photoOutput], [photoOutput]);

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
  const [lastReadResult, setLastReadResult] =
    useState<ResolvedCardResult | null>(null);
  const [scryfallError, setScryfallError] = useState<string | null>(null);
  const [manualModalVisible, setManualModalVisible] = useState(false);
  const [manualPrefill, setManualPrefill] = useState<string | null>(null);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [activeList, setActiveList] = useState<CardList | null>(null);
  const [listModeError, setListModeError] = useState<ListModeErrorKey | null>(
    null,
  );
  const [existingItems, setExistingItems] = useState<ExistingItemsState | null>(
    null,
  );
  const [addedToast, setAddedToast] = useState<AddedToastState | null>(null);

  const haptics = useHaptics();

  const lastCropUriRef = useRef<string | null>(null);
  const lastPhotoUriRef = useRef<string | null>(null);
  const shotInFlightRef = useRef(false);
  const focusLockedRef = useRef(false);

  const focusRingX = useSharedValue(0);
  const focusRingY = useSharedValue(0);
  const focusRingOpacity = useSharedValue(0);
  const focusRingScale = useSharedValue(1);

  const focusRingAnimatedStyle = useAnimatedStyle(() => ({
    opacity: focusRingOpacity.get(),
    transform: [
      { translateX: focusRingX.get() - FOCUS_RING_SIZE / 2 },
      { translateY: focusRingY.get() - FOCUS_RING_SIZE / 2 },
      { scale: focusRingScale.get() },
    ],
  }));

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
            setListModeError('scanner.listNotFound');
          }
        } catch (error) {
          console.warn('[lists] falha ao carregar lista ativa', error);

          if (active) {
            setActiveList(null);
            setListModeError('errors.loadListScan');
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

  const applyResolution = useCallback(
    (
      outcome: Resolution,
      meta: {
        source: 'auto' | 'manual';
        rescued: boolean;
        rejectReason?: ShotFailureReason;
      },
      startedAt: number,
    ) => {
      if (outcome.status === 'found') {
        const card = outcome.card;

        setLastReadResult({ card, fromCache: outcome.fromCache });
        setSheetExpanded(true);
        setManualPrefill(null);

        recordLookupSucceeded();
        track('scan lookup succeeded', {
          source: meta.source,
          rescued: meta.rescued,
          title_fallback: outcome.titleFallback,
          from_cache: outcome.fromCache,
          latency_ms: Date.now() - startedAt,
          set_code: card.set,
          collector_number: card.collector_number,
          has_usd_price: Boolean(
            card.prices.usd || card.prices.usd_foil || card.prices.usd_etched,
          ),
          finish_count: getAvailableFinishes(card).length,
          candidate_rank: outcome.candidateRank,
          candidates_tried: outcome.candidatesTried,
          set_repaired: outcome.setRepaired,
        });
        track('card sheet expanded', {
          source: meta.source,
          from_cache: outcome.fromCache,
        });
        return;
      }

      if (outcome.attempted) {
        recordLookupFailed();
        track('scan lookup failed', {
          source: meta.source,
          rescued: meta.rescued,
          title_fallback: outcome.titleFallback,
          error_kind: outcome.problem,
          http_status: outcome.httpStatus,
          latency_ms: Date.now() - startedAt,
          set_code: outcome.reading?.setCode ?? '',
          collector_number: outcome.reading?.collectorNumber ?? '',
          candidate_rank: outcome.candidateRank,
        });
      }

      setManualPrefill(formatReading(outcome.reading));

      if (meta.rescued) {
        if (outcome.problem === 'not_found') {
          setScryfallError(null);
          setShotError(
            t('scanner.readFailed', {
              hint: t(`scanner.hint.${meta.rejectReason ?? 'no_anchor'}`),
            }),
          );
        } else {
          setScryfallError(describeLookupFailure(outcome, t));
        }
        return;
      }

      setScryfallError(describeLookupFailure(outcome, t));
    },
    [recordLookupFailed, recordLookupSucceeded, t],
  );

  const lookupCard = useCallback(
    async (
      request: ScanRequest,
      meta: {
        source: 'auto' | 'manual';
        rescued: boolean;
        rejectReason?: ShotFailureReason;
      },
    ) => {
      const startedAt = Date.now();

      setAddedToast(null);
      setIsFetchingScryfall(true);
      setScryfallError(null);

      try {
        const outcome = await resolveScan(request);

        applyResolution(outcome, meta, startedAt);
      } finally {
        setIsFetchingScryfall(false);
      }
    },
    [applyResolution],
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
          setListModeError('scanner.listNotFound');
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

  const showFocusRing = useCallback(
    (point: { x: number; y: number }) => {
      focusRingX.set(point.x);
      focusRingY.set(point.y);
      focusRingOpacity.set(0);
      focusRingOpacity.set(
        withSequence(
          withTiming(1, { duration: FOCUS_RING_FADE_IN_MS }),
          withDelay(
            FOCUS_RING_HOLD_MS,
            withTiming(0, { duration: FOCUS_RING_FADE_OUT_MS }),
          ),
        ),
      );
      focusRingScale.set(1.25);
      focusRingScale.set(withTiming(1, { duration: FOCUS_RING_FADE_IN_MS }));
    },
    [focusRingOpacity, focusRingScale, focusRingX, focusRingY],
  );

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

      if (parsed && !failureReason && !setCodeIndex.repair(parsed.setCode)) {
        failureReason = 'unknown_set';
      }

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

        setShotError(null);
        setManualPrefill(null);

        void lookupCard(
          {
            kind: 'scan',
            confirmed: false,
            reading: parsed
              ? {
                  setCode: parsed.setCode,
                  collectorNumber: parsed.collectorNumber,
                }
              : null,
            hypotheses: ranked,
            titleText: readResult.titleText,
          },
          { source: 'auto', rescued: true, rejectReason: reason },
        );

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
      void lookupCard(
        {
          kind: 'scan',
          confirmed: true,
          reading: {
            setCode: accepted.setCode,
            collectorNumber: accepted.collectorNumber,
          },
          hypotheses: ranked,
          titleText: readResult.titleText,
        },
        { source: 'auto', rescued: false },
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
      if (!keepPhoto && currentPhoto) {
        deleteFileQuietly(currentPhoto.uri);
      }

      shotInFlightRef.current = false;
      setShotState('idle');
    }
  }, [
    canShoot,
    lookupCard,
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

  const handleCameraConfigured = useCallback(() => {
    setIsCameraConfigured(true);
    void photoOutput
      .prepareSettings([{ flashMode: 'off', enableDistortionCorrection: false }])
      .catch(() => undefined);
  }, [photoOutput]);

  const handleCameraStarted = useCallback(() => {
    setIsCameraStarted(true);
  }, []);

  const handleCameraStopped = useCallback(() => {
    setIsCameraStarted(false);
  }, []);

  const handleCameraError = useCallback((error: unknown) => {
    console.warn('[camera]', error);
  }, []);

  const handleCollapseResultSheet = useCallback(() => {
    setSheetExpanded(false);
  }, []);

  const lastResultFromCache = lastReadResult?.fromCache ?? false;

  const handleExpandResultSheet = useCallback(() => {
    track('card sheet expanded', {
      source: 'peek',
      from_cache: lastResultFromCache,
    });
    setSheetExpanded(true);
  }, [lastResultFromCache]);

  const handleSkipCard = useCallback(() => {
    if (activeList && lastReadResult) {
      track('card skipped', {
        list_id: activeList.id,
        set_code: lastReadResult.card.set,
      });
      recordCardSkipped();
    }

    handleCollapseResultSheet();
  }, [
    activeList,
    handleCollapseResultSheet,
    lastReadResult,
    recordCardSkipped,
  ]);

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
        <View style={styles.permissionCopy}>
          <Text style={styles.permissionTitle}>
            {t('scanner.permissionTitle')}
          </Text>
          <Text style={styles.permissionDescription}>
            {t('scanner.permissionText')}
          </Text>
        </View>
        <Pressable
          style={styles.primaryButton}
          onPress={requestPermission}
          accessibilityRole='button'
        >
          <Text style={styles.primaryButtonText}>
            {t('scanner.grantCamera')}
          </Text>
        </Pressable>
      </View>
    );
  }

  const shotBannerMessage = scryfallError ?? shotError;
  const isShooting = shotState !== 'idle';

  const toggleTorch = () => {
    recordTorchUsed();
    setHasToggledTorch(true);
    setTorchOn((v) => !v);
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
          isCameraStarted && hasToggledTorch
            ? torchOn
              ? 'on'
              : 'off'
            : undefined
        }
        outputs={cameraOutputs}
        onConfigured={handleCameraConfigured}
        onStarted={handleCameraStarted}
        onPreviewStarted={handleCameraStarted}
        onStopped={handleCameraStopped}
        onError={handleCameraError}
      />

      <CameraOverlay frame={cardFrame} />

      {canTapFocus ? (
        <Pressable style={styles.focusTapLayer} onPress={handleFocusTap} />
      ) : null}

      <Animated.View
        pointerEvents='none'
        style={[styles.focusRing, focusRingAnimatedStyle]}
      />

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
          accessibilityRole='button'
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
          <Text style={styles.listModeErrorText}>{t(listModeError)}</Text>
        </Animated.View>
      ) : null}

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

      {showDebugPanel ? (
        <ScannerDebugPanel
          top={debugPanelTop}
          snapshot={debugSnapshot}
          onError={setShotError}
        />
      ) : null}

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
              accessibilityRole='button'
            >
              <Text style={styles.shotBannerPrimaryActionText}>
                {t('scanner.tryAgain')}
              </Text>
            </Pressable>
            <Pressable
              style={styles.shotBannerSecondaryAction}
              onPress={() => openManualEntry('banner')}
              accessibilityRole='button'
            >
              <Text style={styles.shotBannerSecondaryActionText}>
                {t('scanner.typeCode')}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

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

      <CardResultSheet
        card={lastReadResult?.card ?? null}
        fromCache={lastResultFromCache}
        expanded={sheetExpanded}
        onExpand={handleExpandResultSheet}
        onCollapse={handleCollapseResultSheet}
        activeListName={activeList?.name ?? null}
        existingQuantities={existingQuantitiesForCard}
        onAddToList={handleAddToList}
        onSkipCard={handleSkipCard}
      />

      {manualModalVisible ? (
        <ManualFallbackModal
          reasonMessage={scryfallError}
          initialValue={manualPrefill}
          onClose={() => setManualModalVisible(false)}
          onSubmit={(parsed) => {
            setManualModalVisible(false);
            setConfirmedCardInfo(parsed);
            recordManualEntry();
            void lookupCard(
              {
                kind: 'manual',
                reading: {
                  setCode: parsed.setCode,
                  collectorNumber: parsed.collectorNumber,
                },
              },
              { source: 'manual', rescued: false },
            );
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
    top: 0,
    left: 0,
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
    gap: 24,
  },
  permissionCopy: {
    alignItems: 'center',
    gap: 10,
  },
  permissionTitle: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
    color: colors.white,
    textAlign: 'center',
  },
  permissionDescription: {
    fontFamily: fonts.ui,
    fontSize: 16,
    lineHeight: 20,
    color: colors.scannerMuted,
    textAlign: 'center',
  },
  primaryButton: {
    backgroundColor: colors.jade,
    paddingHorizontal: 26,
    paddingVertical: 15,
    borderRadius: radius.md,
    borderCurve: 'continuous',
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
    borderCurve: 'continuous',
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
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(79, 185, 157, 0.38)',
    backgroundColor: colors.scannerPanel,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 3,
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
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(79, 185, 157, 0.4)',
    backgroundColor: 'rgba(14, 21, 18, 0.94)',
    paddingHorizontal: 14,
    paddingVertical: 12,
    zIndex: 12,
  },
  addedToastInfo: {
    flex: 1,
    gap: 2,
  },
  addedToastTitle: {
    fontFamily: fonts.uiBold,
    fontSize: 14,
    color: colors.jadeLight,
  },
  addedToastSubtitle: {
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.scannerMuted,
  },
  addedToastAction: {
    borderRadius: radius.pill,
    borderCurve: 'continuous',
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
    borderCurve: 'continuous',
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
    borderCurve: 'continuous',
    backgroundColor: colors.scannerPanel,
    borderWidth: 1,
    borderColor: 'rgba(79, 185, 157, 0.35)',
  },
  fetchingToastText: {
    fontFamily: fonts.uiMedium,
    fontSize: 14,
    color: colors.white,
  },
  shotBanner: {
    position: 'absolute',
    left: 20,
    right: 20,
    backgroundColor: 'rgba(14, 21, 18, 0.96)',
    borderRadius: radius.lg,
    borderCurve: 'continuous',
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
    borderCurve: 'continuous',
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: colors.ember,
  },
  shotBannerInfo: {
    flex: 1,
    paddingRight: 20,
    gap: 3,
  },
  shotBannerTitle: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    color: '#F0A18A',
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
    borderCurve: 'continuous',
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
    borderCurve: 'continuous',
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
    gap: 8,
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
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 1.1,
    color: colors.scannerMuted,
  },
  shutterColumn: {
    alignItems: 'center',
    gap: 10,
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
    borderCurve: 'continuous',
    backgroundColor: colors.ink,
  },
  shotButtonDisabled: {
    opacity: 0.55,
  },
  shotLabel: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 1.3,
    color: colors.white,
  },
});
