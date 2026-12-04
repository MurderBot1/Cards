/**
 * ui.js — tiny shared UI helpers used by more than one module.
 */
let toastTimer = null;

export function showToast(message, duration = 2200) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), duration);
}
/** A toast with one button (e.g. "Undo") that runs `onAction` once; the toast goes away when it is pressed or after `duration`. */
export function showActionToast(message, label, onAction, duration = 6000) {
  const toast = document.getElementById('toast');
  toast.textContent = '';
  const text = document.createElement('span');
  text.textContent = `${message} `;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'toast-action';
  button.textContent = label;
  button.addEventListener('click', () => {
    clearTimeout(toastTimer);
    toast.classList.add('hidden');
    onAction();
  }, { once: true });
  toast.append(text, button);
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), duration);
}
