import React, { useCallback, useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { durations, enterSpring } from '../../theme/motion';
import { makeStyles } from '../../theme/makeStyles';

interface AnimatedModalProps {
  /** Chamado após a animação de saída terminar; o pai deve desmontar. */
  onClose: () => void;
  /** Toque no scrim fecha o modal. Default true. */
  closeOnBackdropPress?: boolean;
  /** Envolve o conteúdo em KeyboardAvoidingView (modais com input). */
  avoidKeyboard?: boolean;
  /** Bloqueia fechamento (ex.: enquanto salva). Default true. */
  canClose?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Shell de modal com entrada (scrim fade + conteúdo sobe com spring) e
 * saída animadas. O pai monta/desmonta condicionalmente; `onClose` só é
 * chamado depois da animação de saída, evitando o desaparecimento seco
 * do `animationType='fade'` nativo.
 */
export function AnimatedModal({
  onClose,
  closeOnBackdropPress = true,
  avoidKeyboard = false,
  canClose = true,
  contentStyle,
  children,
}: AnimatedModalProps) {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const [isExiting, setIsExiting] = useState(false);
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.set(withSpring(1, enterSpring));
  }, [progress]);

  const requestClose = useCallback(() => {
    if (isExiting || !canClose) return;

    setIsExiting(true);
    if (avoidKeyboard && Keyboard.isVisible()) {
      Keyboard.dismiss();
    }

    progress.set(
      withTiming(0, { duration: durations.fast }, (finished) => {
        if (finished) {
          runOnJS(onClose)();
        }
      }),
    );
  }, [avoidKeyboard, canClose, isExiting, onClose, progress]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));

  const contentAnimatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: interpolate(progress.value, [0, 1], [36, 0]) }],
  }));

  const content = (
    <Animated.View
      style={[styles.contentWrapper, contentStyle, contentAnimatedStyle]}
    >
      {children}
    </Animated.View>
  );

  return (
    <Modal
      visible
      transparent
      animationType='none'
      onRequestClose={requestClose}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={
          avoidKeyboard
            ? Platform.OS === 'ios'
              ? 'padding'
              : 'height'
            : undefined
        }
        pointerEvents={avoidKeyboard ? 'auto' : 'box-none'}
      >
        <Animated.View
          style={[StyleSheet.absoluteFill, styles.scrim, backdropStyle]}
        />

        {closeOnBackdropPress ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={requestClose}
            disabled={isExiting}
            accessible={false}
          />
        ) : null}

        <View
          style={[
            styles.center,
            {
              paddingTop: insets.top + 16,
              paddingBottom: insets.bottom + 16,
            },
          ]}
          pointerEvents='box-none'
        >
          {content}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: {
    flex: 1,
  },
  scrim: {
    backgroundColor: colors.scrim,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  contentWrapper: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
}));
