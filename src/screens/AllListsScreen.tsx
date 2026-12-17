import { useRouter } from 'expo-router';
import { ActivityIndicator, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn } from 'react-native-reanimated';
import { ListPreviewCard } from '../components/list/ListPreviewCard';
import { PressableScale } from '../components/motion/PressableScale';
import { ThemedStatusBar } from '../components/ThemedStatusBar';
import { useListSummaries } from '../hooks/useListSummaries';
import { useAppT } from '../i18n/useAppT';
import { track } from '../services/analytics';
import { makeStyles } from '../theme/makeStyles';
import { durations } from '../theme/motion';
import { useTheme } from '../theme/ThemeProvider';
import { fonts, radius } from '../theme/tokens';
import type { ListSummary } from '../types/list';

const ITEM_SEPARATOR_STYLE = { height: 8 };

const ItemSeparator = () => <View style={ITEM_SEPARATOR_STYLE} />;

export function AllListsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const t = useAppT();
  const { summaries, isLoading, error, reload } = useListSummaries();
  const { colors } = useTheme();
  const styles = useStyles();

  const openList = (summary: ListSummary) => {
    track('list opened', {
      list_id: summary.id,
      source: 'all_lists',
      card_count: summary.cardCount,
      estimated_value_usd_cents: summary.estimatedValueUsdCents,
    });

    router.push({
      pathname: '/lists/[id]',
      params: { id: String(summary.id) },
    });
  };

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  };

  const showList = !isLoading && !error && summaries.length > 0;

  return (
    <View style={styles.container}>
      <ThemedStatusBar />

      <Animated.FlatList
        entering={FadeIn.duration(durations.base)}
        data={showList ? summaries : []}
        keyExtractor={(item: ListSummary) => String(item.id)}
        renderItem={({ item, index }) => (
          <ListPreviewCard
            index={index}
            summary={item}
            onPress={() => openList(item)}
          />
        )}
        ItemSeparatorComponent={ItemSeparator}
        ListHeaderComponent={
          <View>
            <PressableScale
              style={styles.backButton}
              onPress={handleGoBack}
              accessibilityRole='button'
              accessibilityLabel={t('a11y.backToHome')}
            >
              <Text style={styles.backButtonText}>{t('common.homeArrow')}</Text>
            </PressableScale>

            <Text style={styles.title}>{t('lists.allTitle')}</Text>
            <Text style={styles.subtitle}>
              {t('lists.allSubtitle', { count: summaries.length })}
            </Text>

            {isLoading ? (
              <View style={styles.stateCard}>
                <ActivityIndicator size='small' color={colors.jade} />
                <Text style={styles.stateText}>{t('common.loadingLists')}</Text>
              </View>
            ) : error ? (
              <View style={styles.stateCard}>
                <Text style={styles.errorText}>{error}</Text>
                <PressableScale
                  style={styles.retryButton}
                  onPress={() => void reload()}
                  accessibilityRole='button'
                >
                  <Text style={styles.retryButtonText}>
                    {t('common.retry')}
                  </Text>
                </PressableScale>
              </View>
            ) : summaries.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>{t('lists.emptyTitle')}</Text>
                <Text style={styles.emptyText}>{t('lists.emptyText')}</Text>
              </View>
            ) : null}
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
        initialNumToRender={8}
        maxToRenderPerBatch={8}
      />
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
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 9,
    ...shadows.card,
  },
  backButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 16,
    letterSpacing: 0.3,
    color: colors.ink,
  },
  title: {
    marginTop: 26,
    fontFamily: fonts.display,
    fontSize: 32,
    lineHeight: 37,
    letterSpacing: -0.6,
    color: colors.ink,
  },
  subtitle: {
    marginTop: 8,
    marginBottom: 20,
    fontFamily: fonts.ui,
    fontSize: 16,
    color: colors.muted,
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
    color: colors.ember,
    textAlign: 'center',
  },
  retryButton: {
    borderRadius: radius.sm,
    backgroundColor: colors.jadeSoft,
    paddingHorizontal: 14,
    paddingVertical: 9,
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
    color: colors.ink,
  },
  emptyText: {
    marginTop: 6,
    fontFamily: fonts.ui,
    fontSize: 16,
    lineHeight: 20,
    color: colors.muted,
  },
}));
