/**
 * newCondition.js — the condition cards are given when they are added to a list (a setting kept on this device).
 */
import { CONDITIONS, DEFAULT_CONDITION } from './api.js';

export const NEW_CONDITION_KEY = 'binder_new_condition';

/** A stored value, or the default when it is not a condition this version knows. */
export function parseNewCondition(value, conditions = CONDITIONS, fallback = DEFAULT_CONDITION) {
  return conditions.includes(value) ? value : fallback;
}

export function newCondition() {
  try { return parseNewCondition(localStorage.getItem(NEW_CONDITION_KEY)); } catch { return DEFAULT_CONDITION; }
}

export function setNewCondition(value) {
  try { localStorage.setItem(NEW_CONDITION_KEY, parseNewCondition(value)); } catch { /* not remembered */ }
}

/** Fills the Settings drop-down and keeps the choice (and the row's line in the settings list) up to date. */
export function initNewConditionSetting() {
  const select = document.getElementById('new-condition');
  if (!select) return;
  select.innerHTML = CONDITIONS.map((c) => `<option value="${c}">${c}</option>`).join('');
  select.value = newCondition();
  select.addEventListener('change', () => {
    setNewCondition(select.value);
    window.dispatchEvent(new CustomEvent('binder:new-condition-changed'));
  });
}
