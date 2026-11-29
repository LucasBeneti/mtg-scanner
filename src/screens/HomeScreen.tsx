import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ListNameModal } from '../components/list/ListNameModal';
import { ThemedStatusBar } from '../components/ThemedStatusBar';
import { ListPreviewCard } from '../components/list/ListPreviewCard';
import { useListSummaries } from '../hooks/useListSummaries';
import { track } from '../services/analytics';
import { createList } from '../services/listsRepository';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import { fonts, radius } from '../theme/tokens';
import type { ListSummary } from '../types/list';

export function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { summaries, isLoading, error, reload } = useListSummaries(3);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const { colors } = useTheme();
  const styles = useStyles();

  const openList = (summary: ListSummary) => {
    track('list opened', {
      list_id: summary.id,
      source: 'home',
      card_count: summary.cardCount,
      estimated_value_usd_cents: summary.estimatedValueUsdCents,
    });

    router.push({
      pathname: '/lists/[id]',
      params: { id: String(summary.id) },
    });
  };

  const openScanner = () => {
    track('scanner opened', { source: 'home_secondary', list_id: null });
    router.push('/scan');
  };

  const openScannerForList = (listId: number) => {
    router.push({
      pathname: '/scan',
      params: { listId: String(listId) },
    });
  };

  const openPreferences = () => {
    track('preferences opened', { source: 'home_header' });
    router.push('/preferences');
  };

  const openAbout = () => {
    track('about opened', { source: 'home_footer' });
    router.push('/about');
  };

  const handleCreateList = async (name: string) => {
    const list = await createList(name);
    track('list created');
    track('scanner opened', { source: 'home_primary', list_id: list.id });
    setIsCreateModalOpen(false);
    openScannerForList(list.id);
  };

  return (
    <View style={styles.container}>
      <ThemedStatusBar />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + 24,
            paddingBottom: insets.bottom + 32,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <View style={styles.seal}>
              <Text style={styles.sealText}>M</Text>
            </View>
            <Text style={styles.brandText}>MTG SCANNER</Text>
            <Pressable
              style={styles.brandActionButton}
              onPress={openPreferences}
              hitSlop={8}
              accessibilityRole='button'
              accessibilityLabel='Abrir preferências'
            >
              <Text style={styles.brandAction}>AJUSTES</Text>
            </Pressable>
          </View>

          <Text style={styles.title}>Minhas{'\n'}listas</Text>
          <Text style={styles.subtitle}>
            Organize as cartas que você já escaneou e acompanhe o valor da sua
            coleção.
          </Text>
        </View>

        <View style={styles.actions}>
          <Pressable
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.primaryButtonPressed,
            ]}
            onPress={() => setIsCreateModalOpen(true)}
            accessibilityRole='button'
            accessibilityLabel='Criar nova lista'
          >
            <Text style={styles.primaryButtonText}>Nova lista</Text>
            <Text style={styles.primaryButtonArrow}>→</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.secondaryButton,
              pressed && styles.secondaryButtonPressed,
            ]}
            onPress={openScanner}
            accessibilityRole='button'
            accessibilityLabel='Escanear cartas sem uma lista'
          >
            <View style={styles.secondaryInfo}>
              <Text style={styles.secondaryButtonText}>Escanear agora</Text>
              <Text style={styles.secondaryButtonHint}>
                Consulta rápida, sem lista
              </Text>
            </View>
            <Text style={styles.secondaryArrow}>→</Text>
          </Pressable>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Listas recentes</Text>
          {summaries.length > 0 ? (
            <Pressable
              onPress={() => router.push('/lists')}
              accessibilityRole='button'
              accessibilityLabel='Ver todas as listas'
              hitSlop={8}
            >
              <Text style={styles.sectionLink}>VER TODAS</Text>
            </Pressable>
          ) : null}
        </View>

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
              Crie sua primeira lista para organizar as cartas que você
              escanear.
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

        <View style={styles.footer}>
          <Pressable
            style={styles.footerRow}
            onPress={openAbout}
            accessibilityRole='button'
            accessibilityLabel='Sobre o app, como funciona, FAQ e créditos'
          >
            <View style={styles.footerInfo}>
              <Text style={styles.footerTitle}>Sobre o app</Text>
              <Text style={styles.footerHint}>
                Como funciona, FAQ e créditos
              </Text>
            </View>
            <Text style={styles.footerArrow}>→</Text>
          </Pressable>
        </View>
      </ScrollView>

      {isCreateModalOpen ? (
        <ListNameModal
          title='Nova lista'
          confirmLabel='Criar'
          onClose={() => setIsCreateModalOpen(false)}
          onSubmit={handleCreateList}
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
  header: {
    marginBottom: 4,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  seal: {
    width: 22,
    height: 22,
    borderRadius: 7,
    backgroundColor: colors.jade,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.jade,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 2,
  },
  sealText: {
    fontFamily: fonts.displayBold,
    fontSize: 12,
    lineHeight: 16,
    color: colors.onJade,
  },
  brandText: {
    fontFamily: fonts.uiBold,
    fontSize: 10,
    letterSpacing: 1.6,
    color: colors.ink,
  },
  brandActionButton: {
    marginLeft: 'auto',
  },
  brandAction: {
    fontFamily: fonts.uiBold,
    fontSize: 9,
    letterSpacing: 1.1,
    color: colors.jade,
  },
  title: {
    marginTop: 34,
    fontFamily: fonts.displayBold,
    fontSize: 44,
    lineHeight: 48,
    letterSpacing: -0.8,
    color: colors.ink,
  },
  subtitle: {
    marginTop: 14,
    maxWidth: 300,
    fontFamily: fonts.ui,
    fontSize: 13,
    lineHeight: 21,
    color: colors.muted,
  },
  actions: {
    marginTop: 28,
    gap: 12,
  },
  primaryButton: {
    height: 56,
    borderRadius: radius.lg,
    backgroundColor: colors.jade,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...shadows.button,
  },
  primaryButtonPressed: {
    backgroundColor: colors.jadePressed,
  },
  primaryButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 14,
    letterSpacing: 0.2,
    color: colors.onJade,
  },
  primaryButtonArrow: {
    fontFamily: fonts.ui,
    fontSize: 18,
    color: colors.onJade,
  },
  secondaryButton: {
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    paddingHorizontal: 18,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    ...shadows.card,
  },
  secondaryButtonPressed: {
    opacity: 0.88,
  },
  secondaryInfo: {
    flex: 1,
  },
  secondaryButtonText: {
    fontFamily: fonts.uiMedium,
    fontSize: 14,
    color: colors.ink,
  },
  secondaryButtonHint: {
    marginTop: 3,
    fontFamily: fonts.ui,
    fontSize: 11,
    color: colors.muted,
  },
  secondaryArrow: {
    fontFamily: fonts.ui,
    fontSize: 17,
    color: colors.jade,
  },
  sectionHeader: {
    marginTop: 32,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontFamily: fonts.uiBold,
    fontSize: 10,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  sectionLink: {
    fontFamily: fonts.uiBold,
    fontSize: 10,
    letterSpacing: 0.6,
    color: colors.jade,
  },
  listStack: {
    gap: 10,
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
  footer: {
    marginTop: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  footerRow: {
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  footerInfo: {
    flex: 1,
  },
  footerTitle: {
    fontFamily: fonts.uiMedium,
    fontSize: 11.5,
    color: colors.ink,
  },
  footerHint: {
    marginTop: 3,
    fontFamily: fonts.ui,
    fontSize: 10.5,
    color: colors.muted,
  },
  footerArrow: {
    fontFamily: fonts.ui,
    fontSize: 16,
    color: colors.jade,
  },
}));
