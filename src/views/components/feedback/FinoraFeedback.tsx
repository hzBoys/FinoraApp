import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useThemeContext } from '../../../context/ThemeContext';
import { FONT } from '../../../constants/typography';
import {
  DialogAction,
  FinoraDialogOptions,
  FinoraToastOptions,
  FinoraToastVariant,
  normalizeDialog,
} from './feedbackPolicy';

type FeedbackApi = {
  dialog: (options: FinoraDialogOptions) => void;
  toast: (options: FinoraToastOptions | string) => void;
  dismissDialog: () => void;
};

const noop: FeedbackApi = {
  dialog: () => {},
  toast: () => {},
  dismissDialog: () => {},
};

/**
 * Module-level handle so controllers (which cannot render) can raise feedback.
 * The provider overwrites it on mount; every call before that is dropped, which
 * is correct — nothing has been drawn yet for a message to attach to.
 */
let globalApi: FeedbackApi = noop;

export function showFinoraDialog(options: FinoraDialogOptions) {
  globalApi.dialog(options);
}

export function showFinoraToast(options: FinoraToastOptions | string) {
  globalApi.toast(options);
}

const FeedbackContext = createContext<FeedbackApi>(noop);

export const useFinoraFeedback = () => useContext(FeedbackContext);

/** Use from any component that renders under the provider. */
export const useFinoraDialog = () => useContext(FeedbackContext).dialog;
export const useFinoraToast = () => useContext(FeedbackContext).toast;

const DEFAULT_TOAST_MS = 3000;

const FinoraFeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { colors } = useThemeContext();
  const [dialog, setDialog] = useState<FinoraDialogOptions | null>(null);
  const [toast, setToast] = useState<(FinoraToastOptions & { id: number }) | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissDialog = useCallback(() => setDialog(null), []);

  const showToast = useCallback((options: FinoraToastOptions | string) => {
    const resolved: FinoraToastOptions =
      typeof options === 'string' ? { message: options } : options;

    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ ...resolved, id: Date.now() });
    toastTimer.current = setTimeout(
      () => setToast(null),
      resolved.duration ?? DEFAULT_TOAST_MS
    );
  }, []);

  const showDialog = useCallback((options: FinoraDialogOptions) => {
    setDialog(options);
  }, []);

  const api = useMemo<FeedbackApi>(
    () => ({ dialog: showDialog, toast: showToast, dismissDialog }),
    [showDialog, showToast, dismissDialog]
  );

  // Controllers reach the UI through here.
  useEffect(() => {
    globalApi = api;
    return () => {
      globalApi = noop;
    };
  }, [api]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // Back on Android and Escape on web dismiss the dialog, never a hard exit.
  useEffect(() => {
    if (!dialog) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismissDialog();
    };
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.addEventListener('keydown', onKeyDown);
    }

    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      dismissDialog();
      return true;
    });

    return () => {
      backSub.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        document.removeEventListener('keydown', onKeyDown);
      }
    };
  }, [dialog, dismissDialog]);

  const normalized = useMemo(() => (dialog ? normalizeDialog(dialog) : null), [dialog]);

  const runAction = (action: DialogAction) => {
    setDialog(null);
    // Run after the dialog is gone so a handler that opens another one works.
    action.onPress?.();
  };

  return (
    <FeedbackContext.Provider value={api}>
      {children}

      {dialog && normalized && (
        <View style={styles.dialogLayer} pointerEvents="box-none">
          <Pressable
            style={styles.backdropPressable}
            onPress={dismissDialog}
            accessibilityLabel="Tutup dialog"
            importantForAccessibility="no"
          />
          <View
            accessibilityRole="alert"
            accessibilityViewIsModal
            accessibilityLabel={dialog.title}
            style={[styles.dialogCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Text style={[styles.dialogTitle, { color: colors.textPrimary }]}>
              {dialog.title}
            </Text>
            {dialog.message ? (
              <Text style={[styles.dialogMessage, { color: colors.textSecondary }]}>
                {dialog.message}
              </Text>
            ) : null}

            <View style={styles.dialogActions}>
              {normalized.actions.map((action, index) => {
                const isCancel = action.style === 'cancel';
                const isDestructive = action.style === 'destructive';
                const fill = isCancel
                  ? 'transparent'
                  : isDestructive
                  ? colors.expenseText
                  : colors.isDark
                  ? '#2D6A4F'
                  : colors.primary;

                return (
                  <Pressable
                    key={`${action.label}-${index}`}
                    onPress={() => runAction(action)}
                    accessibilityRole="button"
                    accessibilityLabel={action.label}
                    style={({ pressed }) => [
                      styles.dialogButton,
                      isCancel ? styles.cancelButton : null,
                      isCancel
                        ? { borderColor: colors.border }
                        : { backgroundColor: fill },
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dialogButtonText,
                        { color: isCancel ? colors.textSecondary : '#FFFFFF' },
                      ]}
                    >
                      {action.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      )}

      {toast && (
        <ToastBubble
          key={toast.id}
          toast={toast}
          colors={colors}
          onHidden={() => setToast((current) => (current?.id === toast.id ? null : current))}
        />
      )}
    </FeedbackContext.Provider>
  );
};

const TOAST_TINT: Record<FinoraToastVariant, 'incomeBorder' | 'expenseBorder' | 'border'> = {
  success: 'incomeBorder',
  error: 'expenseBorder',
  info: 'border',
};

const ToastBubble: React.FC<{
  toast: FinoraToastOptions;
  colors: ReturnType<typeof useThemeContext>['colors'];
  onHidden: () => void;
}> = ({ toast, colors, onHidden }) => {
  const variant: FinoraToastVariant = toast.variant ?? 'info';
  // useState keeps the Animated.Value stable across renders without reading a
  // ref during render, which the hooks lint rejects.
  const [opacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const anim = Animated.timing(opacity, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    anim.start();
    AccessibilityInfo.announceForAccessibility?.(toast.message);
    return () => anim.stop();
  }, [opacity, toast.message]);

  const accent =
    variant === 'success'
      ? colors.incomeText
      : variant === 'error'
      ? colors.expenseText
      : colors.textSecondary;

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={toast.message}
      style={[styles.toastWrap, { opacity }]}
    >
      <View
        style={[
          styles.toastBubble,
          {
            backgroundColor: colors.card,
            borderColor: colors[TOAST_TINT[variant]],
          },
        ]}
      >
        <View style={[styles.toastAccent, { backgroundColor: accent }]} />
        <View style={{ flex: 1 }}>
          {toast.title ? (
            <Text style={[styles.toastTitle, { color: colors.textPrimary }]}>{toast.title}</Text>
          ) : null}
          <Text style={[styles.toastText, { color: colors.textSecondary }]}>{toast.message}</Text>
        </View>
      </View>
    </Animated.View>
  );
};

export { FinoraFeedbackProvider };

const styles = StyleSheet.create({
  dialogLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  backdropPressable: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  dialogCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    gap: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 12,
  },
  dialogTitle: {
    fontFamily: FONT.bold,
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 23,
  },
  dialogMessage: {
    fontFamily: FONT.regular,
    fontSize: 13,
    lineHeight: 20,
  },
  dialogActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
  dialogButton: {
    minHeight: 44,
    minWidth: 96,
    borderRadius: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    borderWidth: 1,
  },
  dialogButtonText: {
    fontFamily: FONT.bold,
    fontSize: 14,
    fontWeight: '700',
  },
  toastWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'flex-end',
    padding: 16,
  },
  toastBubble: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    shadowColor: '#14382C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 4,
  },
  toastAccent: {
    width: 3,
    borderRadius: 2,
  },
  toastTitle: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 2,
  },
  toastText: {
    fontFamily: FONT.regular,
    fontSize: 12,
    lineHeight: 17,
  },
});
