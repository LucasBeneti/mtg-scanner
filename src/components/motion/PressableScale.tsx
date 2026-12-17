import React, { useCallback } from 'react';
import {
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  interpolate,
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
  // Estado (0 = solto, 1 = pressionado); escala e opacidade são derivadas.
  const pressed = useSharedValue(0);

  const handlePressIn = useCallback(
    (event: GestureResponderEvent) => {
      pressed.set(withSpring(1, pressSpring));
      onPressIn?.(event);
    },
    [onPressIn, pressed],
  );

  const handlePressOut = useCallback(
    (event: GestureResponderEvent) => {
      pressed.set(withSpring(0, pressSpring));
      onPressOut?.(event);
    },
    [onPressOut, pressed],
  );

  const animatedStyle = useAnimatedStyle(() => {
    const progress = pressed.get();

    return {
      transform: [{ scale: interpolate(progress, [0, 1], [1, pressedScale]) }],
      opacity: interpolate(progress, [0, 1], [1, pressedOpacity]),
    };
  });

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
