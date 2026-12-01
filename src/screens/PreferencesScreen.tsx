import { useRouter } from 'expo-router';
import React from 'react';
import { useAppT } from '../i18n/useAppT';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated from 'react-native-reanimated';
import { ThemedStatusBar } from '../components/ThemedStatusBar';
import { PressableScale } from '../components/motion/PressableScale';
import { useSegmentedThumb } from '../components/motion/useSegmentedThumb';
import { useHaptics } from '../hooks/useHaptics';
import { useLocale } from '../i18n/LocaleProvider';
import { track } from '../services/analytics';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import { fonts, radius } from '../theme/tokens';
import type { ThemeMode } from '../theme/tokens';
import type { AppLocale } from '../i18n';

interface SegmentedOption<T> {
  value: T;
  label: string;
  a11yLabel?: string;
}

interface SegmentedControlProps<T> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  groupLabel: string;
}

function SegmentedControl<T>({
  options,
  value,
  onChange,
  groupLabel,
}: SegmentedControlProps<T>) {
  const haptics = useHaptics();
  const styles = useStyles();
  const activeIndex = options.findIndex((option) => option.value === value);
  const thumb = useSegmentedThumb(
    activeIndex < 0 ? 0 : activeIndex,
    options.length,
  );

  return (
    <View
      style={styles.segmented}
      accessibilityRole='radiogroup'
      accessibilityLabel={groupLabel}
      onLayout={thumb.onLayout}
    >
      <Animated.View
        pointerEvents='none'
        style={[styles.thumb, { width: thumb.thumbWidth }, thumb.thumbStyle]}
      />
      {options.map((option) => {
        const isActive = option.value === value;

        return (
          <PressableScale
            key={option.label}
            wrapperStyle={styles.segmentWrapper}
            style={styles.segment}
            onPress={() => {
              if (!isActive) {
                haptics.selection();
              }
              onChange(option.value);
            }}
            accessibilityRole='radio'
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={option.a11yLabel ?? option.label}
          >
            <Text
              style={[styles.segmentText, isActive && styles.segmentTextActive]}
            >
              {option.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

type LanguageOption = AppLocale | null;

export function PreferencesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const t = useAppT();
  const { mode, setMode } = useTheme();
  const { override, setOverride } = useLocale();
  const haptics = useHaptics();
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

  const selectLanguage = (next: LanguageOption) => {
    if (next === override) return;

    track('locale changed', { locale: next ?? 'system' });
    setOverride(next);
  };

  const selectHaptics = (next: boolean) => {
    if (next === haptics.hapticsEnabled) return;

    track('haptics changed', { enabled: next });
    haptics.setHapticsEnabled(next);
    if (next) {
      haptics.selection();
    }
  };

  const modeOptions: SegmentedOption<ThemeMode>[] = [
    {
      value: 'light',
      label: t('preferences.light'),
      a11yLabel: t('a11y.theme', { mode: 'light' }),
    },
    {
      value: 'dark',
      label: t('preferences.dark'),
      a11yLabel: t('a11y.theme', { mode: 'dark' }),
    },
  ];

  const languageOptions: SegmentedOption<LanguageOption>[] = [
    {
      value: null,
      label: t('preferences.systemOption'),
      a11yLabel: t('preferences.systemOption'),
    },
    { value: 'pt-BR', label: 'Português (BR)' },
    { value: 'en-US', label: 'English' },
  ];

  const hapticsOptions: SegmentedOption<boolean>[] = [
    {
      value: true,
      label: t('preferences.on'),
      a11yLabel: t('a11y.hapticsOn'),
    },
    {
      value: false,
      label: t('preferences.off'),
      a11yLabel: t('a11y.hapticsOff'),
    },
  ];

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
        <SegmentedControl
          options={languageOptions}
          value={override}
          onChange={selectLanguage}
          groupLabel={t('a11y.languageGroup')}
        />

        <Text style={styles.sectionLabel} accessibilityRole='header'>
          {t('preferences.appearance')}
        </Text>
        <SegmentedControl
          options={modeOptions}
          value={mode}
          onChange={selectMode}
          groupLabel={t('a11y.appearanceGroup')}
        />

        <Text style={styles.sectionLabel} accessibilityRole='header'>
          {t('preferences.haptics')}
        </Text>
        <SegmentedControl
          options={hapticsOptions}
          value={haptics.hapticsEnabled}
          onChange={selectHaptics}
          groupLabel={t('a11y.hapticsGroup')}
        />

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
    fontSize: 16,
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
    fontSize: 16,
    lineHeight: 21,
    color: colors.muted,
  },
  sectionLabel: {
    marginTop: 34,
    marginBottom: 12,
    fontFamily: fonts.uiBold,
    fontSize: 12,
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
  thumb: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.jade,
    ...shadows.card,
  },
  segmentWrapper: {
    flex: 1,
  },
  segment: {
    borderRadius: radius.pill,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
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
    fontSize: 12,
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
    fontSize: 12,
    color: colors.muted,
  },
  previewValue: {
    fontFamily: fonts.uiMedium,
    color: colors.brass,
    fontVariant: ['tabular-nums'],
  },
}));
