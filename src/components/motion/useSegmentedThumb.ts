import { useCallback, useEffect, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { thumbSpring } from '../../theme/motion';

const CONTAINER_PADDING = 3;
const OPTION_GAP = 2;

export function useSegmentedThumb(activeIndex: number, optionCount: number) {
  const [containerWidth, setContainerWidth] = useState(0);
  const position = useSharedValue(activeIndex);

  useEffect(() => {
    position.set(withSpring(activeIndex, thumbSpring));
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

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(
          position.get(),
          [0, optionCount - 1],
          [0, (slot + OPTION_GAP) * (optionCount - 1)],
        ),
      },
    ],
    opacity: slot > 0 ? 1 : 0,
  }));

  return { onLayout, thumbStyle, thumbWidth: slot };
}
