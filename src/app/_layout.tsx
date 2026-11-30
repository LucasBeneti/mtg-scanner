import {
  ZenKakuGothicNew_400Regular,
  ZenKakuGothicNew_500Medium,
  ZenKakuGothicNew_700Bold,
} from '@expo-google-fonts/zen-kaku-gothic-new';
import { useFonts } from 'expo-font';
import { Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { PostHogProvider } from 'posthog-react-native';
import React, { useEffect } from 'react';
import {
  ReducedMotionConfig,
  ReduceMotion,
} from 'react-native-reanimated';
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from 'react-native-safe-area-context';
import { ThemedStatusBar } from '../components/ThemedStatusBar';
import { FxRateProvider } from '../hooks/useFxRate';
import { HapticsProvider } from '../hooks/useHaptics';
import { LocaleProvider } from '../i18n/LocaleProvider';
import {
  posthog,
  screen,
  startSessionReplayIfSampled,
  stopSessionReplay,
} from '../services/analytics';
import { ThemeProvider, useTheme } from '../theme/ThemeProvider';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

const STATIC_SCREEN_NAMES: Record<string, string> = {
  '/': 'Home',
  '/scan': 'Scanner',
  '/lists': 'All lists',
  '/about': 'About',
  '/preferences': 'Preferences',
};

/** `/lists/42` e `/lists/7` são a mesma tela para analytics. */
const LIST_DETAIL_PATTERN = /^\/lists\/[^/]+$/;

function screenNameForPath(pathname: string): string {
  if (LIST_DETAIL_PATTERN.test(pathname)) {
    return 'List detail';
  }

  return STATIC_SCREEN_NAMES[pathname] ?? pathname;
}

function AnalyticsScreens() {
  const pathname = usePathname();

  useEffect(() => {
    screen(screenNameForPath(pathname));

    // A câmera nunca deve aparecer nos replays.
    if (pathname === '/scan') {
      stopSessionReplay();
      return;
    }

    startSessionReplayIfSampled();
  }, [pathname]);

  return null;
}

function ThemedApp() {
  const { colors } = useTheme();

  return (
    <>
      <ThemedStatusBar />
      <AnalyticsScreens />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.paper },
        }}
      >
        <Stack.Screen
          name='scan'
          options={{
            animation: 'slide_from_bottom',
            gestureDirection: 'vertical',
          }}
        />
        <Stack.Screen
          name='lists/[id]'
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name='preferences'
          options={{ animation: 'fade_from_bottom' }}
        />
        <Stack.Screen
          name='about'
          options={{ animation: 'fade_from_bottom' }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    'ClashDisplay-Medium': require('../../assets/fonts/ClashDisplay-Medium.otf'),
    'ClashDisplay-Semibold': require('../../assets/fonts/ClashDisplay-Semibold.otf'),
    'ClashDisplay-Bold': require('../../assets/fonts/ClashDisplay-Bold.otf'),
    ZenKakuGothicNew_400Regular,
    ZenKakuGothicNew_500Medium,
    ZenKakuGothicNew_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <PostHogProvider
      client={posthog}
      autocapture={{ captureScreens: false, captureTouches: false }}
    >
      <ReducedMotionConfig mode={ReduceMotion.System} />
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <LocaleProvider>
          <ThemeProvider>
            <FxRateProvider>
              <HapticsProvider>
                <ThemedApp />
              </HapticsProvider>
            </FxRateProvider>
          </ThemeProvider>
        </LocaleProvider>
      </SafeAreaProvider>
    </PostHogProvider>
  );
}
