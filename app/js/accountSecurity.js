/**
 * accountSecurity.js
 * Changing the password, signing out on every device and deleting the account (Settings > Account), and the sheet that asks for
 * the password again before anything a borrowed, signed-in device should not be able to do (also used for payouts: shop.js).
 */
import { api } from './api.js';
import { escapeHtml } from './dom.js';
import { clearSession, getSession, setSession } from './session.js';
import { openSheet } from './sheet.js';
import { showToast } from './ui.js';

/** One or two password boxes and a button. `onConfirm` gets the values; what it throws is shown in the sheet. */
function passwordSheet({ title, text, confirmLabel, fields, onConfirm }) {
  const sheet = openSheet({ title });
  sheet.body.innerHTML = `
    <p class="field-hint">${escapeHtml(text)}</p>
    ${fields.map(([label, autocomplete], i) => `<label class="field-label" for="confirm-password-${i}">${escapeHtml(label)}</label><input class="field-input" id="confirm-password-${i}" type="password" autocomplete="${autocomplete}">`).join('')}
    <p class="field-hint field-hint--error hidden" data-role="error"></p>
    <div class="sheet-actions"><button class="btn btn-secondary" type="button" data-role="cancel">Cancel</button><button class="btn btn-primary" type="button" data-role="confirm">${escapeHtml(confirmLabel)}</button></div>`;
  const inputs = [...sheet.body.querySelectorAll('input')];
  const error = sheet.body.querySelector('[data-role="error"]');
  const confirm = sheet.body.querySelector('[data-role="confirm"]');
  sheet.body.querySelector('[data-role="cancel"]').addEventListener('click', () => sheet.close());
  confirm.addEventListener('click', async () => {
    if (inputs.some((input) => !input.value)) return;
    confirm.disabled = true;
    error.classList.add('hidden');
    try {
      await onConfirm(...inputs.map((input) => input.value));   // called straight from the tap (a new tab may be opened)
      sheet.close();
    } catch (err) {
      error.textContent = err.offline ? "You're offline" : err.message || "Couldn't do that";
      error.classList.remove('hidden');
      confirm.disabled = false;
    }
  });
  inputs[0].focus();
}

export function askPassword({ title, text, confirmLabel, onConfirm }) {
  passwordSheet({ title, text, confirmLabel, fields: [['Password', 'current-password']], onConfirm });
}

export function initAccountSecurity() {
  document.getElementById('account-password-btn').addEventListener('click', () => passwordSheet({
    title: 'Change password',
    text: 'Every other device is signed out.',
    confirmLabel: 'Change it',
    fields: [['Current password', 'current-password'], ['New password (8 characters or more)', 'new-password']],
    onConfirm: async (password, next) => {
      const result = await api.changePassword(getSession().token, password, next);
      setSession(result.username, result.token);
      showToast('Password changed');
    },
  }));
  document.getElementById('account-signout-all-btn').addEventListener('click', async () => {
    try {
      await api.logoutEverywhere(getSession().token);
      clearSession();
      showToast('Signed out on every device');
    } catch (err) {
      showToast(err.message || "Couldn't do that", 3500);
    }
  });
  document.getElementById('account-delete-btn').addEventListener('click', () => askPassword({
    title: 'Delete account',
    text: 'This removes your account, listings, seller details and the copy of your collections kept online. It cannot be undone.',
    confirmLabel: 'Delete my account',
    onConfirm: async (password) => {
      await api.deleteAccount(getSession().token, password);
      clearSession();
      showToast('Your account was deleted', 3000);
    },
  }));
}
