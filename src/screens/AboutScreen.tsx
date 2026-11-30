import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import React from 'react';
import { useAppT } from '../i18n/useAppT';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedStatusBar } from '../components/ThemedStatusBar';
import { useLocale } from '../i18n/LocaleProvider';
import { aboutEnUS } from '../i18n/locales/about.en-US';
import { aboutPtBR } from '../i18n/locales/about.pt-BR';
import { makeStyles } from '../theme/makeStyles';
import { fonts, radius } from '../theme/tokens';

const ABOUT_CONTENT = {
  'en-US': aboutEnUS,
  'pt-BR': aboutPtBR,
} as const;

export function AboutScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const t = useAppT();
  const { locale } = useLocale();
  const styles = useStyles();
  const content = ABOUT_CONTENT[locale];

  const appVersion =
    Application.nativeApplicationVersion ??
    Constants.expoConfig?.version ??
    'dev';
  const buildVersion = Application.nativeBuildVersion;
  const versionLabel = buildVersion
    ? t('about.versionBuild', { version: appVersion, build: buildVersion })
    : t('about.version', { version: appVersion });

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
          {t('about.title')}
        </Text>
        <Text style={styles.version}>{versionLabel}</Text>
        <Text style={styles.intro}>{content.intro}</Text>

        <Text style={styles.sectionLabel} accessibilityRole='header'>
          {t('about.howSection')}
        </Text>
        <View style={styles.steps}>
          {content.howItWorks.map((step, index) => (
            <View key={step.title} style={styles.step}>
              <Text style={styles.stepNumber}>
                {String(index + 1).padStart(2, '0')}
              </Text>
              <View style={styles.stepInfo}>
                <Text style={styles.stepTitle}>{step.title}</Text>
                <Text style={styles.stepBody}>{step.body}</Text>
              </View>
            </View>
          ))}
        </View>

        <Text style={styles.sectionLabel} accessibilityRole='header'>
          {t('about.faqSection')}
        </Text>
        <View>
          {content.faq.map((item) => (
            <View key={item.question} style={styles.faqItem}>
              <Text style={styles.faqQuestion}>{item.question}</Text>
              <Text style={styles.faqAnswer}>{item.answer}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.sectionLabel} accessibilityRole='header'>
          {t('about.creditsSection')}
        </Text>
        <View style={styles.credits}>
          {content.creditGroups.map((group) => (
            <View key={group.title} style={styles.creditGroup}>
              <Text style={styles.creditGroupTitle}>{group.title}</Text>
              {group.items.map((item) => (
                <View key={item.name} style={styles.creditRow}>
                  <Text style={styles.creditName}>{item.name}</Text>
                  <Text style={styles.creditDetail}>{item.detail}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>

        <View style={styles.legalBox}>
          <Text style={styles.legalText}>{content.legalNotice}</Text>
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
  version: {
    marginTop: 8,
    fontFamily: fonts.ui,
    fontSize: 10.5,
    color: colors.muted,
  },
  intro: {
    marginTop: 20,
    fontFamily: fonts.ui,
    fontSize: 13,
    lineHeight: 21,
    color: colors.ink,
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
  steps: {
    gap: 18,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  stepNumber: {
    width: 22,
    paddingTop: 1,
    fontFamily: fonts.uiBold,
    fontSize: 9.5,
    letterSpacing: 0.6,
    color: colors.jade,
  },
  stepInfo: {
    flex: 1,
  },
  stepTitle: {
    fontFamily: fonts.uiMedium,
    fontSize: 13,
    color: colors.ink,
  },
  stepBody: {
    marginTop: 4,
    fontFamily: fonts.ui,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.muted,
  },
  faqItem: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  faqQuestion: {
    fontFamily: fonts.uiMedium,
    fontSize: 13,
    color: colors.ink,
  },
  faqAnswer: {
    marginTop: 5,
    fontFamily: fonts.ui,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.muted,
  },
  credits: {
    gap: 20,
  },
  creditGroup: {
    gap: 7,
  },
  creditGroupTitle: {
    fontFamily: fonts.uiBold,
    fontSize: 9.5,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.jade,
  },
  creditRow: {
    gap: 2,
  },
  creditName: {
    fontFamily: fonts.uiMedium,
    fontSize: 12,
    color: colors.ink,
  },
  creditDetail: {
    fontFamily: fonts.ui,
    fontSize: 10.5,
    lineHeight: 15,
    color: colors.muted,
  },
  legalBox: {
    marginTop: 32,
    borderRadius: radius.md,
    backgroundColor: colors.ash,
    padding: 14,
  },
  legalText: {
    fontFamily: fonts.ui,
    fontSize: 10.5,
    lineHeight: 16,
    color: colors.muted,
  },
}));
