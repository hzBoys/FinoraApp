/**
 * Self-check for the feedback policy that replaced `Alert.alert`.
 *   node --test src/views/components/feedback/feedbackPolicy.test.mjs
 * The point: a confirmation must never silently become a toast, and a report
 * must not force the user to dismiss a dialog.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFeedback, normalizeDialog } from './feedbackPolicy.ts';

test('a confirmation is a dialog', () => {
  assert.equal(
    classifyFeedback({ title: 'Arsipkan Akun', confirmLabel: 'Arsipkan', cancelLabel: 'Batal' }),
    'dialog'
  );
});

test('destructive without an explicit cancel still needs a decision', () => {
  assert.equal(classifyFeedback({ title: 'Hapus', destructive: true }), 'dialog');
});

test('a callback makes it a dialog even without a cancel label', () => {
  assert.equal(classifyFeedback({ title: 'Selesai', onConfirm: () => {} }), 'dialog');
});

test('a plain report is a toast', () => {
  assert.equal(classifyFeedback({ title: 'Transaksi Tersimpan' }), 'toast');
  assert.equal(
    classifyFeedback({ title: 'Transaksi Tersimpan', message: 'Rp25.000 tercatat' }),
    'toast'
  );
});

test('cancelLabel: null means acknowledge-only, so no cancel button renders', () => {
  const { actions, cancel, confirm } = normalizeDialog({
    title: 'Privasi & Keamanan',
    confirmLabel: 'Mengerti',
    cancelLabel: null,
  });
  assert.equal(actions.length, 1);
  assert.equal(cancel, null);
  assert.equal(confirm.label, 'Mengerti');
});

test('without cancelLabel the dialog is still acknowledge-only', () => {
  const { actions } = normalizeDialog({ title: 'Info', message: 'x' });
  assert.equal(actions.length, 1);
  assert.equal(actions[0].label, 'Mengerti');
});

test('confirm + cancel renders two buttons, confirm last and destructive-styled', () => {
  let confirmed = 0;
  const { actions, confirm, cancel } = normalizeDialog({
    title: 'Hapus Transaksi',
    confirmLabel: 'Hapus',
    cancelLabel: 'Batal',
    destructive: true,
    onConfirm: () => {
      confirmed += 1;
    },
  });

  assert.equal(actions.length, 2);
  assert.equal(actions[0].label, 'Batal');
  assert.equal(actions[1].label, 'Hapus');
  assert.equal(cancel.style, 'cancel');
  assert.equal(confirm.style, 'destructive');

  // The callback survives normalisation — this is what must not be lost.
  confirm.onPress();
  assert.equal(confirmed, 1);
});

test('explicit actions are preserved in order with their handlers', () => {
  const calls = [];
  const { actions, confirm, cancel } = normalizeDialog({
    title: 'Foto Profil',
    actions: [
      { label: 'Hapus Foto', style: 'destructive', onPress: () => calls.push('delete') },
      { label: 'Avatar 1', onPress: () => calls.push('a1') },
      { label: 'Avatar 2', onPress: () => calls.push('a2') },
    ],
  });

  assert.deepEqual(actions.map((a) => a.label), ['Hapus Foto', 'Avatar 1', 'Avatar 2']);
  assert.equal(confirm.label, 'Avatar 2', 'confirm is the last, as rendered');
  assert.equal(cancel, null, 'no cancel action supplied');

  actions.forEach((a) => a.onPress());
  assert.deepEqual(calls, ['delete', 'a1', 'a2']);
});
