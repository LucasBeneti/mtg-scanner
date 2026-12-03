import { useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { useAppT } from '../i18n/useAppT';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn } from 'react-native-reanimated';
import { PressableScale } from '../components/motion/PressableScale';
import { ThemedStatusBar } from '../components/ThemedStatusBar';
import { ListHeader } from '../components/list/ListHeader';
import { ListModals, type ListModal } from '../components/list/ListModals';
import { ListItemRow } from '../components/list/ListItemRow';
import { useListDetail } from '../hooks/useListDetail';
import { deleteCachedListDetail } from '../services/listDetailCache';
import { deleteCachedListSummary } from '../services/listSummaryCache';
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
import { makeStyles } from '../theme/makeStyles';
import { durations } from '../theme/motion';
import { useTheme } from '../theme/ThemeProvider';
import { fonts, radius } from '../theme/tokens';
import type { CardListItem } from '../types/list';
import { getEffectiveUnitPriceSource } from '../utils/listPrice';

interface ListDetailScreenProps {
  listId: number | null;
}

/** Separador fixo em nível de módulo: identidade de componente estável. */
const ITEM_SEPARATOR_STYLE = { height: 10 };

const ItemSeparator = () => <View style={ITEM_SEPARATOR_STYLE} />;

export function ListDetailScreen({ listId }: ListDetailScreenProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const t = useAppT();
  const { detail, isLoading, error, reload, patchItemQuantity } =
    useListDetail(listId);
  const [modal, setModal] = useState<ListModal>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { colors } = useTheme();
  const styles = useStyles();

  const handleGoBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  }, [router]);

  /**
   * Atualização otimista: o patch local aparece na hora e a escrita no
   * SQLite roda em paralelo. Em falha, o reload completa reverte o estado
   * (self-healing) e o erro aparece no header.
   */
  const handleIncrement = useCallback(
    async (item: CardListItem) => {
      patchItemQuantity(item.id, item.quantity + 1);
      setActionError(null);

      try {
        const nextQuantity = await incrementItemQuantity(item.id);

        // Dois toques no mesmo frame compartilham o item "stale" e ambos
        // os patches otimistas caem no mesmo valor; o retorno da mutation
        // reconcilia o estado com o banco (q+1, depois q+2).
        patchItemQuantity(item.id, nextQuantity);

        track('list item quantity changed', {
          direction: 'increment',
          finish: item.finish,
          quantity_before: item.quantity,
        });
      } catch (updateError) {
        console.warn('[lists] falha ao aumentar quantidade', updateError);
        setActionError(t('errors.updateQuantity'));
        await reload();
      }
    },
    [patchItemQuantity, reload, t],
  );

  const handleDecrement = useCallback(
    async (item: CardListItem) => {
      if (item.quantity <= 1) return;

      patchItemQuantity(item.id, item.quantity - 1);
      setActionError(null);

      try {
        const nextQuantity = await decrementItemQuantity(item.id);

        patchItemQuantity(item.id, nextQuantity);

        track('list item quantity changed', {
          direction: 'decrement',
          finish: item.finish,
          quantity_before: item.quantity,
        });
      } catch (updateError) {
        console.warn('[lists] falha ao diminuir quantidade', updateError);
        setActionError(t('errors.updateQuantity'));
        await reload();
      }
    },
    [patchItemQuantity, reload, t],
  );

  // Callbacks estáveis: a linha repassa o item, então nada aqui depende
  // de `detail` e o React.memo da ListItemRow funciona de verdade.
  const handleRemoveRequest = useCallback((item: CardListItem) => {
    setModal({ kind: 'removeItem', item });
  }, []);

  const handleOpenDetail = useCallback((item: CardListItem) => {
    setModal({ kind: 'detail', itemId: item.id });

    track('list item detail opened', {
      list_id: item.listId,
      finish: item.finish,
      quantity: item.quantity,
      price_source: getEffectiveUnitPriceSource(item),
    });
  }, []);

  const handleOpenRename = useCallback(() => {
    setModal({ kind: 'rename' });
  }, []);

  const handleOpenDelete = useCallback(() => {
    setModal({ kind: 'delete' });
  }, []);

  const closeModal = useCallback(() => {
    setModal(null);
  }, []);

  const handleEditPriceRequest = useCallback((item: CardListItem) => {
    setModal({ kind: 'editPrice', item });
  }, []);

  const handleRequestClearOverride = useCallback((item: CardListItem) => {
    setModal({ kind: 'clearOverride', item });
  }, []);

  const handleAddCards = useCallback(() => {
    if (!detail) return;

    track('scanner opened', {
      source: 'list_detail',
      list_id: detail.id,
    });
    router.push({
      pathname: '/scan',
      params: { listId: String(detail.id) },
    });
  }, [detail, router]);

  const handleRenameSubmit = useCallback(
    async (name: string) => {
      if (!detail) return;

      await renameList(detail.id, name);
      track('list renamed', { list_id: detail.id });
      setModal(null);
      await reload();
    },
    [detail, reload],
  );

  const handleDeleteConfirm = useCallback(async () => {
    if (!detail) return;

    await deleteList(detail.id);
    deleteCachedListDetail(detail.id);
    deleteCachedListSummary(detail.id);
    track('list deleted', {
      list_id: detail.id,
      card_count: detail.cardCount,
      age_days: Math.max(
        0,
        Math.floor((Date.now() - detail.createdAt) / 86_400_000),
      ),
    });
    handleGoBack();
  }, [detail, handleGoBack]);

  const handleRemoveConfirm = useCallback(
    async (item: CardListItem) => {
      await removeListItem(item.id);
      track('list item removed', {
        finish: item.finish,
        quantity: item.quantity,
      });
      setModal(null);
      setActionError(null);
      await reload();
    },
    [reload],
  );

  const handleEditPriceSubmit = useCallback(
    async (item: CardListItem, priceUsdCents: number, note: string | null) => {
      const previousPrice =
        item.currentPriceUsdCents ?? item.entryPriceUsdCents;

      await setItemPriceOverride({
        itemId: item.id,
        priceUsdCents,
        note,
        now: Date.now(),
      });

      track('list item price overridden', {
        list_id: item.listId,
        finish: item.finish,
        had_override: item.priceOverrideUsdCents != null,
        has_note: note != null,
        price_delta_cents:
          previousPrice == null ? null : priceUsdCents - previousPrice,
      });

      setModal(null);
      setActionError(null);
      await reload();
    },
    [reload],
  );

  const handleClearOverrideConfirm = useCallback(
    async (item: CardListItem) => {
      await clearItemPriceOverride(item.id);

      track('list item price override cleared', {
        list_id: item.listId,
        finish: item.finish,
      });

      setModal(null);
      setActionError(null);
      await reload();
    },
    [reload],
  );

  const contentContainerStyle = useMemo(
    () => [
      styles.content,
      {
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 32,
      },
    ],
    [styles, insets.top, insets.bottom],
  );

  if (isLoading || error || detail == null) {
    return (
      <View style={styles.container}>
        <ThemedStatusBar />
        <ScrollView
          contentContainerStyle={contentContainerStyle}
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
            onIncrement={handleIncrement}
            onDecrement={handleDecrement}
            onRemove={handleRemoveRequest}
            onOpenDetail={handleOpenDetail}
          />
        )}
        ItemSeparatorComponent={ItemSeparator}
        ListHeaderComponent={
          <ListHeader
            detail={detail}
            reload={reload}
            actionError={actionError}
            onBack={handleGoBack}
            onRename={handleOpenRename}
            onDelete={handleOpenDelete}
            onAddCards={handleAddCards}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>
              {t('lists.emptyItemsTitle')}
            </Text>
            <Text style={styles.emptyText}>{t('lists.emptyItemsText')}</Text>
          </View>
        }
        contentContainerStyle={contentContainerStyle}
        showsVerticalScrollIndicator={false}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
      />

      {modal ? (
        <ListModals
          modal={modal}
          detail={detail}
          onClose={closeModal}
          onRenameSubmit={handleRenameSubmit}
          onDeleteConfirm={handleDeleteConfirm}
          onRemoveConfirm={handleRemoveConfirm}
          onEditPriceRequest={handleEditPriceRequest}
          onEditPriceSubmit={handleEditPriceSubmit}
          onRequestClearOverride={handleRequestClearOverride}
          onClearOverrideConfirm={handleClearOverrideConfirm}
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
