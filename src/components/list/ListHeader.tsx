import React, { useCallback, useState } from 'react';
import { useAppT, type Translate } from '../../i18n/useAppT';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useLocale } from '../../i18n/LocaleProvider';
import Animated, { FadeIn } from 'react-native-reanimated';
import { CurrencyToggle } from '../CurrencyToggle';
import { PressableScale } from '../motion/PressableScale';
import { useMoney } from '../../hooks/useMoney';
import { useFxRate } from '../../hooks/useFxRate';
import { track } from '../../services/analytics';
import {
  refreshListPrices,
  type PriceRefreshResult,
} from '../../services/priceRefresh';
import { makeStyles } from '../../theme/makeStyles';
import { durations } from '../../theme/motion';
import { useTheme } from '../../theme/ThemeProvider';
import { fonts, radius } from '../../theme/tokens';
import type { ListDetail } from '../../types/list';
import { getRelativeUpdate } from '../../utils/datetime';
import { formatRateDate, formatRateMicros } from '../../utils/money';

interface ListHeaderProps {
  detail: ListDetail;
  reload: () => Promise<void>;
  actionError: string | null;
  onBack: () => void;
  onRename: () => void;
  onDelete: () => void;
  onAddCards: () => void;
}

/** Linha "3 atualizados • 1 sem cotação" do resumo de refresh. */
function formatPriceRefreshResult(
  result: PriceRefreshResult,
  t: Translate,
): string {
  const parts: string[] = [];

  if (result.updatedCount > 0) {
    parts.push(t('lists.summaryUpdated', { count: result.updatedCount }));
  }

  if (result.noPriceCount > 0) {
    parts.push(t('lists.summaryNoPrice', { count: result.noPriceCount }));
  }

  if (result.notFoundCount > 0) {
    parts.push(t('lists.summaryNotFound', { count: result.notFoundCount }));
  }

  if (result.failedCount > 0) {
    parts.push(t('lists.summaryFailed', { count: result.failedCount }));
  }

  if (result.manualOverrideCount > 0) {
    parts.push(t('lists.summaryManual', { count: result.manualOverrideCount }));
  }

  return parts.length > 0 ? parts.join(' • ') : t('lists.summaryNone');
}

/** Traduz o estado relativo ("Atualizado há 3h", "há 3h" para a cotação). */
function formatRelativeUpdate(
  update: ReturnType<typeof getRelativeUpdate>,
  t: Translate,
  short = false,
): string {
  switch (update.kind) {
    case 'never':
      return t('lists.updatedNever');
    case 'now':
      return t('lists.updatedNow');
    case 'minutes':
      return t(short ? 'lists.ageMin' : 'lists.updatedMin', {
        count: update.value,
      });
    case 'hours':
      return t(short ? 'lists.ageHour' : 'lists.updatedHour', {
        count: update.value,
      });
    case 'days':
      return t(short ? 'lists.ageDay' : 'lists.updatedDay', {
        count: update.value,
      });
  }
}

/**
 * Fluxo de "Atualizar preços" completo, vivendo no header: os ticks de
 * progresso (um por lote do Scryfall) re-renderizam só este componente.
 */
function usePriceRefresh(detail: ListDetail, reload: () => Promise<void>) {
  const t = useAppT();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshProgress, setRefreshProgress] = useState<{
    processed: number;
    total: number;
  } | null>(null);
  const [refreshResult, setRefreshResult] = useState<PriceRefreshResult | null>(
    null,
  );
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const handleRefresh = useCallback(async () => {
    if (isRefreshing || detail.items.length === 0) {
      return;
    }

    setIsRefreshing(true);
    setRefreshProgress({ processed: 0, total: 0 });
    setRefreshResult(null);
    setRefreshError(null);

    const startedAt = Date.now();

    try {
      const result = await refreshListPrices(detail.id, detail.items, {
        onProgress: (processed, total) =>
          setRefreshProgress({ processed, total }),
      });

      setRefreshResult(result);

      track('prices refreshed', {
        list_id: detail.id,
        item_count: detail.items.length,
        updated_count: result.updatedCount,
        no_price_count: result.noPriceCount,
        not_found_count: result.notFoundCount,
        failed_count: result.failedCount,
        duration_ms: Date.now() - startedAt,
      });

      await reload();
    } catch (refreshFailure) {
      console.warn('[lists] falha ao atualizar preços', refreshFailure);
      track('prices refresh failed', {
        list_id: detail.id,
        item_count: detail.items.length,
        error_kind: 'unknown',
      });
      setRefreshError(t('errors.updatePrices'));
    } finally {
      setIsRefreshing(false);
      setRefreshProgress(null);
    }
  }, [detail, isRefreshing, reload, t]);

  return { isRefreshing, refreshProgress, refreshResult, refreshError, handleRefresh };
}

export const ListHeader = React.memo(function ListHeader({
  detail,
  reload,
  actionError,
  onBack,
  onRename,
  onDelete,
  onAddCards,
}: ListHeaderProps) {
  const t = useAppT();
  const { locale } = useLocale();
  const fx = useFxRate();
  const { format } = useMoney();
  const { colors } = useTheme();
  const styles = useStyles();
  const {
    isRefreshing,
    refreshProgress,
    refreshResult,
    refreshError,
    handleRefresh,
  } = usePriceRefresh(detail, reload);

  const countLabel = t('lists.cardCount', { count: detail.cardCount });

  const rateReference = fx.rate
    ? formatRateDate(fx.rate.rateDate, locale)
    : null;
  const rateMeta = fx.rate
    ? `R$ ${formatRateMicros(fx.rate.rateMicros, locale)} · ${t(
        'lists.rateRef',
        {
          value: rateReference
            ? rateReference
            : formatRelativeUpdate(
                getRelativeUpdate(fx.rate.fetchedAt),
                t,
                true,
              ),
        },
      )}${fx.isStale ? ` ${t('lists.rateStale')}` : ''}`
    : null;
  const canToggleCurrency = fx.isAvailable || fx.error == null;

  return (
    <View>
      <PressableScale
        style={styles.backButton}
        onPress={onBack}
        accessibilityRole='button'
        accessibilityLabel={t('a11y.back')}
      >
        <Text style={styles.backButtonText}>{t('common.backChevron')}</Text>
      </PressableScale>

      <Text style={styles.title}>{detail.name}</Text>
      <Text style={styles.subtitle}>{countLabel}</Text>

      <View style={styles.summaryCard}>
        <View style={styles.summaryTopRow}>
          <Text style={styles.summaryLabel}>{t('lists.estimatedValue')}</Text>
          <CurrencyToggle
            value={fx.currency}
            onChange={fx.setCurrency}
            disabled={!canToggleCurrency}
            isLoading={fx.isLoading}
          />
        </View>

        <Animated.View
          key={fx.currency}
          entering={FadeIn.duration(durations.fast)}
          style={styles.summaryValueWrapper}
        >
          <Text
            style={styles.summaryValue}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {format(detail.estimatedValueUsdCents)}
          </Text>
        </Animated.View>
        <Text style={styles.summaryMeta}>
          {t('lists.inList', { count: detail.cardCount })}
        </Text>

        {fx.currency === 'BRL' && rateMeta ? (
          <>
            <View style={styles.rateRow}>
              <Text style={styles.rateMeta}>{rateMeta}</Text>
              <Pressable
                style={styles.rateRefreshButton}
                onPress={() => void fx.refresh()}
                disabled={fx.isRefreshing}
                accessibilityRole='button'
                accessibilityLabel={t('a11y.refreshRate')}
                hitSlop={6}
              >
                {fx.isRefreshing ? (
                  <ActivityIndicator size='small' color={colors.jade} />
                ) : (
                  <Text style={styles.rateRefreshText}>
                    {t('lists.refreshShort')}
                  </Text>
                )}
              </Pressable>
            </View>
            <Text style={styles.rateDisclaimer}>
              {t('lists.rateDisclaimer')}
            </Text>
          </>
        ) : null}

        {!fx.isAvailable && fx.error ? (
          <View style={styles.rateErrorRow}>
            <Text style={styles.rateErrorText}>{fx.error}</Text>
            <Pressable
              onPress={() => fx.setCurrency('BRL')}
              accessibilityRole='button'
              accessibilityLabel={t('a11y.retryRate')}
              hitSlop={6}
            >
              <Text style={styles.rateRetryText}>{t('common.retry')}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <View style={styles.refreshRow}>
        <Pressable
          style={[
            styles.refreshButton,
            (isRefreshing || detail.items.length === 0) &&
              styles.refreshButtonDisabled,
          ]}
          onPress={() => void handleRefresh()}
          disabled={isRefreshing || detail.items.length === 0}
          accessibilityRole='button'
          accessibilityLabel={t('a11y.refreshPrices')}
        >
          {isRefreshing ? (
            <ActivityIndicator size='small' color={colors.jade} />
          ) : (
            <Text style={styles.refreshButtonText}>
              {t('lists.refreshPrices')}
            </Text>
          )}
        </Pressable>

        <Text style={styles.refreshMeta}>
          {isRefreshing
            ? refreshProgress && refreshProgress.total > 0
              ? t('lists.refreshingProgress', {
                  processed: refreshProgress.processed,
                  total: refreshProgress.total,
                })
              : t('lists.preparing')
            : formatRelativeUpdate(
                getRelativeUpdate(detail.lastRefreshedAt),
                t,
              )}
        </Text>
      </View>

      {refreshResult ? (
        <Text style={styles.refreshSummary}>
          {formatPriceRefreshResult(refreshResult, t)}
        </Text>
      ) : null}

      {refreshError ? (
        <Text style={styles.refreshErrorText}>{refreshError}</Text>
      ) : null}

      <Pressable
        style={styles.addCardsPrimaryButton}
        onPress={onAddCards}
        accessibilityRole='button'
        accessibilityLabel={t('a11y.addCardsToList')}
      >
        <Text style={styles.addCardsPrimaryButtonText}>
          {t('lists.addCards')}
        </Text>
        <Text style={styles.addCardsPrimaryButtonArrow}>→</Text>
      </Pressable>

      <View style={styles.actionsRow}>
        <Pressable
          style={styles.actionButton}
          onPress={onRename}
          accessibilityRole='button'
        >
          <Text style={styles.actionButtonText}>{t('common.rename')}</Text>
        </Pressable>

        <Pressable
          style={[styles.actionButton, styles.deleteButton]}
          onPress={onDelete}
          accessibilityRole='button'
        >
          <Text style={styles.deleteButtonText}>{t('lists.deleteList')}</Text>
        </Pressable>
      </View>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{t('lists.cardsSection')}</Text>
        <Text style={styles.sectionMeta}>{countLabel}</Text>
      </View>

      {actionError ? (
        <Text style={styles.actionErrorText}>{actionError}</Text>
      ) : null}
    </View>
  );
});

const useStyles = makeStyles(({ colors, shadows }) => ({
  backButton: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 9,
    marginBottom: 24,
    ...shadows.card,
  },
  backButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    letterSpacing: 0.3,
    color: colors.ink,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.5,
    color: colors.ink,
  },
  subtitle: {
    marginTop: 8,
    marginBottom: 20,
    fontFamily: fonts.ui,
    fontSize: 16,
    color: colors.muted,
  },
  summaryCard: {
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    padding: 18,
    marginBottom: 14,
    ...shadows.raised,
  },
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  summaryLabel: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  summaryValue: {
    marginTop: 12,
    fontFamily: fonts.display,
    fontSize: 42,
    lineHeight: 47,
    letterSpacing: -0.6,
    color: colors.brass,
    fontVariant: ['tabular-nums'],
  },
  summaryValueWrapper: {
    width: '100%',
  },
  summaryMeta: {
    marginTop: 4,
    fontFamily: fonts.ui,
    fontSize: 14,
    color: colors.muted,
  },
  rateRow: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 12,
  },
  rateMeta: {
    flex: 1,
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.muted,
  },
  rateRefreshButton: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  rateRefreshText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.jade,
  },
  rateDisclaimer: {
    alignSelf: 'stretch',
    marginTop: 4,
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.muted,
  },
  rateErrorRow: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
  },
  rateErrorText: {
    fontFamily: fonts.ui,
    fontSize: 14,
    color: colors.ember,
  },
  rateRetryText: {
    fontFamily: fonts.uiBold,
    fontSize: 14,
    color: colors.jade,
  },
  refreshRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  refreshButton: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minWidth: 140,
    alignItems: 'center',
    ...shadows.card,
  },
  refreshButtonDisabled: {
    opacity: 0.4,
  },
  refreshButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 14,
    letterSpacing: 0.2,
    color: colors.jade,
  },
  refreshMeta: {
    flex: 1,
    textAlign: 'right',
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.muted,
  },
  refreshSummary: {
    marginBottom: 10,
    fontFamily: fonts.ui,
    fontSize: 16,
    lineHeight: 18,
    color: colors.muted,
  },
  refreshErrorText: {
    marginBottom: 10,
    fontFamily: fonts.ui,
    fontSize: 16,
    lineHeight: 18,
    color: colors.ember,
  },
  addCardsPrimaryButton: {
    height: 52,
    borderRadius: radius.lg,
    backgroundColor: colors.jade,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    ...shadows.button,
  },
  addCardsPrimaryButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    color: colors.onJade,
  },
  addCardsPrimaryButtonArrow: {
    fontFamily: fonts.ui,
    fontSize: 18,
    color: colors.onJade,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 24,
  },
  actionButton: {
    flex: 1,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingVertical: 12,
    alignItems: 'center',
    ...shadows.card,
  },
  actionButtonText: {
    fontFamily: fonts.uiMedium,
    fontSize: 16,
    color: colors.ink,
  },
  deleteButton: {
    backgroundColor: colors.emberSoft,
  },
  deleteButtonText: {
    fontFamily: fonts.uiMedium,
    fontSize: 16,
    color: colors.ember,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  sectionMeta: {
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.muted,
  },
  actionErrorText: {
    marginBottom: 10,
    fontFamily: fonts.ui,
    fontSize: 16,
    lineHeight: 18,
    color: colors.ember,
  },
}));
