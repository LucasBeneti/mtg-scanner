import React, { useCallback } from 'react';
import {
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { pressSpring } from '../../theme/motion';

interface PressableScaleProps extends Omit<
  PressableProps,
  'style' | 'children'
> {
  /** Visual style of the box that scales (padding, background, radius...). */
  style?: StyleProp<ViewStyle>;
  /** Layout style of the outer Pressable (flex, margins...). */
  wrapperStyle?: StyleProp<ViewStyle>;
  /** Scale applied while pressed. */
  pressedScale?: number;
  /** Opacity applied while pressed. */
  pressedOpacity?: number;
  children?: React.ReactNode;
}

/**
 * Pressable com feedback sutil de spring (escala + opacidade). Substituto
 * direto de `Pressable` — apenas visual; haptics ficam nos call sites
 * via `useHaptics()`.
 */
export function PressableScale({
  style,
  wrapperStyle,
  pressedScale = 0.97,
  pressedOpacity = 0.85,
  onPressIn,
  onPressOut,
  children,
  ...rest
}: PressableScaleProps) {
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const handlePressIn = useCallback(
    (event: GestureResponderEvent) => {
      scale.set(withSpring(pressedScale, pressSpring));
      opacity.set(withSpring(pressedOpacity, pressSpring));
      onPressIn?.(event);
    },
    [onPressIn, opacity, pressedOpacity, pressedScale, scale],
  );

  const handlePressOut = useCallback(
    (event: GestureResponderEvent) => {
      scale.set(withSpring(1, pressSpring));
      opacity.set(withSpring(1, pressSpring));
      onPressOut?.(event);
    },
    [onPressOut, opacity, scale],
  );

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  return (
    <Pressable
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={wrapperStyle}
      {...rest}
    >
      <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>
    </Pressable>
  );
}
