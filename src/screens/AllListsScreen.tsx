import { useRouter } from 'expo-router';
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ListPreviewCard } from '../components/list/ListPreviewCard';
import { ThemedStatusBar } from '../components/ThemedStatusBar';
import { useListSummaries } from '../hooks/useListSummaries';
import { track } from '../services/analytics';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import { fonts, radius } from '../theme/tokens';
import type { ListSummary } from '../types/list';

export function AllListsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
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
        <Pressable
          style={styles.backButton}
          onPress={handleGoBack}
          accessibilityRole='button'
          accessibilityLabel='Voltar para a tela inicial'
        >
          <Text style={styles.backButtonText}>← Início</Text>
        </Pressable>

        <Text style={styles.title}>Todas as listas</Text>
        <Text style={styles.subtitle}>
          {summaries.length === 1
            ? '1 lista salva neste aparelho'
            : `${summaries.length} listas salvas neste aparelho`}
        </Text>

        {isLoading ? (
          <View style={styles.stateCard}>
            <ActivityIndicator size='small' color={colors.jade} />
            <Text style={styles.stateText}>Carregando listas...</Text>
          </View>
        ) : error ? (
          <View style={styles.stateCard}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable
              style={styles.retryButton}
              onPress={() => void reload()}
              accessibilityRole='button'
            >
              <Text style={styles.retryButtonText}>Tentar novamente</Text>
            </Pressable>
          </View>
        ) : summaries.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Nenhuma lista ainda</Text>
            <Text style={styles.emptyText}>
              Volte para a Home para criar sua primeira lista.
            </Text>
          </View>
        ) : (
          <View style={styles.listStack}>
            {summaries.map((summary, index) => (
              <ListPreviewCard
                key={summary.id}
                index={index}
                summary={summary}
                onPress={() => openList(summary)}
              />
            ))}
          </View>
        )}
      </ScrollView>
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
    fontSize: 10,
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
    fontSize: 12,
    color: colors.muted,
  },
  listStack: {
    gap: 8,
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
    fontSize: 13,
    color: colors.muted,
  },
  errorText: {
    fontFamily: fonts.ui,
    fontSize: 13,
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
    fontSize: 12,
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
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
  },
}));
