import { useCallback, useEffect, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { thumbSpring } from '../../theme/motion';

/** Padding do container pill + gap entre opções — devem casar com os styles. */
const CONTAINER_PADDING = 3;
const OPTION_GAP = 2;

/**
 * Thumb deslizante para segmented controls em pill (CurrencyToggle,
 * Preferences). Mede o container via `onLayout` e anima o deslocamento
 * do thumb até a opção ativa.
 */
export function useSegmentedThumb(activeIndex: number, optionCount: number) {
  const [containerWidth, setContainerWidth] = useState(0);
  const position = useSharedValue(activeIndex);

  useEffect(() => {
    position.value = withSpring(activeIndex, thumbSpring);
  }, [activeIndex, position]);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setContainerWidth(event.nativeEvent.layout.width);
  }, []);

  const slot =
    containerWidth > 0
      ? (containerWidth -
          CONTAINER_PADDING * 2 -
          OPTION_GAP * (optionCount - 1)) /
        optionCount
      : 0;

  const thumbStyle = useAnimatedStyle(
    () => ({
      transform: [
        {
          translateX: interpolate(
            position.value,
            [0, optionCount - 1],
            [0, (slot + OPTION_GAP) * (optionCount - 1)],
          ),
        },
      ],
      opacity: slot > 0 ? 1 : 0,
    }),
    [optionCount, slot],
  );

  return { onLayout, thumbStyle, thumbWidth: slot };
}
