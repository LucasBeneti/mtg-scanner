import React, { useState } from 'react';
import { useAppT } from '../i18n/useAppT';
import { Text, TextInput, View } from 'react-native';
import { track } from '../services/analytics';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import { fonts, radius } from '../theme/tokens';
import { AnimatedModal } from './motion/AnimatedModal';
import { PressableScale } from './motion/PressableScale';
import { parseManualInput } from '../services/collectorParser';
import type { ParsedCollectorInfo } from '../types/card';

interface ManualFallbackModalProps {
  reasonMessage?: string | null;
  /** Código lido pelo OCR, pré-preenchido para o usuário só corrigir. */
  initialValue?: string | null;
  onClose: () => void;
  onSubmit: (parsed: ParsedCollectorInfo) => void;
}

export function ManualFallbackModal({
  reasonMessage,
  initialValue = null,
  onClose,
  onSubmit,
}: ManualFallbackModalProps) {
  const t = useAppT();
  // O pai remonta o modal a cada abertura, então o estado nasce com o código
  // lido: corrigir uma letra é bem mais rápido do que digitar tudo de novo.
  const [inputValue, setInputValue] = useState(initialValue ?? '');
  const { colors } = useTheme();
  const styles = useStyles();
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleConfirm = () => {
    const parsed = parseManualInput(inputValue);
    if (!parsed) {
      track('manual entry rejected', { error_kind: 'invalid_format' });
      setValidationError(t('manual.invalidFormat'));
      return;
    }
    track('manual entry submitted', { valid: true });
    setValidationError(null);
    setInputValue('');
    onSubmit(parsed);
  };

  return (
    <AnimatedModal avoidKeyboard closeOnBackdropPress={false} onClose={onClose}>
      <View style={styles.card}>
        <Text style={styles.title}>{t('manual.title')}</Text>

        <View style={styles.reasonBox}>
          <Text style={styles.reasonTitle}>{t('manual.whyTitle')}</Text>
          <Text style={styles.reasonText}>
            {reasonMessage ?? t('manual.whyDefault')}
          </Text>
        </View>

        <Text style={styles.inputLabel}>{t('manual.inputLabel')}</Text>
        <TextInput
          style={styles.input}
          value={inputValue}
          onChangeText={(text) => {
            setInputValue(text);
            if (validationError) setValidationError(null);
          }}
          placeholder={t('manual.placeholder')}
          placeholderTextColor={colors.muted}
          autoCapitalize='characters'
          autoCorrect={false}
          autoFocus={true}
          onSubmitEditing={handleConfirm}
        />

        {validationError ? (
          <Text style={styles.errorText}>{validationError}</Text>
        ) : null}

        <View style={styles.actionsRow}>
          <PressableScale
            wrapperStyle={styles.buttonFlex}
            style={styles.cancelButton}
            onPress={onClose}
          >
            <Text style={styles.cancelButtonText}>
              {t('manual.backToCamera')}
            </Text>
          </PressableScale>
          <PressableScale
            wrapperStyle={styles.buttonFlex}
            style={styles.submitButton}
            onPress={handleConfirm}
          >
            <Text style={styles.submitButtonText}>{t('manual.lookup')}</Text>
          </PressableScale>
        </View>
      </View>
    </AnimatedModal>
  );
}

const useStyles = makeStyles(({ colors, shadows }) => ({
  card: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 22,
    ...shadows.sheet,
  },
  title: {
    marginBottom: 14,
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
    color: colors.ink,
  },
  reasonBox: {
    marginBottom: 18,
    borderRadius: radius.md,
    backgroundColor: colors.jadeSoft,
    padding: 14,
  },
  reasonTitle: {
    marginBottom: 4,
    fontFamily: fonts.uiBold,
    fontSize: 10,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.jade,
  },
  reasonText: {
    fontFamily: fonts.ui,
    fontSize: 11.5,
    lineHeight: 18,
    color: colors.muted,
  },
  inputLabel: {
    marginBottom: 8,
    fontFamily: fonts.uiBold,
    fontSize: 10,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  input: {
    backgroundColor: colors.ash,
    color: colors.ink,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontFamily: fonts.uiMedium,
    fontSize: 16,
  },
  errorText: {
    marginTop: 8,
    fontFamily: fonts.ui,
    fontSize: 16,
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
  cancelButton: {
    paddingVertical: 13,
    borderRadius: radius.md,
    backgroundColor: colors.ash,
    alignItems: 'center',
  },
  cancelButtonText: {
    fontFamily: fonts.uiMedium,
    fontSize: 13,
    color: colors.ink,
  },
  submitButton: {
    paddingVertical: 13,
    borderRadius: radius.md,
    backgroundColor: colors.jade,
    alignItems: 'center',
    ...shadows.button,
  },
  submitButtonText: {
    fontFamily: fonts.uiBold,
    fontSize: 13,
    color: colors.onJade,
  },
}));
