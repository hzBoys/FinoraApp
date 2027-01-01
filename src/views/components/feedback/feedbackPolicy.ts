/**
 * Pure decision logic for Finora feedback. Kept free of React/RN so the rules
 * that used to live implicitly inside `Alert.alert` call sites can be tested.
 */

export type DialogActionStyle = 'default' | 'cancel' | 'destructive';

export type DialogAction = {
  label: string;
  style?: DialogActionStyle;
  onPress?: () => void;
};

export type FinoraDialogOptions = {
  title: string;
  message?: string;
  confirmLabel?: string;
  /** `null` hides the cancel button (acknowledge-only dialog). */
  cancelLabel?: string | null;
  destructive?: boolean;
  onConfirm?: () => void;
  onCancel?: () => void;
  /** More than two choices (e.g. the avatar picker). Overrides confirm/cancel. */
  actions?: DialogAction[];
};

export type FinoraToastVariant = 'info' | 'success' | 'error';

export type FinoraToastOptions = {
  message: string;
  title?: string;
  variant?: FinoraToastVariant;
  /** ms on screen; defaults to 3000. */
  duration?: number;
};

export type FeedbackKind = 'dialog' | 'toast';

/**
 * A message needs a dialog when answering it *does* something: it has explicit
 * actions, a confirm handler, or offers a cancel. Everything else is a report
 * and becomes a toast, so the user is not forced to dismiss good news.
 */
export function classifyFeedback(options: FinoraDialogOptions): FeedbackKind {
  if (options.actions && options.actions.length > 0) return 'dialog';
  if (options.onConfirm || options.onCancel) return 'dialog';
  if (options.cancelLabel !== undefined && options.cancelLabel !== null) return 'dialog';
  if (options.destructive) return 'dialog';
  return 'toast';
}

export type NormalizedDialog = {
  /** Ordered actions; exactly the buttons the dialog renders. */
  actions: DialogAction[];
  /** The confirming action, always the last one (Finora fills primary on the right). */
  confirm: DialogAction | null;
  cancel: DialogAction | null;
};

/**
 * Turn the friendly options into the button list the dialog renders. Custom
 * `actions` win; otherwise confirm/cancel are derived, and a missing
 * `cancelLabel` means an acknowledge-only dialog with a single button.
 */
export function normalizeDialog(options: FinoraDialogOptions): NormalizedDialog {
  if (options.actions && options.actions.length > 0) {
    const actions = options.actions;
    return {
      actions,
      confirm: actions[actions.length - 1] ?? null,
      cancel: actions.find((a) => a.style === 'cancel') ?? null,
    };
  }

  const confirm: DialogAction = {
    label: options.confirmLabel ?? 'Mengerti',
    style: options.destructive ? 'destructive' : 'default',
    onPress: options.onConfirm,
  };

  const hasCancel = options.cancelLabel !== null && options.cancelLabel !== undefined;
  if (!hasCancel) {
    return { actions: [confirm], confirm, cancel: null };
  }

  const cancel: DialogAction = {
    label: options.cancelLabel as string,
    style: 'cancel',
    onPress: options.onCancel,
  };
  return { actions: [cancel, confirm], confirm, cancel };
}
