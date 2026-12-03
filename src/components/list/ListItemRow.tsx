import React, { useEffect, useRef, useState } from 'react';
import { useAppT } from '../../i18n/useAppT';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeInDown,
  FadeOutDown,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';
import { useMoney } from '../../hooks/useMoney';
import { getCardImageSourceFromUri } from '../../services/scryfall';
import { makeStyles } from '../../theme/makeStyles';
import { durations, pressSpring } from '../../theme/motion';
import { useTheme } from '../../theme/ThemeProvider';
import { fonts, radius } from '../../theme/tokens';
import { PressableScale } from '../motion/PressableScale';
import type { CardListItem } from '../../types/list';
import { getEffectiveUnitPriceUsdCents } from '../../utils/listPrice';

interface ListItemRowProps {
  item: CardListItem;
  isPending: boolean;
  onIncrement: (itemId: number) => void;
  onDecrement: (itemId: number) => void;
  onRemove: (itemId: number) => void;
  onEditPrice: (itemId: number) => void;
  onOpenDetail: (itemId: number) => void;
}

export const ListItemRow = React.memo(function ListItemRow({
  item,
  isPending,
  onIncrement,
  onDecrement,
  onRemove,
  onEditPrice,
  onOpenDetail,
}: ListItemRowProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const { format, formatLineTotal } = useMoney();
  const t = useAppT();
  const { colors } = useTheme();
  const styles = useStyles();
  const imageSource = getCardImageSourceFromUri(item.snapshot.imageUriNormal);
  const hasOverride = item.priceOverrideUsdCents != null;
  const currentPrice = item.currentPriceUsdCents;
  const entryPrice = item.entryPriceUsdCents;
  const effectivePrice = getEffectiveUnitPriceUsdCents(item);
  const displayName = item.snapshot.printedName ?? item.snapshot.name;
  const priceMainLabel = hasOverride
    ? format(item.priceOverrideUsdCents)
    : currentPrice != null
      ? format(currentPrice)
      : entryPrice != null
        ? format(entryPrice)
        : t('common.noPrice');
  const priceSuffixLabel =
    hasOverride || currentPrice != null
      ? t('common.perUnit')
      : entryPrice != null
        ? t('common.perUnitEntry')
        : null;
  const lineTotalLabel = formatLineTotal(effectivePrice, item.quantity);
  const showEntryComparison =
    !hasOverride &&
    currentPrice != null &&
    entryPrice != null &&
    currentPrice !== entryPrice;
  const showNoCurrent =
    !hasOverride && currentPrice == null && entryPrice != null;

  // Pulso sutil (1 → 1.15 → 1) quando a quantidade muda; pula a montagem.
  const quantityScale = useSharedValue(1);
  const isFirstQuantityRender = useRef(true);
  useEffect(() => {
    if (isFirstQuantityRender.current) {
      isFirstQuantityRender.current = false;
      return;
    }

    quantityScale.set(
      withSequence(
        withSpring(1.15, { damping: 18, stiffness: 320 }),
        withSpring(1, pressSpring),
      ),
    );
  }, [item.quantity, quantityScale]);
  const quantityAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: quantityScale.value }],
  }));

  return (
    <Animated.View
      entering={FadeInDown.duration(durations.base)}
      exiting={FadeOutDown.duration(durations.fast)}
    >
      <View style={[styles.card, isPending && styles.cardPending]}>
        <View style={styles.topRow}>
          <PressableScale
            wrapperStyle={styles.detailTapWrapper}
            style={styles.detailTapArea}
            onPress={() => onOpenDetail(item.id)}
            accessibilityRole='button'
            accessibilityLabel={t('a11y.openCardFromList', {
              name: displayName,
            })}
            hitSlop={2}
          >
            {imageSource && !imageFailed ? (
              <Image
                source={imageSource}
                style={styles.image}
                resizeMode='cover'
                onError={() => setImageFailed(true)}
              />
            ) : (
              <View style={[styles.image, styles.imagePlaceholder]}>
                <Text style={styles.imagePlaceholderText}>?</Text>
              </View>
            )}

            <View style={styles.info}>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={2}>
                  {displayName}
                </Text>
                <Text style={styles.chevron}>›</Text>
              </View>
              <Text style={styles.meta} numberOfLines={1}>
                {item.setCode.toUpperCase()} #{item.collectorNumber}
              </Text>

              <View style={styles.badgeRow}>
                <View style={styles.finishBadge}>
                  <Text style={styles.finishBadgeText}>
                    {t(`finish.${item.finish}`)}
                  </Text>
                </View>

                {hasOverride ? (
                  <View
                    style={styles.overrideBadge}
                    accessible
                    accessibilityLabel={t('a11y.manualPrice')}
                  >
                    <Text style={styles.overrideBadgeText}>
                      {t('lists.manualBadge')}
                    </Text>
                  </View>
                ) : null}

                {item.priceOverrideNote ? (
                  <View
                    style={styles.noteBadge}
                    accessible
                    accessibilityLabel={t('a11y.hasNote')}
                  >
                    <Text style={styles.noteBadgeText}>
                      {t('lists.noteBadge')}
                    </Text>
                  </View>
                ) : null}
              </View>

              {showEntryComparison ? (
                <Text style={styles.entryPrice}>
                  {t('lists.entryPriceLine', { price: format(entryPrice) })}
                </Text>
              ) : null}

              {showNoCurrent ? (
                <Text style={styles.entryPrice}>
                  {t('lists.noCurrentPrice')}
                </Text>
              ) : null}
            </View>
          </PressableScale>

          <PressableScale
            style={styles.priceChip}
            onPress={() => onEditPrice(item.id)}
            accessibilityRole='button'
            accessibilityLabel={t('a11y.editPriceOf', { name: displayName })}
            hitSlop={4}
          >
            <Text style={styles.priceChipValue} numberOfLines={1}>
              {priceMainLabel}
              {priceSuffixLabel ? (
                <Text style={styles.priceChipSuffix}> {priceSuffixLabel}</Text>
              ) : null}
            </Text>
            <Text style={styles.priceChipIcon}>✎</Text>
          </PressableScale>
        </View>

        <View style={styles.footer}>
          <View style={styles.stepper}>
            <PressableScale
              style={[
                styles.stepperButton,
                (item.quantity <= 1 || isPending) && styles.stepperButtonDisabled,
              ]}
              onPress={() => onDecrement(item.id)}
              disabled={item.quantity <= 1 || isPending}
              accessibilityRole='button'
              accessibilityLabel={t('a11y.decrementOf', { name: displayName })}
              hitSlop={6}
            >
              <Text style={styles.stepperButtonText}>−</Text>
            </PressableScale>

            <Animated.Text style={[styles.quantityValue, quantityAnimatedStyle]}>
              {item.quantity}
            </Animated.Text>

            <PressableScale
              style={[
                styles.stepperButton,
                isPending && styles.stepperButtonDisabled,
              ]}
              onPress={() => onIncrement(item.id)}
              disabled={isPending}
              accessibilityRole='button'
              accessibilityLabel={t('a11y.incrementOf', { name: displayName })}
              hitSlop={6}
            >
              <Text style={styles.stepperButtonText}>+</Text>
            </PressableScale>
          </View>

          <View style={styles.totalBox}>
            <Text style={styles.totalLabel}>{t('common.total')}</Text>
            <Text style={styles.totalValue}>{lineTotalLabel}</Text>
          </View>

          {isPending ? (
            <ActivityIndicator size='small' color={colors.jade} />
          ) : (
            <PressableScale
              style={styles.removeButton}
              onPress={() => onRemove(item.id)}
              accessibilityRole='button'
              accessibilityLabel={t('a11y.removeFromList', { name: displayName })}
              hitSlop={6}
            >
              <Text style={styles.removeButtonText}>{t('common.remove')}</Text>
            </PressableScale>
          )}
        </View>
      </View>
    </Animated.View>
  );
});

const useStyles = makeStyles(({ colors, shadows }) => ({
  card: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    padding: 14,
    ...shadows.card,
  },
  cardPending: {
    opacity: 0.7,
  },
  topRow: {
    flexDirection: 'row',
    gap: 12,
  },
  detailTapWrapper: {
    flex: 1,
  },
  detailTapArea: {
    flex: 1,
    flexDirection: 'row',
    gap: 12,
  },
  image: {
    flexShrink: 0,
    width: 48,
    height: 67,
    borderRadius: 8,
    backgroundColor: colors.ash,
  },
  imagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePlaceholderText: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    color: colors.muted,
  },
  info: {
    flex: 1,
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  name: {
    flex: 1,
    fontFamily: fonts.displayMedium,
    fontSize: 16,
    lineHeight: 20,
    color: colors.ink,
  },
  chevron: {
    flexShrink: 0,
    fontFamily: fonts.ui,
    fontSize: 18,
    lineHeight: 20,
    color: colors.muted,
  },
  meta: {
    marginTop: 3,
    fontFamily: fonts.uiMedium,
    fontSize: 16,
    letterSpacing: 0.3,
    color: colors.muted,
    fontVariant: ['tabular-nums'],
  },
  badgeRow: {
    marginTop: 7,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  finishBadge: {
    borderRadius: radius.pill,
    backgroundColor: colors.jadeSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  finishBadgeText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    color: colors.jade,
  },
  overrideBadge: {
    borderRadius: radius.pill,
    backgroundColor: colors.brassSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  overrideBadgeText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    color: colors.brass,
  },
  noteBadge: {
    borderRadius: radius.pill,
    backgroundColor: colors.ash,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  noteBadgeText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    color: colors.muted,
  },
  priceChip: {
    alignSelf: 'center',
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.brassSoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  priceChipValue: {
    flexShrink: 0,
    fontFamily: fonts.uiBold,
    fontSize: 16,
    color: colors.brass,
    fontVariant: ['tabular-nums'],
  },
  priceChipSuffix: {
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.brass,
  },
  priceChipIcon: {
    flexShrink: 0,
    fontFamily: fonts.ui,
    fontSize: 13,
    color: colors.brass,
  },
  entryPrice: {
    marginTop: 2,
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.muted,
  },
  footer: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.md,
    backgroundColor: colors.ash,
    paddingHorizontal: 4,
    paddingVertical: 3,
  },
  stepperButton: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperButtonDisabled: {
    opacity: 0.35,
  },
  stepperButtonText: {
    fontFamily: fonts.ui,
    fontSize: 15,
    lineHeight: 18,
    color: colors.ink,
  },
  quantityValue: {
    minWidth: 20,
    textAlign: 'center',
    fontFamily: fonts.uiBold,
    fontSize: 16,
    color: colors.ink,
  },
  totalBox: {
    flex: 1,
    alignItems: 'flex-end',
  },
  totalLabel: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  totalValue: {
    marginTop: 1,
    fontFamily: fonts.display,
    fontSize: 16,
    color: colors.brass,
    fontVariant: ['tabular-nums'],
  },
  removeButton: {
    paddingHorizontal: 4,
    paddingVertical: 12,
  },
  removeButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.ember,
  },
}));
