import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAppT } from '../i18n/useAppT';
import {
  Animated,
  Dimensions,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMoney } from '../hooks/useMoney';
import { track } from '../services/analytics';
import { makeStyles } from '../theme/makeStyles';
import { fonts, radius } from '../theme/tokens';
import { getCardImageSource } from '../services/scryfall';
import type { ScryfallCard } from '../types/card';
import type { CardFinish } from '../types/list';
import { getAvailableFinishes } from '../utils/cardSnapshot';
import { parseUsdToCents } from '../utils/money';
import { AddToListSection } from './list/AddToListSection';

interface CardResultSheetProps {
  card: ScryfallCard | null;
  fromCache: boolean;
  expanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  activeListName?: string | null;
  existingQuantities?: Partial<Record<CardFinish, number>>;
  onAddToList?: (input: {
    finish: CardFinish;
    quantity: number;
  }) => Promise<void>;
  onSkipCard?: () => void;
}

type FinishOption = CardFinish;

interface FinishPriceItem {
  key: FinishOption;
  label: string;
  usd: string | null;
  eur: string | null;
  available: boolean;
}

export const CARD_PEEK_HANDLE_HEIGHT = 16;
export const CARD_PEEK_ROW_HEIGHT = 64;

export function getCardPeekHeight(bottomInset: number): number {
  return (
    CARD_PEEK_HANDLE_HEIGHT + CARD_PEEK_ROW_HEIGHT + Math.max(bottomInset, 12)
  );
}

function getDefaultFinish(
  card: ScryfallCard,
  available: FinishOption[],
): FinishOption {
  const isAvailable = (finish: FinishOption) =>
    available.length === 0 || available.includes(finish);

  const candidates: {
    finish: FinishOption;
    price: string | null;
  }[] = [
    { finish: 'normal', price: card.prices.usd },
    { finish: 'foil', price: card.prices.usd_foil },
    { finish: 'etched', price: card.prices.usd_etched },
  ];

  const firstWithPrice = candidates.find(
    (candidate) => isAvailable(candidate.finish) && candidate.price,
  );
  const firstAvailable = candidates.find((candidate) =>
    isAvailable(candidate.finish),
  );

  return firstWithPrice?.finish ?? firstAvailable?.finish ?? 'normal';
}

export const CardResultSheet = React.memo(function CardResultSheet({
  card,
  fromCache,
  expanded,
  onExpand,
  onCollapse,
  activeListName,
  existingQuantities,
  onAddToList,
  onSkipCard,
}: CardResultSheetProps) {
  const insets = useSafeAreaInsets();
  const { format } = useMoney();
  const t = useAppT();
  const styles = useStyles();

  const [finishSelection, setFinishSelection] = useState<{
    cardId: string | null;
    finish: FinishOption;
  }>({ cardId: null, finish: 'normal' });
  const [imageFailure, setImageFailure] = useState<{
    cardId: string | null;
    failed: boolean;
  }>({ cardId: null, failed: false });
  const [sheetHeight, setSheetHeight] = useState(0);

  const [translateY] = useState(
    () => new Animated.Value(Dimensions.get('window').height),
  );
  const sheetHeightRef = useRef(0);
  const startYRef = useRef(0);
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const expandedRef = useRef(expanded);
  const callbacksRef = useRef({ onExpand, onCollapse });

  useEffect(() => {
    expandedRef.current = expanded;
  }, [expanded]);

  useEffect(() => {
    callbacksRef.current = { onExpand, onCollapse };
  }, [onExpand, onCollapse]);

  const peekHeight = getCardPeekHeight(insets.bottom);

  const imageSource = useMemo(
    () => (card ? getCardImageSource(card) : null),
    [card],
  );

  const finishData = useMemo(() => {
    if (!card) {
      return null;
    }

    const availableFinishes = getAvailableFinishes(card);
    const isFinishAvailable = (finish: FinishOption) =>
      availableFinishes.length === 0 || availableFinishes.includes(finish);
    const finishes: FinishPriceItem[] = [
      {
        key: 'normal',
        label: t('finish.normal'),
        usd: card.prices.usd,
        eur: card.prices.eur,
        available: isFinishAvailable('normal'),
      },
      {
        key: 'foil',
        label: t('finish.foil'),
        usd: card.prices.usd_foil,
        eur: card.prices.eur_foil,
        available: isFinishAvailable('foil'),
      },
      {
        key: 'etched',
        label: t('finish.etched'),
        usd: card.prices.usd_etched,
        eur: card.prices.eur_etched ?? null,
        available: isFinishAvailable('etched'),
      },
    ];

    return {
      finishes,
      defaultFinish: getDefaultFinish(card, availableFinishes),
    };
  }, [card, t]);

  const animateTo = useCallback(
    (toValue: number) => {
      translateY.stopAnimation();
      Animated.spring(translateY, {
        toValue,
        useNativeDriver: false,
        bounciness: 0,
        speed: 18,
      }).start();
    },
    [translateY],
  );

  const sheetPanResponderRef = useRef<ReturnType<
    typeof PanResponder.create
  > | null>(null);

  if (sheetPanResponderRef.current == null) {
    sheetPanResponderRef.current = PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) =>
        gesture.dy > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderGrant: () => {
        startYRef.current = expandedRef.current ? 0 : sheetHeightRef.current;
        translateY.stopAnimation((value) => {
          startYRef.current = value;
        });
      },
      onPanResponderMove: (_, gesture) => {
        const max = sheetHeightRef.current;
        const next = Math.min(Math.max(startYRef.current + gesture.dy, 0), max);
        translateY.setValue(next);
      },
      onPanResponderRelease: (_, gesture) => {
        const shouldCollapse = gesture.dy > 90 || gesture.vy > 0.6;
        if (shouldCollapse) {
          animateTo(sheetHeightRef.current);
          callbacksRef.current.onCollapse();
        } else {
          animateTo(0);
          callbacksRef.current.onExpand();
        }
      },
      onPanResponderTerminate: () => {
        animateTo(expandedRef.current ? 0 : sheetHeightRef.current);
      },
    });
  }

  const sheetPanResponder = sheetPanResponderRef.current;

  const peekPanResponderRef = useRef<ReturnType<
    typeof PanResponder.create
  > | null>(null);

  if (peekPanResponderRef.current == null) {
    peekPanResponderRef.current = PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) =>
        gesture.dy < -6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderGrant: () => {
        startYRef.current = expandedRef.current ? 0 : sheetHeightRef.current;
        translateY.stopAnimation((value) => {
          startYRef.current = value;
        });
      },
      onPanResponderMove: (_, gesture) => {
        const max = sheetHeightRef.current;
        const next = Math.min(Math.max(startYRef.current + gesture.dy, 0), max);
        translateY.setValue(next);
      },
      onPanResponderRelease: (_, gesture) => {
        const shouldExpand = gesture.dy < -60 || gesture.vy < -0.6;
        if (shouldExpand) {
          animateTo(0);
          callbacksRef.current.onExpand();
        } else {
          animateTo(sheetHeightRef.current);
          callbacksRef.current.onCollapse();
        }
      },
      onPanResponderTerminate: () => {
        animateTo(expandedRef.current ? 0 : sheetHeightRef.current);
      },
    });
  }

  const peekPanResponder = peekPanResponderRef.current;

  useEffect(() => {
    scrollViewRef.current?.scrollTo({ y: 0, animated: false });
  }, [card?.id]);

  useEffect(() => {
    if (sheetHeight <= 0) return;
    animateTo(expanded ? 0 : sheetHeight);
  }, [expanded, sheetHeight, animateTo]);

  if (!card || !finishData) {
    return null;
  }

  const { finishes, defaultFinish } = finishData;
  const selectedFinish =
    finishSelection.cardId === card.id ? finishSelection.finish : defaultFinish;
  const imageFailed = imageFailure.failed && imageFailure.cardId === card.id;

  const activeFinish =
    finishes.find(
      (finish) => finish.key === selectedFinish && finish.available,
    ) ??
    finishes.find((finish) => finish.available) ??
    finishes[0];
  const oracleText =
    card.oracle_text ??
    card.card_faces
      ?.map((face) => `${face.name}:\n${face.oracle_text ?? ''}`)
      .join('\n\n');

  const backdropOpacity = translateY.interpolate({
    inputRange: [0, Math.max(sheetHeight, 1)],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const peekOpacity = translateY.interpolate({
    inputRange: [
      Math.max(sheetHeight - peekHeight, 0),
      Math.max(sheetHeight, 1),
    ],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  return (
    <View style={styles.overlay} pointerEvents='box-none'>
      <Animated.View
        pointerEvents={expanded ? 'auto' : 'none'}
        style={[styles.backdrop, { opacity: backdropOpacity }]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onCollapse}
          accessible={false}
        />
      </Animated.View>

      <Animated.View
        pointerEvents={expanded ? 'none' : 'auto'}
        style={[
          styles.peek,
          {
            opacity: peekOpacity,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
        {...peekPanResponder.panHandlers}
      >
        <View style={styles.peekHandleZone}>
          <View style={styles.peekHandle} />
        </View>

        <Pressable
          style={styles.peekRow}
          onPress={onExpand}
          accessibilityRole='button'
          accessibilityLabel={t('a11y.openCardDetails')}
        >
          {imageSource && !imageFailed ? (
            <Image
              source={imageSource}
              style={styles.peekImage}
              resizeMode='cover'
              onError={() => setImageFailure({ cardId: card.id, failed: true })}
            />
          ) : (
            <View style={[styles.peekImage, styles.peekImagePlaceholder]}>
              <Text style={styles.peekPlaceholderText}>?</Text>
            </View>
          )}

          <View style={styles.peekInfo}>
            <Text style={styles.peekName} numberOfLines={1}>
              {card.printed_name ?? card.name}
            </Text>
            <Text style={styles.peekMeta} numberOfLines={1}>
              {card.set.toUpperCase()} #{card.collector_number} •{' '}
              {activeFinish.label} •{' '}
              {activeFinish.usd
                ? format(parseUsdToCents(activeFinish.usd))
                : t('common.noPrice')}
            </Text>
          </View>

          <Text style={styles.peekChevron}>▲</Text>
        </Pressable>
      </Animated.View>

      <Animated.View
        pointerEvents={expanded ? 'auto' : 'none'}
        onLayout={(event) => {
          const height = event.nativeEvent.layout.height;
          if (height === sheetHeightRef.current) return;
          sheetHeightRef.current = height;
          setSheetHeight(height);
        }}
        style={[
          styles.sheet,
          {
            paddingBottom: Math.max(insets.bottom, 12) + 16,
            transform: [{ translateY }],
          },
        ]}
      >
        <View style={styles.handleZone} {...sheetPanResponder.panHandlers}>
          <Pressable
            style={styles.handleButton}
            onPress={onCollapse}
            accessibilityRole='button'
            accessibilityState={{ expanded }}
            accessibilityLabel={t('a11y.collapseCard')}
          >
            <View style={styles.handle} />
          </Pressable>
        </View>

        <ScrollView
          ref={scrollViewRef}
          style={styles.sheetScroll}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {/* Cabeçalho da carta */}
          <View style={styles.headerRow}>
            {imageSource && !imageFailed ? (
              <Image
                source={imageSource}
                style={styles.cardImage}
                resizeMode='contain'
                onError={(event) => {
                  setImageFailure({ cardId: card.id, failed: true });
                  console.warn(
                    '[card-image] falha ao carregar',
                    event.nativeEvent.error,
                  );
                }}
              />
            ) : (
              <View style={[styles.cardImage, styles.cardImagePlaceholder]}>
                <Text style={styles.placeholderText}>
                  {t('cardSheet.noImage')}
                </Text>
              </View>
            )}

            <View style={styles.cardMeta}>
              <Text style={styles.cardName}>
                {card.printed_name ?? card.name}
              </Text>
              {card.printed_name && card.printed_name !== card.name ? (
                <Text style={styles.cardOriginalName}>{card.name}</Text>
              ) : null}

              <Text style={styles.setInfo}>
                {card.set_name} ({card.set.toUpperCase()} #
                {card.collector_number})
              </Text>

              <View style={styles.badgesRow}>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>
                    {t(`rarity.${card.rarity}`)}
                  </Text>
                </View>
                <View
                  style={[
                    styles.badge,
                    fromCache ? styles.cacheBadge : styles.apiBadge,
                  ]}
                >
                  <Text
                    style={
                      fromCache ? styles.cacheBadgeText : styles.apiBadgeText
                    }
                  >
                    {fromCache
                      ? t('cardSheet.cacheBadge')
                      : t('cardSheet.apiBadge')}
                  </Text>
                </View>
              </View>

              <Text style={styles.typeLine}>{card.type_line}</Text>
            </View>
          </View>

          {/* Destaque do preço selecionado */}
          <View style={styles.mainPriceBox}>
            <Text style={styles.mainPriceLabel}>
              {t('cardSheet.scryfallPrice', { finish: activeFinish.label })}
            </Text>
            <Text
              style={styles.mainPriceValue}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              {activeFinish.usd
                ? format(parseUsdToCents(activeFinish.usd))
                : t('common.noPrice')}
            </Text>
            {activeFinish.eur ? (
              <Text style={styles.secondaryPriceValue}>
                {t('cardSheet.cardmarketPrice', { price: activeFinish.eur })}
              </Text>
            ) : null}
          </View>

          <Text style={styles.sectionTitle}>{t('cardSheet.chooseFinish')}</Text>
          <View style={styles.finishGrid}>
            {finishes.map((item) => {
              const isSelected = item.key === activeFinish.key;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => {
                    track('card finish selected', {
                      finish: item.key,
                      has_price: Boolean(item.usd),
                    });
                    setFinishSelection({
                      cardId: card.id,
                      finish: item.key,
                    });
                  }}
                  disabled={!item.available}
                  accessibilityRole='button'
                  accessibilityLabel={t('a11y.finishWithPrice', {
                    finish: item.label,
                    price: item.usd
                      ? format(parseUsdToCents(item.usd))
                      : t('common.noPrice'),
                  })}
                  accessibilityState={{
                    disabled: !item.available,
                    selected: isSelected,
                  }}
                  style={[
                    styles.finishCard,
                    isSelected && styles.finishCardSelected,
                    !item.available && styles.finishCardDisabled,
                  ]}
                >
                  <Text
                    style={[
                      styles.finishCardLabel,
                      isSelected && styles.finishCardLabelSelected,
                    ]}
                  >
                    {item.label}
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.finishCardPrice,
                      isSelected && styles.finishCardPriceSelected,
                    ]}
                  >
                    {item.usd ? format(parseUsdToCents(item.usd)) : '—'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {activeListName && onAddToList ? (
            <AddToListSection
              key={`${card.id}:${activeFinish.key}`}
              listName={activeListName}
              finishLabel={activeFinish.label}
              unitPriceLabel={
                activeFinish.usd
                  ? format(parseUsdToCents(activeFinish.usd))
                  : t('common.noPrice')
              }
              existingQuantity={existingQuantities?.[activeFinish.key] ?? 0}
              onAdd={(quantity) =>
                onAddToList({
                  finish: activeFinish.key,
                  quantity,
                })
              }
              onSkip={onSkipCard ?? onCollapse}
            />
          ) : null}

          {/* Texto Oracle / Regras */}
          {oracleText ? (
            <View style={styles.oracleBox}>
              <Text style={styles.oracleTitle}>
                {t('cardSheet.oracleTitle')}
              </Text>
              <Text style={styles.oracleText}>{oracleText}</Text>
            </View>
          ) : null}
        </ScrollView>

        <Pressable style={styles.closeButton} onPress={onCollapse}>
          <Text style={styles.closeButtonText}>{t('cardSheet.collapse')}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
});

const useStyles = makeStyles(({ colors, shadows }) => ({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 50,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.scrim,
  },
  peek: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    zIndex: 20,
    ...shadows.sheet,
  },
  peekHandleZone: {
    height: CARD_PEEK_HANDLE_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  peekHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.hairline,
  },
  peekRow: {
    height: CARD_PEEK_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  peekImage: {
    width: 40,
    height: 56,
    borderRadius: 8,
    backgroundColor: colors.ash,
  },
  peekImagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  peekPlaceholderText: {
    fontFamily: fonts.display,
    fontSize: 16,
    color: colors.muted,
  },
  peekInfo: {
    flex: 1,
  },
  peekName: {
    fontFamily: fonts.displayMedium,
    fontSize: 16,
    color: colors.ink,
  },
  peekMeta: {
    marginTop: 3,
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.muted,
  },
  peekChevron: {
    fontFamily: fonts.ui,
    fontSize: 13,
    color: colors.jade,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl + 4,
    borderTopRightRadius: radius.xl + 4,
    paddingHorizontal: 20,
    maxHeight: '86%',
    zIndex: 30,
    ...shadows.sheet,
  },
  sheetScroll: {
    flexShrink: 1,
  },
  scrollContent: {
    paddingBottom: 8,
  },
  handleZone: {
    height: 44,
  },
  handleButton: {
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
  },
  handle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.hairline,
  },
  headerRow: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 18,
  },
  cardImage: {
    width: 112,
    height: 156,
    borderRadius: 10,
    backgroundColor: colors.ash,
  },
  cardImagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: {
    fontFamily: fonts.ui,
    fontSize: 16,
    color: colors.muted,
  },
  cardMeta: {
    flex: 1,
    justifyContent: 'center',
  },
  cardName: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 27,
    color: colors.ink,
  },
  cardOriginalName: {
    marginTop: 3,
    fontFamily: fonts.ui,
    fontSize: 16,
    color: colors.muted,
  },
  setInfo: {
    marginTop: 8,
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.jade,
  },
  badgesRow: {
    marginTop: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  badge: {
    borderRadius: radius.pill,
    backgroundColor: colors.ash,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  badgeText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  cacheBadge: {
    backgroundColor: colors.brassSoft,
  },
  cacheBadgeText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    color: colors.brass,
  },
  apiBadge: {
    backgroundColor: colors.jadeSoft,
  },
  apiBadgeText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    color: colors.jade,
  },
  typeLine: {
    marginTop: 8,
    fontFamily: fonts.ui,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  mainPriceBox: {
    marginBottom: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.ash,
    padding: 16,
  },
  mainPriceLabel: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  mainPriceValue: {
    marginTop: 6,
    fontFamily: fonts.display,
    fontSize: 40,
    lineHeight: 45,
    letterSpacing: -0.6,
    color: colors.brass,
    fontVariant: ['tabular-nums'],
  },
  secondaryPriceValue: {
    marginTop: 6,
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.muted,
  },
  sectionTitle: {
    marginBottom: 10,
    fontFamily: fonts.uiMedium,
    fontSize: 14,
    color: colors.ink,
  },
  finishGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  finishCard: {
    flex: 1,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.hairline,
    ...shadows.card,
  },
  finishCardSelected: {
    borderColor: colors.jade,
    backgroundColor: colors.jadeSoft,
  },
  finishCardDisabled: {
    opacity: 0.5,
  },
  finishCardLabel: {
    textAlign: 'center',
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  finishCardLabelSelected: {
    color: colors.jade,
  },
  finishCardPrice: {
    marginTop: 5,
    fontFamily: fonts.displayMedium,
    fontSize: 16,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  finishCardPriceSelected: {
    color: colors.brass,
  },
  oracleBox: {
    marginBottom: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.ash,
    padding: 14,
  },
  oracleTitle: {
    marginBottom: 5,
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  oracleText: {
    fontFamily: fonts.ui,
    fontSize: 16,
    lineHeight: 19,
    color: colors.ink,
  },
  closeButton: {
    marginTop: 8,
    borderRadius: radius.md,
    backgroundColor: colors.ash,
    paddingVertical: 14,
    alignItems: 'center',
  },
  closeButtonText: {
    fontFamily: fonts.uiMedium,
    fontSize: 16,
    color: colors.ink,
  },
}));
