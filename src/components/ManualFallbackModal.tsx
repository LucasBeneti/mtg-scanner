import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { track } from '../services/analytics';
import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import { fonts, radius } from '../theme/tokens';
import { parseManualInput } from '../services/collectorParser';
import type { ParsedCollectorInfo } from '../types/card';

interface ManualFallbackModalProps {
  visible: boolean;
  reasonMessage?: string | null;
  /** Código lido pelo OCR, pré-preenchido para o usuário só corrigir. */
  initialValue?: string | null;
  onClose: () => void;
  onSubmit: (parsed: ParsedCollectorInfo) => void;
}

export function ManualFallbackModal({
  visible,
  reasonMessage,
  initialValue = null,
  onClose,
  onSubmit,
}: ManualFallbackModalProps) {
  const insets = useSafeAreaInsets();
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
      setValidationError(
        'Digite a sigla da edição (3-4 letras) e o número. Ex: FDN 125 ou BLB 64'
      );
      return;
    }
    track('manual entry submitted', { valid: true });
    setValidationError(null);
    setInputValue('');
    onSubmit(parsed);
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent={true}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={[
          styles.backdrop,
          {
            paddingTop: Math.max(insets.top, 16) + 8,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
          },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.card}>
          <Text style={styles.title}>Busca Manual por Código</Text>

          <View style={styles.reasonBox}>
            <Text style={styles.reasonTitle}>
              Por que a leitura automática pode não funcionar?
            </Text>
            <Text style={styles.reasonText}>
              {reasonMessage ??
                '• Reflexo forte em cartas Foil ou sleeve brilhante\n• Cartas antigas (pré-2015) sem sigla de 3 letras no rodapé\n• Pouca iluminação ou foco ainda ajustando'}
            </Text>
          </View>

          <Text style={styles.inputLabel}>
            Código da Edição + Número do Colecionador
          </Text>
          <TextInput
            style={styles.input}
            value={inputValue}
            onChangeText={(text) => {
              setInputValue(text);
              if (validationError) setValidationError(null);
            }}
            placeholder="Ex: FDN 125 ou BLB 64"
            placeholderTextColor={colors.muted}
            autoCapitalize="characters"
            autoCorrect={false}
            autoFocus={true}
            onSubmitEditing={handleConfirm}
          />

          {validationError ? (
            <Text style={styles.errorText}>{validationError}</Text>
          ) : null}

          <View style={styles.actionsRow}>
            <Pressable style={styles.cancelButton} onPress={onClose}>
              <Text style={styles.cancelButtonText}>Voltar à câmera</Text>
            </Pressable>
            <Pressable style={styles.submitButton} onPress={handleConfirm}>
              <Text style={styles.submitButtonText}>Buscar Preço</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors, shadows }) => ({
  backdrop: {
    flex: 1,
    backgroundColor: colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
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
    fontSize: 12,
    color: colors.ember,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  cancelButton: {
    flex: 1,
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
    flex: 1,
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
