import React from 'react';
import { useAppT } from '../i18n/useAppT';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import { fonts, radius } from '../theme/tokens';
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
  const styles = useStyles();

  return (
    <View style={styles.wrapper}>
      <View
        style={[styles.container, disabled && styles.containerDisabled]}
        accessibilityRole='radiogroup'
        accessibilityLabel={t('a11y.currencyToggle')}
      >
        {OPTIONS.map((option) => {
          const isActive = option === value;
          const showSpinner = isLoading && option === 'BRL';

          return (
            <Pressable
              key={option}
              onPress={() => onChange(option)}
              disabled={disabled || isActive || showSpinner}
              accessibilityRole='radio'
              accessibilityState={{ selected: isActive, disabled }}
              accessibilityLabel={t('a11y.showPricesIn', { currency: option })}
              style={[styles.option, isActive && styles.optionActive]}
            >
              {showSpinner ? (
                <ActivityIndicator size='small' color={colors.jade} />
              ) : (
                <Text
                  style={[styles.optionText, isActive && styles.optionTextActive]}
                >
                  {option}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>

      {disabled ? (
        <Text style={styles.disabledLabel}>{t('fx.unavailable')}</Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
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
  option: {
    minWidth: 52,
    borderRadius: radius.pill,
    paddingVertical: 6,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionActive: {
    backgroundColor: colors.jade,
  },
  optionText: {
    fontFamily: fonts.uiBold,
    fontSize: 9,
    letterSpacing: 0.7,
    color: colors.muted,
  },
  optionTextActive: {
    color: colors.onJade,
  },
  disabledLabel: {
    fontFamily: fonts.ui,
    fontSize: 9,
    color: colors.muted,
  },
}));
