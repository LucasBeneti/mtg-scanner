import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useMoney } from '../../hooks/useMoney';
import { getCardImageSourceFromUri } from '../../services/scryfall';
import { makeStyles } from '../../theme/makeStyles';
import { useTheme } from '../../theme/ThemeProvider';
import { fonts, radius } from '../../theme/tokens';
import type { CardListItem } from '../../types/list';
import { getFinishLabel } from '../../utils/finish';
import { getEffectiveUnitPriceUsdCents } from '../../utils/listPrice';

interface ListItemRowProps {
  item: CardListItem;
  isPending: boolean;
  onIncrement: (itemId: number) => void;
  onDecrement: (itemId: number) => void;
  onRemove: (itemId: number) => void;
  onEditPrice: (itemId: number) => void;
}

export const ListItemRow = React.memo(function ListItemRow({
  item,
  isPending,
  onIncrement,
  onDecrement,
  onRemove,
  onEditPrice,
}: ListItemRowProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const { format, formatLineTotal } = useMoney();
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
        : 'Sem cotação';
  const priceSuffixLabel =
    hasOverride || currentPrice != null
      ? '/ un.'
      : entryPrice != null
        ? '/ un. (entrada)'
        : null;
  const lineTotalLabel = formatLineTotal(effectivePrice, item.quantity);
  const showEntryComparison =
    !hasOverride &&
    currentPrice != null &&
    entryPrice != null &&
    currentPrice !== entryPrice;
  const showNoCurrent =
    !hasOverride && currentPrice == null && entryPrice != null;

  return (
    <View style={[styles.card, isPending && styles.cardPending]}>
      <View style={styles.topRow}>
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
          <Text style={styles.name} numberOfLines={2}>
            {displayName}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {item.setCode.toUpperCase()} #{item.collectorNumber}
          </Text>

          <View style={styles.badgeRow}>
            <View style={styles.finishBadge}>
              <Text style={styles.finishBadgeText}>
                {getFinishLabel(item.finish)}
              </Text>
            </View>

            {hasOverride ? (
              <View
                style={styles.overrideBadge}
                accessible
                accessibilityLabel='Preço definido manualmente'
              >
                <Text style={styles.overrideBadgeText}>Manual</Text>
              </View>
            ) : null}

            {item.priceOverrideNote ? (
              <View
                style={styles.noteBadge}
                accessible
                accessibilityLabel='Tem observação'
              >
                <Text style={styles.noteBadgeText}>obs.</Text>
              </View>
            ) : null}
          </View>

          {showEntryComparison ? (
            <Text style={styles.entryPrice}>
              Entrada: {format(entryPrice)} / un.
            </Text>
          ) : null}

          {showNoCurrent ? (
            <Text style={styles.entryPrice}>
              Sem cotação atual • total usa a entrada
            </Text>
          ) : null}
        </View>

        <Pressable
          style={styles.priceChip}
          onPress={() => onEditPrice(item.id)}
          accessibilityRole='button'
          accessibilityLabel={`Editar preço de ${displayName}`}
          hitSlop={4}
        >
          <Text style={styles.priceChipValue} numberOfLines={1}>
            {priceMainLabel}
            {priceSuffixLabel ? (
              <Text style={styles.priceChipSuffix}> {priceSuffixLabel}</Text>
            ) : null}
          </Text>
          <Text style={styles.priceChipIcon}>✎</Text>
        </Pressable>
      </View>

      <View style={styles.footer}>
        <View style={styles.stepper}>
          <Pressable
            style={[
              styles.stepperButton,
              (item.quantity <= 1 || isPending) && styles.stepperButtonDisabled,
            ]}
            onPress={() => onDecrement(item.id)}
            disabled={item.quantity <= 1 || isPending}
            accessibilityRole='button'
            accessibilityLabel={`Diminuir quantidade de ${displayName}`}
            hitSlop={6}
          >
            <Text style={styles.stepperButtonText}>−</Text>
          </Pressable>

          <Text style={styles.quantityValue}>{item.quantity}</Text>

          <Pressable
            style={[
              styles.stepperButton,
              isPending && styles.stepperButtonDisabled,
            ]}
            onPress={() => onIncrement(item.id)}
            disabled={isPending}
            accessibilityRole='button'
            accessibilityLabel={`Aumentar quantidade de ${displayName}`}
            hitSlop={6}
          >
            <Text style={styles.stepperButtonText}>+</Text>
          </Pressable>
        </View>

        <View style={styles.totalBox}>
          <Text style={styles.totalLabel}>Total</Text>
          <Text style={styles.totalValue}>{lineTotalLabel}</Text>
        </View>

        {isPending ? (
          <ActivityIndicator size='small' color={colors.jade} />
        ) : (
          <Pressable
            style={styles.removeButton}
            onPress={() => onRemove(item.id)}
            accessibilityRole='button'
            accessibilityLabel={`Remover ${displayName} da lista`}
            hitSlop={6}
          >
            <Text style={styles.removeButtonText}>Remover</Text>
          </Pressable>
        )}
      </View>
    </View>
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
  image: {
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
  name: {
    fontFamily: fonts.displayMedium,
    fontSize: 15.5,
    lineHeight: 20,
    color: colors.ink,
  },
  meta: {
    marginTop: 3,
    fontFamily: fonts.uiMedium,
    fontSize: 12,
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
    fontSize: 9,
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
    fontSize: 9,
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
    fontSize: 9,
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
    fontSize: 12.5,
    color: colors.brass,
    fontVariant: ['tabular-nums'],
  },
  priceChipSuffix: {
    fontFamily: fonts.ui,
    fontSize: 10,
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
    fontSize: 9.5,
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
    fontSize: 12,
    color: colors.ink,
  },
  totalBox: {
    flex: 1,
    alignItems: 'flex-end',
  },
  totalLabel: {
    fontFamily: fonts.uiBold,
    fontSize: 8,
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
    fontSize: 11,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.ember,
  },
}));
