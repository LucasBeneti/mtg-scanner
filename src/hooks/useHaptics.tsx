import * as Haptics from 'expo-haptics';
import Storage from 'expo-sqlite/kv-store';
import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';

const HAPTICS_STORAGE_KEY = 'mtg-scanner.haptics-enabled';

function readStoredEnabled(): boolean {
  try {
    // Ausente/inválido = ativado (padrão).
    return Storage.getItemSync(HAPTICS_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

const isAndroid = Platform.OS === 'android';

interface HapticsContextValue {
  hapticsEnabled: boolean;
  setHapticsEnabled: (enabled: boolean) => void;
  /** Toque leve em botões. */
  tap: () => void;
  /** Mudança de seleção (segmented controls, toggles). */
  selection: () => void;
  /** Confirmação de sucesso (carta adicionada etc.). */
  success: () => void;
}

const HapticsContext = createContext<HapticsContextValue | null>(null);

export function HapticsProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabledState] = useState<boolean>(readStoredEnabled);

  const setHapticsEnabled = useCallback((next: boolean) => {
    setEnabledState(next);
    void Storage.setItem(HAPTICS_STORAGE_KEY, next ? 'true' : 'false').catch(
      () => undefined,
    );
  }, []);

  const tap = useCallback(() => {
    if (!enabled) return;

    if (isAndroid) {
      void Haptics.performAndroidHapticsAsync(
        Haptics.AndroidHaptics.Keyboard_Tap,
      ).catch(() => undefined);
      return;
    }

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
      () => undefined,
    );
  }, [enabled]);

  const selection = useCallback(() => {
    if (!enabled) return;

    if (isAndroid) {
      void Haptics.performAndroidHapticsAsync(
        Haptics.AndroidHaptics.Segment_Tick,
      ).catch(() => undefined);
      return;
    }

    void Haptics.selectionAsync().catch(() => undefined);
  }, [enabled]);

  const success = useCallback(() => {
    if (!enabled) return;

    if (isAndroid) {
      void Haptics.performAndroidHapticsAsync(
        Haptics.AndroidHaptics.Confirm,
      ).catch(() => undefined);
      return;
    }

    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success,
    ).catch(() => undefined);
  }, [enabled]);

  const value = useMemo<HapticsContextValue>(
    () => ({
      hapticsEnabled: enabled,
      setHapticsEnabled,
      tap,
      selection,
      success,
    }),
    [enabled, setHapticsEnabled, tap, selection, success],
  );

  return (
    <HapticsContext.Provider value={value}>{children}</HapticsContext.Provider>
  );
}

export function useHaptics(): HapticsContextValue {
  const value = useContext(HapticsContext);

  if (!value) {
    throw new Error('useHaptics must be used inside HapticsProvider');
  }

  return value;
}
