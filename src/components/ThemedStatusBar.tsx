import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { useTheme } from '../theme/ThemeProvider';

export function ThemedStatusBar() {
  const { isDark } = useTheme();
  return <StatusBar style={isDark ? 'light' : 'dark'} />;
}
