import { useRouter } from 'expo-router';
import React from 'react';
import { useAppT } from '../i18n/useAppT';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedStatusBar } from '../components/ThemedStatusBar';
import { useLocale } from '../i18n/LocaleProvider';
import { track } from '../services/analytics';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import { fonts, radius } from '../theme/tokens';
import type { ThemeMode } from '../theme/tokens';
import type { AppLocale } from '../i18n';

const MODES: { value: ThemeMode }[] = [
  { value: 'light' },
  { value: 'dark' },
];

type LanguageOption = AppLocale | null;

const LANGUAGE_OPTIONS: { value: LanguageOption; label: string }[] = [
  { value: null, label: 'system' },
  { value: 'pt-BR', label: 'Português (BR)' },
  { value: 'en-US', label: 'English' },
];

export function PreferencesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const t = useAppT();
  const { mode, setMode } = useTheme();
  const { override, setOverride } = useLocale();
  const styles = useStyles();

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  };

  const selectMode = (next: ThemeMode) => {
    if (next === mode) return;

    track('theme changed', { mode: next });
    setMode(next);
  };

  const selectLanguage = (next: LanguageOption, label: string) => {
    if (next === override) return;

    track('locale changed', { locale: next ?? 'system' });
    setOverride(next);
  };

  const previewValue = t('preferences.previewMeta', {
    count: 112,
    value: 'US$ 1.284,50',
  });

  return (
    <View style={styles.container}>
      <ThemedStatusBar />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 40,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          style={styles.backButton}
          onPress={handleGoBack}
          accessibilityRole='button'
          accessibilityLabel={t('a11y.back')}
        >
          <Text style={styles.backButtonText}>{t('common.backArrow')}</Text>
        </Pressable>

        <Text style={styles.title} accessibilityRole='header'>
          {t('preferences.title')}
        </Text>
        <Text style={styles.intro}>{t('preferences.intro')}</Text>

        <Text style={styles.sectionLabel} accessibilityRole='header'>
          {t('preferences.language')}
        </Text>

        <View
          style={styles.segmented}
          accessibilityRole='radiogroup'
          accessibilityLabel={t('a11y.languageGroup')}
        >
          {LANGUAGE_OPTIONS.map((option) => {
            const isActive = option.value === override;
            const label =
              option.label === 'system'
                ? t('preferences.systemOption')
                : option.label;

            return (
              <Pressable
                key={option.label}
                style={[styles.segment, isActive && styles.segmentActive]}
                onPress={() => selectLanguage(option.value, option.label)}
                accessibilityRole='radio'
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={label}
              >
                <Text
                  style={[
                    styles.segmentText,
                    isActive && styles.segmentTextActive,
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.sectionLabel} accessibilityRole='header'>
          {t('preferences.appearance')}
        </Text>

        <View
          style={styles.segmented}
          accessibilityRole='radiogroup'
          accessibilityLabel={t('a11y.appearanceGroup')}
        >
          {MODES.map((option) => {
            const isActive = option.value === mode;
            const label = t(
              option.value === 'light'
                ? 'preferences.light'
                : 'preferences.dark',
            );
            const a11yMode = label.toLowerCase();

            return (
              <Pressable
                key={option.value}
                style={[styles.segment, isActive && styles.segmentActive]}
                onPress={() => selectMode(option.value)}
                accessibilityRole='radio'
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={t('a11y.theme', { mode: a11yMode })}
              >
                <Text
                  style={[
                    styles.segmentText,
                    isActive && styles.segmentTextActive,
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.previewCard}>
          <Text style={styles.previewLabel}>{t('preferences.preview')}</Text>
          <Text style={styles.previewName}>Commander — Atraxa</Text>
          <Text style={styles.previewMeta}>{previewValue}</Text>
        </View>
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
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 9,
    marginBottom: 24,
    ...shadows.card,
  },
  backButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 10,
    letterSpacing: 0.3,
    color: colors.ink,
  },
  title: {
    fontFamily: fonts.displayBold,
    fontSize: 34,
    lineHeight: 39,
    letterSpacing: -0.6,
    color: colors.ink,
  },
  intro: {
    marginTop: 12,
    fontFamily: fonts.ui,
    fontSize: 13,
    lineHeight: 21,
    color: colors.muted,
  },
  sectionLabel: {
    marginTop: 34,
    marginBottom: 12,
    fontFamily: fonts.uiBold,
    fontSize: 10,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: radius.pill,
    backgroundColor: colors.ash,
    padding: 3,
    gap: 2,
  },
  segment: {
    flex: 1,
    borderRadius: radius.pill,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: colors.jade,
    ...shadows.card,
  },
  segmentText: {
    fontFamily: fonts.uiBold,
    fontSize: 11,
    letterSpacing: 0.4,
    color: colors.muted,
  },
  segmentTextActive: {
    color: colors.onJade,
  },
  previewCard: {
    marginTop: 24,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    padding: 16,
    ...shadows.raised,
  },
  previewLabel: {
    fontFamily: fonts.uiBold,
    fontSize: 9,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  previewName: {
    marginTop: 8,
    fontFamily: fonts.display,
    fontSize: 18,
    lineHeight: 23,
    color: colors.ink,
  },
  previewMeta: {
    marginTop: 4,
    fontFamily: fonts.ui,
    fontSize: 11,
    color: colors.muted,
  },
  previewValue: {
    fontFamily: fonts.uiMedium,
    color: colors.brass,
    fontVariant: ['tabular-nums'],
  },
}));
