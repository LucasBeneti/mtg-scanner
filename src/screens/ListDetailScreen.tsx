import { useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { useAppT } from '../i18n/useAppT';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn } from 'react-native-reanimated';
import { CurrencyToggle } from '../components/CurrencyToggle';
import { PressableScale } from '../components/motion/PressableScale';
import { ThemedStatusBar } from '../components/ThemedStatusBar';
import { ConfirmDialog } from '../components/list/ConfirmDialog';
import { ListItemDetailModal } from '../components/list/ListItemDetailModal';
import { ListItemRow } from '../components/list/ListItemRow';
import { ListNameModal } from '../components/list/ListNameModal';
import { PriceOverrideModal } from '../components/list/PriceOverrideModal';
import { useLocale } from '../i18n/LocaleProvider';
import { useFxRate } from '../hooks/useFxRate';
import { useListDetail } from '../hooks/useListDetail';
import { useMoney } from '../hooks/useMoney';
import { track } from '../services/analytics';
import {
  clearItemPriceOverride,
  decrementItemQuantity,
  deleteList,
  incrementItemQuantity,
  removeListItem,
  renameList,
  setItemPriceOverride,
} from '../services/listsRepository';
import {
  refreshListPrices,
  type PriceRefreshResult,
} from '../services/priceRefresh';
import { makeStyles } from '../theme/makeStyles';
import { durations } from '../theme/motion';
import { useTheme } from '../theme/ThemeProvider';
import { fonts, radius } from '../theme/tokens';
import type { CardListItem } from '../types/list';
import { getRelativeUpdate } from '../utils/datetime';
import { getEffectiveUnitPriceSource } from '../utils/listPrice';
import { formatRateDate, formatRateMicros } from '../utils/money';
import type { Translate } from '../i18n/useAppT';

interface ListDetailScreenProps {
  listId: number | null;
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

export function ListDetailScreen({ listId }: ListDetailScreenProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const t = useAppT();
  const { locale } = useLocale();
  const { detail, isLoading, error, reload } = useListDetail(listId);
  const { format } = useMoney();
  const fx = useFxRate();
  const [isRenameOpen, setIsRenameOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [itemToRemove, setItemToRemove] = useState<CardListItem | null>(null);
  const [itemToEditPrice, setItemToEditPrice] = useState<CardListItem | null>(
    null,
  );
  const [itemToClearOverride, setItemToClearOverride] =
    useState<CardListItem | null>(null);
  const [detailItemId, setDetailItemId] = useState<number | null>(null);
  const [pendingItemId, setPendingItemId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshProgress, setRefreshProgress] = useState<{
    processed: number;
    total: number;
  } | null>(null);
  const [refreshResult, setRefreshResult] = useState<PriceRefreshResult | null>(
    null,
  );
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const { colors } = useTheme();
  const styles = useStyles();

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  };

  const handleIncrement = useCallback(
    async (itemId: number) => {
      if (pendingItemId != null) return;

      setPendingItemId(itemId);
      setActionError(null);

      try {
        await incrementItemQuantity(itemId);

        const item = detail?.items.find((candidate) => candidate.id === itemId);
        if (item) {
          track('list item quantity changed', {
            direction: 'increment',
            finish: item.finish,
            quantity_before: item.quantity,
          });
        }

        await reload();
      } catch (updateError) {
        console.warn('[lists] falha ao aumentar quantidade', updateError);
        setActionError(t('errors.updateQuantity'));
      } finally {
        setPendingItemId(null);
      }
    },
    [detail, pendingItemId, reload, t],
  );

  const handleDecrement = useCallback(
    async (itemId: number) => {
      if (pendingItemId != null) return;

      setPendingItemId(itemId);
      setActionError(null);

      try {
        await decrementItemQuantity(itemId);

        const item = detail?.items.find((candidate) => candidate.id === itemId);
        if (item) {
          track('list item quantity changed', {
            direction: 'decrement',
            finish: item.finish,
            quantity_before: item.quantity,
          });
        }

        await reload();
      } catch (updateError) {
        console.warn('[lists] falha ao diminuir quantidade', updateError);
        setActionError(t('errors.updateQuantity'));
      } finally {
        setPendingItemId(null);
      }
    },
    [detail, pendingItemId, reload, t],
  );

  const handleRemoveRequest = useCallback(
    (itemId: number) => {
      const item = detail?.items.find((candidate) => candidate.id === itemId);

      if (item) {
        setItemToRemove(item);
      }
    },
    [detail],
  );

  const handleEditPriceRequest = useCallback(
    (itemId: number) => {
      const item = detail?.items.find((candidate) => candidate.id === itemId);

      if (item) {
        setItemToEditPrice(item);
      }
    },
    [detail],
  );

  const handleOpenDetail = useCallback(
    (itemId: number) => {
      if (!detail) return;

      const item = detail.items.find((candidate) => candidate.id === itemId);

      if (!item) return;

      setDetailItemId(item.id);
      track('list item detail opened', {
        list_id: detail.id,
        finish: item.finish,
        quantity: item.quantity,
        price_source: getEffectiveUnitPriceSource(item),
      });
    },
    [detail],
  );

  const handleRefresh = async () => {
    if (!detail || isRefreshing || detail.items.length === 0) {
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
  };

  const detailItem =
    detailItemId == null
      ? null
      : (detail?.items.find((item) => item.id === detailItemId) ?? null);

  const countLabel =
    detail == null ? '' : t('lists.cardCount', { count: detail.cardCount });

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

  if (isLoading || error || detail == null) {
    return (
      <View style={styles.container}>
        <ThemedStatusBar />
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingTop: insets.top + 16,
              paddingBottom: insets.bottom + 32,
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <PressableScale
            style={styles.backButton}
            onPress={handleGoBack}
            accessibilityRole='button'
            accessibilityLabel={t('a11y.back')}
          >
            <Text style={styles.backButtonText}>{t('common.backChevron')}</Text>
          </PressableScale>

          {isLoading ? (
            <View style={styles.stateCard}>
              <ActivityIndicator size='small' color={colors.jade} />
              <Text style={styles.stateText}>{t('common.loadingList')}</Text>
            </View>
          ) : error ? (
            <View style={styles.stateCard}>
              <Text style={styles.errorText}>{error}</Text>
              <PressableScale
                style={styles.retryButton}
                onPress={() => void reload()}
                accessibilityRole='button'
              >
                <Text style={styles.retryButtonText}>{t('common.retry')}</Text>
              </PressableScale>
            </View>
          ) : (
            <View style={styles.stateCard}>
              <Text style={styles.emptyTitle}>
                {listId == null
                  ? t('lists.invalidTitle')
                  : t('lists.notFoundTitle')}
              </Text>
              <Text style={styles.emptyText}>
                {listId == null
                  ? t('lists.invalidText')
                  : t('lists.notFoundText')}
              </Text>
              <PressableScale
                style={styles.retryButton}
                onPress={handleGoBack}
                accessibilityRole='button'
              >
                <Text style={styles.retryButtonText}>{t('common.back')}</Text>
              </PressableScale>
            </View>
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ThemedStatusBar />

      <Animated.FlatList
        entering={FadeIn.duration(durations.base)}
        data={detail.items}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => (
          <ListItemRow
            item={item}
            isPending={pendingItemId === item.id}
            onIncrement={handleIncrement}
            onDecrement={handleDecrement}
            onRemove={handleRemoveRequest}
            onEditPrice={handleEditPriceRequest}
            onOpenDetail={handleOpenDetail}
          />
        )}
        ItemSeparatorComponent={() => <View style={styles.itemSeparator} />}
        ListHeaderComponent={
          <View>
            <PressableScale
              style={styles.backButton}
              onPress={handleGoBack}
              accessibilityRole='button'
              accessibilityLabel={t('a11y.back')}
            >
              <Text style={styles.backButtonText}>
                {t('common.backChevron')}
              </Text>
            </PressableScale>

            <Text style={styles.title}>{detail.name}</Text>
            <Text style={styles.subtitle}>{countLabel}</Text>

            <View style={styles.summaryCard}>
              <View style={styles.summaryTopRow}>
                <Text style={styles.summaryLabel}>
                  {t('lists.estimatedValue')}
                </Text>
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
                    <Text style={styles.rateRetryText}>
                      {t('common.retry')}
                    </Text>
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
              onPress={() => {
                track('scanner opened', {
                  source: 'list_detail',
                  list_id: detail.id,
                });
                router.push({
                  pathname: '/scan',
                  params: { listId: String(detail.id) },
                });
              }}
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
                onPress={() => setIsRenameOpen(true)}
                accessibilityRole='button'
              >
                <Text style={styles.actionButtonText}>
                  {t('common.rename')}
                </Text>
              </Pressable>

              <Pressable
                style={[styles.actionButton, styles.deleteButton]}
                onPress={() => setIsDeleteOpen(true)}
                accessibilityRole='button'
              >
                <Text style={styles.deleteButtonText}>
                  {t('lists.deleteList')}
                </Text>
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
        }
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>{t('lists.emptyItemsTitle')}</Text>
            <Text style={styles.emptyText}>{t('lists.emptyItemsText')}</Text>
          </View>
        }
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 32,
          },
        ]}
        showsVerticalScrollIndicator={false}
      />

      {isRenameOpen && detail ? (
        <ListNameModal
          title={t('lists.renameList')}
          confirmLabel={t('common.save')}
          initialValue={detail.name}
          onClose={() => setIsRenameOpen(false)}
          onSubmit={async (name) => {
            await renameList(detail.id, name);
            track('list renamed', { list_id: detail.id });
            setIsRenameOpen(false);
            await reload();
          }}
        />
      ) : null}

      {isDeleteOpen && detail ? (
        <ConfirmDialog
          title={t('lists.deleteList')}
          message={t('lists.deleteConfirm', {
            name: detail.name,
            count: detail.cardCount,
          })}
          confirmLabel={t('common.delete')}
          destructive
          onCancel={() => setIsDeleteOpen(false)}
          onConfirm={async () => {
            await deleteList(detail.id);
            track('list deleted', {
              list_id: detail.id,
              card_count: detail.cardCount,
              age_days: Math.max(
                0,
                Math.floor((Date.now() - detail.createdAt) / 86_400_000),
              ),
            });
            handleGoBack();
          }}
        />
      ) : null}

      {itemToRemove ? (
        <ConfirmDialog
          title={t('lists.removeCardTitle')}
          message={t('lists.removeCardConfirm', {
            count: itemToRemove.quantity,
            copies: t('lists.copies', { count: itemToRemove.quantity }),
            name:
              itemToRemove.snapshot.printedName ?? itemToRemove.snapshot.name,
          })}
          confirmLabel={t('common.remove')}
          destructive
          onCancel={() => setItemToRemove(null)}
          onConfirm={async () => {
            await removeListItem(itemToRemove.id);
            track('list item removed', {
              finish: itemToRemove.finish,
              quantity: itemToRemove.quantity,
            });
            setItemToRemove(null);
            setActionError(null);
            await reload();
          }}
        />
      ) : null}

      {itemToEditPrice ? (
        <PriceOverrideModal
          item={itemToEditPrice}
          onClose={() => setItemToEditPrice(null)}
          onRequestRemove={() => {
            setItemToClearOverride(itemToEditPrice);
            setItemToEditPrice(null);
          }}
          onSubmit={async (priceUsdCents, note) => {
            const previousPrice =
              itemToEditPrice.currentPriceUsdCents ??
              itemToEditPrice.entryPriceUsdCents;

            await setItemPriceOverride({
              itemId: itemToEditPrice.id,
              priceUsdCents,
              note,
              now: Date.now(),
            });

            track('list item price overridden', {
              list_id: detail.id,
              finish: itemToEditPrice.finish,
              had_override: itemToEditPrice.priceOverrideUsdCents != null,
              has_note: note != null,
              price_delta_cents:
                previousPrice == null ? null : priceUsdCents - previousPrice,
            });

            setItemToEditPrice(null);
            setActionError(null);
            await reload();
          }}
        />
      ) : null}

      {itemToClearOverride ? (
        <ConfirmDialog
          title={t('priceOverride.removeTitle')}
          message={t('priceOverride.removeConfirm', {
            count: itemToClearOverride.quantity,
            copies: t('lists.copies', { count: itemToClearOverride.quantity }),
            name:
              itemToClearOverride.snapshot.printedName ??
              itemToClearOverride.snapshot.name,
          })}
          confirmLabel={t('common.remove')}
          destructive
          onCancel={() => setItemToClearOverride(null)}
          onConfirm={async () => {
            await clearItemPriceOverride(itemToClearOverride.id);

            track('list item price override cleared', {
              list_id: detail.id,
              finish: itemToClearOverride.finish,
            });

            setItemToClearOverride(null);
            setActionError(null);
            await reload();
          }}
        />
      ) : null}

      {detailItem ? (
        <ListItemDetailModal
          key={detailItem.id}
          item={detailItem}
          onClose={() => setDetailItemId(null)}
          onEditPrice={() => {
            setItemToEditPrice(detailItem);
            setDetailItemId(null);
          }}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadows }) => ({
  container: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 24,
  },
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
  stateCard: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    padding: 20,
    alignItems: 'center',
    gap: 12,
    ...shadows.card,
  },
  stateText: {
    fontFamily: fonts.ui,
    fontSize: 14,
    color: colors.muted,
  },
  errorText: {
    fontFamily: fonts.ui,
    fontSize: 14,
    lineHeight: 19,
    textAlign: 'center',
    color: colors.ember,
  },
  retryButton: {
    borderRadius: radius.sm,
    backgroundColor: colors.jadeSoft,
    paddingHorizontal: 14,
    paddingVertical: 9,
    marginTop: 4,
  },
  retryButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    color: colors.jade,
  },
  itemSeparator: {
    height: 10,
  },
  emptyCard: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    padding: 20,
    ...shadows.card,
  },
  emptyTitle: {
    fontFamily: fonts.display,
    fontSize: 17,
    textAlign: 'center',
    color: colors.ink,
  },
  emptyText: {
    marginTop: 6,
    fontFamily: fonts.ui,
    fontSize: 16,
    lineHeight: 20,
    textAlign: 'center',
    color: colors.muted,
  },
}));
