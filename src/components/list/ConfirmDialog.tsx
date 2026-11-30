import React, { useState } from 'react';
import { useAppT } from '../../i18n/useAppT';
import { ActivityIndicator, Text, View } from 'react-native';
import { describeError } from '../../i18n/describeError';
import { makeStyles } from '../../theme/makeStyles';
import { useTheme } from '../../theme/ThemeProvider';
import { fonts, radius } from '../../theme/tokens';
import { AnimatedModal } from '../motion/AnimatedModal';
import { PressableScale } from '../motion/PressableScale';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const t = useAppT();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { colors } = useTheme();
  const styles = useStyles();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (isSubmitting) return;

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await onConfirm();
    } catch (error) {
      setErrorMessage(describeError(error, t, 'errors.generic'));
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedModal canClose={!isSubmitting} onClose={onCancel}>
      <View style={styles.card}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.message}>{message}</Text>

        {errorMessage ? (
          <Text style={styles.errorText}>{errorMessage}</Text>
        ) : null}

        <View style={styles.actionsRow}>
          <PressableScale
            wrapperStyle={styles.buttonFlex}
            style={[styles.button, styles.cancelButton]}
            onPress={onCancel}
            disabled={isSubmitting}
            accessibilityRole='button'
          >
            <Text style={styles.cancelButtonText}>
              {cancelLabel ?? t('common.cancel')}
            </Text>
          </PressableScale>

          <PressableScale
            wrapperStyle={styles.buttonFlex}
            style={[
              styles.button,
              destructive ? styles.destructiveButton : styles.confirmButton,
            ]}
            onPress={() => void handleConfirm()}
            disabled={isSubmitting}
            accessibilityRole='button'
            accessibilityState={{ disabled: isSubmitting }}
          >
            {isSubmitting ? (
              <ActivityIndicator
                size='small'
                color={destructive ? colors.onEmber : colors.onJade}
              />
            ) : (
              <Text
                style={
                  destructive
                    ? styles.destructiveButtonText
                    : styles.confirmButtonText
                }
              >
                {confirmLabel ?? t('common.confirm')}
              </Text>
            )}
          </PressableScale>
        </View>
      </View>
    </AnimatedModal>
  );
}

const useStyles = makeStyles(({ colors, shadows }) => ({
  card: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    padding: 22,
    ...shadows.sheet,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
    color: colors.ink,
  },
  message: {
    marginTop: 8,
    fontFamily: fonts.ui,
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
  },
  errorText: {
    marginTop: 8,
    fontFamily: fonts.ui,
    fontSize: 12,
    lineHeight: 17,
    color: colors.ember,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  buttonFlex: {
    flex: 1,
  },
  button: {
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: colors.ash,
  },
  cancelButtonText: {
    fontFamily: fonts.uiMedium,
    fontSize: 13,
    color: colors.ink,
  },
  confirmButton: {
    backgroundColor: colors.jade,
    ...shadows.button,
  },
  confirmButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 13,
    color: colors.onJade,
  },
  destructiveButton: {
    backgroundColor: colors.ember,
    shadowColor: colors.ember,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 18,
    elevation: 5,
  },
  destructiveButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 13,
    color: colors.onEmber,
  },
}));
