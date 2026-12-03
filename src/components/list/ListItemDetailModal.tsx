import React, { useState } from 'react';
import { useAppT, type Translate } from '../../i18n/useAppT';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocale } from '../../i18n/LocaleProvider';
import { useMoney } from '../../hooks/useMoney';
import { getCardImageSourceFromUri } from '../../services/scryfall';
import { makeStyles } from '../../theme/makeStyles';
import { fonts, radius } from '../../theme/tokens';
import type { CardListItem } from '../../types/list';
import {
  formatShortDate,
  getRelativeUpdate,
  type RelativeUpdate,
} from '../../utils/datetime';
import {
  getEffectiveUnitPriceSource,
  getEffectiveUnitPriceUsdCents,
} from '../../utils/listPrice';
import { AnimatedModal } from '../motion/AnimatedModal';
import { PressableScale } from '../motion/PressableScale';

interface ListItemDetailModalProps {
  item: CardListItem;
  onClose: () => void;
  onEditPrice: () => void;
}

function formatPriceAge(update: RelativeUpdate, t: Translate): string {
  switch (update.kind) {
    case 'never':
      return t('lists.updatedNever');
    case 'now':
      return t('lists.ageNow');
    case 'minutes':
      return t('lists.ageMin', { count: update.value });
    case 'hours':
      return t('lists.ageHour', { count: update.value });
    case 'days':
      return t('lists.ageDay', { count: update.value });
  }
}

function ReferenceRow({ label, value }: { label: string; value: string }) {
  const styles = useStyles();

  return (
    <View style={styles.referenceRow}>
      <Text style={styles.referenceLabel}>{label}</Text>
      <Text style={styles.referenceValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

export function ListItemDetailModal({
  item,
  onClose,
  onEditPrice,
}: ListItemDetailModalProps) {
  const t = useAppT();
  const { locale } = useLocale();
  const { format } = useMoney();
  const styles = useStyles();

  const [imageFallback, setImageFallback] = useState<'none' | 'large' | 'all'>(
    'none',
  );

  const displayName = item.snapshot.printedName ?? item.snapshot.name;
  const originalName =
    item.snapshot.printedName &&
    item.snapshot.printedName !== item.snapshot.name
      ? item.snapshot.name
      : null;
  const imageUriNormal = item.snapshot.imageUriNormal;
  const imageUriLarge = item.snapshot.imageUriLarge ?? null;
  const activeImageUri =
    imageFallback === 'all'
      ? null
      : imageFallback === 'large'
        ? imageUriNormal
        : (imageUriLarge ?? imageUriNormal);
  const imageSource = getCardImageSourceFromUri(activeImageUri);

  const effectivePrice = getEffectiveUnitPriceUsdCents(item);
  const priceSource = getEffectiveUnitPriceSource(item);
  const sourceLabel =
    priceSource === 'manual'
      ? t('lists.manualBadge')
      : priceSource === 'current'
        ? t('priceOverride.market')
        : priceSource === 'entry'
          ? t('priceOverride.entry')
          : t('common.noPrice');
  const marketPriceLabel =
    item.currentPriceUsdCents == null
      ? t('common.noPrice')
      : `${format(item.currentPriceUsdCents)} ${t('common.perUnit')}`;
  const entryPriceLabel =
    item.entryPriceUsdCents == null
      ? '—'
      : `${format(item.entryPriceUsdCents)} ${t('common.perUnit')}`;
  const lastAddedLabel = formatShortDate(item.lastAddedAt, locale);
  const overrideEditedLabel = formatShortDate(
    item.priceOverrideUpdatedAt,
    locale,
  );
  const priceUpdatedLabel =
    item.priceUpdatedAt == null
      ? null
      : formatPriceAge(getRelativeUpdate(item.priceUpdatedAt), t);

  const handleImageError = () => {
    if (
      imageFallback === 'none' &&
      imageUriLarge &&
      imageUriLarge !== imageUriNormal
    ) {
      setImageFallback('large');
      return;
    }

    setImageFallback('all');
  };

  return (
    <AnimatedModal onClose={onClose}>
      <View style={styles.card}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {imageSource ? (
            <Image
              source={imageSource}
              style={styles.image}
              resizeMode='cover'
              accessible={false}
              onError={handleImageError}
            />
          ) : (
            <View style={[styles.image, styles.imagePlaceholder]}>
              <Text style={styles.imagePlaceholderText}>
                {t('cardSheet.noImage')}
              </Text>
            </View>
          )}

          <Text style={styles.name} accessibilityRole='header'>
            {displayName}
          </Text>
          {originalName ? (
            <Text style={styles.originalName}>{originalName}</Text>
          ) : null}

          <Text style={styles.setInfo}>
            {item.snapshot.setName} ({item.setCode.toUpperCase()} #
            {item.collectorNumber})
          </Text>

          <View style={styles.badgeRow}>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>
                {t(`rarity.${item.snapshot.rarity}`)}
              </Text>
            </View>
            <View style={styles.finishBadge}>
              <Text style={styles.finishBadgeText}>
                {t(`finish.${item.finish}`)}
              </Text>
            </View>
          </View>

          {item.snapshot.typeLine ? (
            <Text style={styles.typeLine}>{item.snapshot.typeLine}</Text>
          ) : null}

          <View style={styles.priceBox}>
            <View style={styles.priceHeaderRow}>
              <Text style={styles.priceLabel}>{t('cardDetail.unitPrice')}</Text>
              <View style={styles.sourceBadge}>
                <Text style={styles.sourceBadgeText}>{sourceLabel}</Text>
              </View>
            </View>

            <Text
              style={styles.priceValue}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              {format(effectivePrice)}
              {effectivePrice != null ? (
                <Text style={styles.priceSuffix}> {t('common.perUnit')}</Text>
              ) : null}
            </Text>
          </View>

          <View style={styles.referenceBox}>
            <ReferenceRow
              label={t('cardDetail.quantity')}
              value={String(item.quantity)}
            />
            <ReferenceRow
              label={t('priceOverride.market')}
              value={marketPriceLabel}
            />
            {lastAddedLabel ? (
              <ReferenceRow
                label={t('cardDetail.lastAdded')}
                value={lastAddedLabel}
              />
            ) : null}
            {priceUpdatedLabel ? (
              <ReferenceRow
                label={t('cardDetail.priceUpdated')}
                value={priceUpdatedLabel}
              />
            ) : null}
            {item.priceOverrideUsdCents != null && overrideEditedLabel ? (
              <ReferenceRow
                label={t('priceOverride.lastEdit')}
                value={overrideEditedLabel}
              />
            ) : null}
          </View>

          {item.priceOverrideNote ? (
            <View style={styles.noteBox}>
              <Text style={styles.noteTitle}>{t('cardDetail.noteTitle')}</Text>
              <Text style={styles.noteText}>{item.priceOverrideNote}</Text>
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          <PressableScale
            wrapperStyle={styles.buttonFlex}
            style={[styles.button, styles.closeButton]}
            onPress={onClose}
            accessibilityRole='button'
          >
            <Text style={styles.closeButtonText}>{t('cardDetail.close')}</Text>
          </PressableScale>

          <PressableScale
            wrapperStyle={styles.buttonFlex}
            style={[styles.button, styles.editButton]}
            onPress={onEditPrice}
            accessibilityRole='button'
          >
            <Text style={styles.editButtonText}>
              {t('priceOverride.title')}
            </Text>
          </PressableScale>
        </View>
      </View>
    </AnimatedModal>
  );
}

const useStyles = makeStyles(({ colors, shadows }) => ({
  card: {
    width: '100%',
    maxHeight: '100%',
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    padding: 22,
    ...shadows.sheet,
  },
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    paddingBottom: 4,
  },
  image: {
    width: '100%',
    aspectRatio: 488 / 680,
    borderRadius: 12,
    backgroundColor: colors.ash,
  },
  imagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePlaceholderText: {
    fontFamily: fonts.ui,
    fontSize: 14,
    color: colors.muted,
  },
  name: {
    marginTop: 16,
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 29,
    color: colors.ink,
  },
  originalName: {
    marginTop: 3,
    fontFamily: fonts.ui,
    fontSize: 15,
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
  badgeRow: {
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
  finishBadge: {
    borderRadius: radius.pill,
    backgroundColor: colors.jadeSoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  finishBadgeText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    color: colors.jade,
  },
  typeLine: {
    marginTop: 10,
    fontFamily: fonts.ui,
    fontSize: 14,
    lineHeight: 19,
    color: colors.muted,
  },
  priceBox: {
    marginTop: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.ash,
    padding: 16,
  },
  priceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  priceLabel: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  sourceBadge: {
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  sourceBadgeText: {
    fontFamily: fonts.uiBold,
    fontSize: 11,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: colors.brass,
  },
  priceValue: {
    marginTop: 8,
    fontFamily: fonts.display,
    fontSize: 38,
    lineHeight: 43,
    letterSpacing: -0.5,
    color: colors.brass,
    fontVariant: ['tabular-nums'],
  },
  priceSuffix: {
    fontFamily: fonts.ui,
    fontSize: 14,
    color: colors.brass,
  },
  referenceBox: {
    marginTop: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  referenceRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 14,
  },
  referenceLabel: {
    flexShrink: 1,
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.muted,
  },
  referenceValue: {
    flexShrink: 0,
    maxWidth: '60%',
    textAlign: 'right',
    fontFamily: fonts.uiMedium,
    fontSize: 12,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  noteBox: {
    marginTop: 12,
    borderRadius: radius.md,
    backgroundColor: colors.brassSoft,
    padding: 14,
  },
  noteTitle: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.brass,
  },
  noteText: {
    marginTop: 5,
    fontFamily: fonts.ui,
    fontSize: 14,
    lineHeight: 19,
    color: colors.ink,
  },
  footer: {
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
    flexDirection: 'row',
    gap: 10,
  },
  buttonFlex: {
    flex: 1,
  },
  button: {
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButton: {
    backgroundColor: colors.ash,
  },
  closeButtonText: {
    fontFamily: fonts.uiMedium,
    fontSize: 16,
    color: colors.ink,
  },
  editButton: {
    backgroundColor: colors.jade,
    ...shadows.button,
  },
  editButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    color: colors.onJade,
  },
}));
