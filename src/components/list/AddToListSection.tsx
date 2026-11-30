import React, { useState } from 'react';
import { useAppT } from '../../i18n/useAppT';
import { ActivityIndicator, Text, View } from 'react-native';
import { makeStyles } from '../../theme/makeStyles';
import { describeError } from '../../i18n/describeError';
import { useTheme } from '../../theme/ThemeProvider';
import { fonts, radius } from '../../theme/tokens';
import { PressableScale } from '../motion/PressableScale';

interface AddToListSectionProps {
  listName: string;
  finishLabel: string;
  unitPriceLabel: string;
  existingQuantity: number;
  onAdd: (quantity: number) => Promise<void>;
  onSkip: () => void;
}

const MAX_QUANTITY = 99;

export function AddToListSection({
  listName,
  finishLabel,
  unitPriceLabel,
  existingQuantity,
  onAdd,
  onSkip,
}: AddToListSectionProps) {
  const { colors } = useTheme();
  const t = useAppT();
  const styles = useStyles();
  const [quantity, setQuantity] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleAdd = async () => {
    if (isSubmitting) return;

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await onAdd(quantity);
      setQuantity(1);
      setIsSubmitting(false);
    } catch (error) {
      setErrorMessage(describeError(error, t, 'errors.addCard'));
      setIsSubmitting(false);
    }
  };

  const handleSkip = () => {
    setQuantity(1);
    setErrorMessage(null);
    onSkip();
  };

  const decrement = () => {
    setQuantity((current) => Math.max(1, current - 1));
  };

  const increment = () => {
    setQuantity((current) => Math.min(MAX_QUANTITY, current + 1));
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{t('addToList.title')}</Text>
      <Text style={styles.listName} numberOfLines={1}>
        {listName}
      </Text>

      <View style={styles.metaRow}>
        <Text style={styles.metaText}>{finishLabel}</Text>
        <Text style={styles.metaText}>
          {t('addToList.perCopy', { price: unitPriceLabel })}
        </Text>
      </View>

      {existingQuantity > 0 ? (
        <Text style={styles.existingText}>
          {t('addToList.alreadyInList', { count: existingQuantity })}
        </Text>
      ) : null}

      <View style={styles.quantityRow}>
        <Text style={styles.quantityLabel}>{t('addToList.quantity')}</Text>

        <View style={styles.stepper}>
          <PressableScale
            style={[
              styles.stepperButton,
              (quantity === 1 || isSubmitting) && styles.stepperButtonDisabled,
            ]}
            onPress={decrement}
            disabled={quantity === 1 || isSubmitting}
            accessibilityRole='button'
            accessibilityLabel={t('a11y.decrement')}
            hitSlop={8}
          >
            <Text style={styles.stepperButtonText}>−</Text>
          </PressableScale>

          <Text style={styles.quantityValue}>{quantity}</Text>

          <PressableScale
            style={[
              styles.stepperButton,
              (quantity === MAX_QUANTITY || isSubmitting) &&
                styles.stepperButtonDisabled,
            ]}
            onPress={increment}
            disabled={quantity === MAX_QUANTITY || isSubmitting}
            accessibilityRole='button'
            accessibilityLabel={t('a11y.increment')}
            hitSlop={8}
          >
            <Text style={styles.stepperButtonText}>+</Text>
          </PressableScale>
        </View>
      </View>

      {errorMessage ? (
        <Text style={styles.errorText}>{errorMessage}</Text>
      ) : null}

      <View style={styles.actionsRow}>
        <PressableScale
          wrapperStyle={styles.actionFlex}
          style={styles.addButton}
          onPress={() => void handleAdd()}
          disabled={isSubmitting}
          accessibilityRole='button'
          accessibilityLabel={t('addToList.title')}
          accessibilityState={{ disabled: isSubmitting }}
        >
          {isSubmitting ? (
            <ActivityIndicator size='small' color={colors.onJade} />
          ) : (
            <Text style={styles.addButtonText}>{t('common.add')}</Text>
          )}
        </PressableScale>

        <PressableScale
          wrapperStyle={styles.actionFlex}
          style={styles.skipButton}
          onPress={handleSkip}
          disabled={isSubmitting}
          accessibilityRole='button'
        >
          <Text style={styles.skipButtonText}>{t('common.skip')}</Text>
        </PressableScale>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadows }) => ({
  container: {
    borderRadius: radius.lg,
    backgroundColor: colors.ash,
    padding: 16,
    marginBottom: 16,
  },
  title: {
    fontFamily: fonts.uiBold,
    fontSize: 9,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.jade,
  },
  listName: {
    marginTop: 4,
    fontFamily: fonts.display,
    fontSize: 17,
    lineHeight: 22,
    color: colors.ink,
  },
  metaRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  metaText: {
    fontFamily: fonts.ui,
    fontSize: 11,
    color: colors.muted,
  },
  existingText: {
    marginTop: 8,
    fontFamily: fonts.ui,
    fontSize: 11,
    lineHeight: 17,
    color: colors.brass,
  },
  quantityRow: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  quantityLabel: {
    fontFamily: fonts.uiMedium,
    fontSize: 12,
    color: colors.ink,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  stepperButton: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ash,
  },
  stepperButtonDisabled: {
    opacity: 0.35,
  },
  stepperButtonText: {
    fontFamily: fonts.ui,
    fontSize: 17,
    lineHeight: 20,
    color: colors.ink,
  },
  quantityValue: {
    minWidth: 24,
    textAlign: 'center',
    fontFamily: fonts.display,
    fontSize: 16,
    color: colors.ink,
  },
  errorText: {
    marginTop: 10,
    fontFamily: fonts.ui,
    fontSize: 12,
    lineHeight: 17,
    color: colors.ember,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  actionFlex: {
    flex: 1,
  },
  addButton: {
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.jade,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.button,
  },
  addButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 13,
    color: colors.onJade,
  },
  skipButton: {
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipButtonText: {
    fontFamily: fonts.uiMedium,
    fontSize: 13,
    color: colors.ink,
  },
}));
