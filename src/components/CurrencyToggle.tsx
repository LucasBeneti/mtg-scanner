import React from 'react';
import { useAppT } from '../i18n/useAppT';
import { ActivityIndicator, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useHaptics } from '../hooks/useHaptics';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import { fonts, radius } from '../theme/tokens';
import { PressableScale } from './motion/PressableScale';
import { useSegmentedThumb } from './motion/useSegmentedThumb';
import type { Currency } from '../types/currency';

const OPTIONS: Currency[] = ['USD', 'BRL'];

interface CurrencyToggleProps {
  value: Currency;
  onChange: (currency: Currency) => void;
  disabled?: boolean;
  isLoading?: boolean;
}

export function CurrencyToggle({
  value,
  onChange,
  disabled = false,
  isLoading = false,
}: CurrencyToggleProps) {
  const { colors } = useTheme();
  const t = useAppT();
  const haptics = useHaptics();
  const styles = useStyles();
  const activeIndex = OPTIONS.indexOf(value);
  const thumb = useSegmentedThumb(activeIndex, OPTIONS.length);

  return (
    <View style={styles.wrapper}>
      <View
        style={[styles.container, disabled && styles.containerDisabled]}
        accessibilityRole='radiogroup'
        accessibilityLabel={t('a11y.currencyToggle')}
        onLayout={thumb.onLayout}
      >
        <Animated.View
          pointerEvents='none'
          style={[styles.thumb, { width: thumb.thumbWidth }, thumb.thumbStyle]}
        />
        {OPTIONS.map((option) => {
          const isActive = option === value;
          const showSpinner = isLoading && option === 'BRL';

          return (
            <PressableScale
              key={option}
              onPress={() => {
                if (!isActive) {
                  haptics.selection();
                }
                onChange(option);
              }}
              disabled={disabled || isActive || showSpinner}
              accessibilityRole='radio'
              accessibilityState={{ selected: isActive, disabled }}
              accessibilityLabel={t('a11y.showPricesIn', { currency: option })}
              style={styles.option}
            >
              {showSpinner ? (
                <ActivityIndicator size='small' color={colors.onJade} />
              ) : (
                <Text
                  style={[
                    styles.optionText,
                    isActive && styles.optionTextActive,
                  ]}
                >
                  {option}
                </Text>
              )}
            </PressableScale>
          );
        })}
      </View>

      {disabled ? (
        <Text style={styles.disabledLabel}>{t('fx.unavailable')}</Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadows }) => ({
  wrapper: {
    alignItems: 'flex-end',
    gap: 5,
  },
  container: {
    flexDirection: 'row',
    borderRadius: radius.pill,
    backgroundColor: colors.ash,
    padding: 3,
    gap: 2,
  },
  containerDisabled: {
    opacity: 0.5,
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
  option: {
    minWidth: 52,
    borderRadius: radius.pill,
    paddingVertical: 6,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: {
    fontFamily: fonts.uiBold,
    fontSize: 12,
    letterSpacing: 0.7,
    color: colors.muted,
  },
  optionTextActive: {
    color: colors.onJade,
  },
  disabledLabel: {
    fontFamily: fonts.ui,
    fontSize: 12,
    color: colors.muted,
  },
}));
