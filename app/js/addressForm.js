/**
 * addressForm.js
 * The shipping address fields, used by checkout and by the saved address in Settings. The values are checked with cleanShipTo()
 * (shopInput.js, the same rules as the account service).
 */
import { escapeHtml } from './dom.js';

/** "5551234567" -> "(555) 123-4567"; anything else (a +country code, a partial number) is only tidied. */
export function formatPhone(raw) {
  const text = String(raw || '');
  if (text.trim().startsWith('+')) return `+${text.replace(/\D/g, '').slice(0, 15)}`;
  const d = text.replace(/\D/g, '').slice(0, 10);
  if (d.length <= 3) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** "787011234" -> "78701-1234": digits only, a dash after the fifth. */
export function formatZip(raw) {
  const d = String(raw || '').replace(/\D/g, '').slice(0, 9);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

/** The fields, filled in from `a` (a saved address) when there is one. */
export function addressFormHtml(a) {
  const v = (key) => escapeHtml((a && a[key]) || '');
  return `<div class="address-form">
    <label class="field-label">Name on the parcel</label>
    <div class="address-anchor"><input class="field-input" data-f="name" type="text" name="ship-name" autocomplete="shipping name" maxlength="100" value="${v('name')}"></div>
    <label class="field-label">Address <span class="chip address-manual hidden" data-role="manual" role="status">Manual entry</span></label>
    <div class="address-anchor"><input class="field-input" data-f="line1" type="text" name="ship-line1" autocomplete="shipping address-line1" placeholder="Street address" maxlength="100" value="${v('line1')}"></div>
    <input class="field-input" data-f="line2" type="text" name="ship-line2" autocomplete="shipping address-line2" placeholder="Apartment, suite (optional)" maxlength="100" value="${v('line2')}">
    <div class="seller-row">
      <input class="field-input" data-f="city" type="text" name="ship-city" autocomplete="shipping address-level2" placeholder="City" maxlength="60" value="${v('city')}">
      <input class="field-input" data-f="region" type="text" name="ship-region" autocomplete="shipping address-level1" placeholder="State" maxlength="60" value="${v('region')}">
    </div>
    <div class="seller-row">
      <input class="field-input" data-f="postal" type="text" name="ship-postal" autocomplete="shipping postal-code" placeholder="ZIP code" maxlength="10" inputmode="numeric" value="${escapeHtml(formatZip(a && a.postal))}">
      <input class="field-input" data-f="phone" type="tel" name="ship-phone" autocomplete="shipping tel" placeholder="Phone (optional)" maxlength="30" value="${escapeHtml(formatPhone(a && a.phone))}" inputmode="tel">
    </div>
    <p class="field-hint">We ship within the United States for now.</p></div>`;
}

/**
 * Addresses worth offering while someone types: the one saved for next time and the seller profile's (their name, address and
 * phone), without repeats. Each is { name, phone, line1, line2, city, region, postal, country }.
 */
export function addressSuggestions(saved, seller) {
  const out = [];
  const seen = new Set();
  const add = (a) => {
    if (!a || !a.line1 || !a.city) return;
    const key = [a.name, a.line1, a.line2, a.city, a.postal].join('|').toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name: a.name || '', phone: a.phone || '', line1: a.line1, line2: a.line2 || '', city: a.city, region: a.region || '', postal: a.postal || '', country: 'US' });
  };
  add(saved);
  if (seller && seller.address && seller.address.country === 'US') add({ ...seller.address, name: seller.legalName, phone: seller.phone });
  return out;
}

/** The suggestions whose `field` ("name" or "line1") starts with what has been typed so far (and is not already all of it). */
export function matchSuggestions(suggestions, field, typed) {
  const t = String(typed || '').trim().toLowerCase();
  if (!t) return [];
  return (suggestions || []).filter((a) => {
    const value = String(a[field] || '').toLowerCase();
    return value.startsWith(t) && value !== t;
  });
}

/**
 * What the dropdown under a field shows for what has been typed: the saved addresses that match, then the ones the lookup found
 * (`found` is its answer, { results, unavailable }, or null while nothing has been asked). { rows, note }: `note` is a line of
 * words when there is nothing to pick (the lookup is down, or nothing matches).
 */
export function suggestionRows(saved, found, { max = 6 } = {}) {
  const rows = [...(saved || []), ...((found && found.results) || [])].slice(0, max);
  if (rows.length || !found) return { rows, note: '' };
  if (found.unavailable) return { rows, note: "Address suggestions aren't available right now: type the address in.", down: true };
  return { rows, note: 'No matching address found: type it in.' };
}

let dropdownCount = 0;

// A dropdown under `input` (a combobox): `show(rows, note)` draws it, the arrow keys move through it, Enter or a tap picks a row
// (`onPick(address)`), Escape or leaving the field closes it.
function makeDropdown(input, onPick) {
  const list = document.createElement('div');
  list.className = 'address-suggest hidden';
  list.setAttribute('role', 'listbox');
  list.id = `address-suggest-${++dropdownCount}`;
  input.parentElement.appendChild(list);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  let rows = [];
  let active = -1;
  const open = () => !list.classList.contains('hidden');
  const hide = () => {
    list.classList.add('hidden');
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  };
  const setActive = (i) => {
    active = rows.length ? (i + rows.length) % rows.length : -1;
    [...list.querySelectorAll('[role="option"]')].forEach((el, n) => {
      el.classList.toggle('is-active', n === active);
      el.setAttribute('aria-selected', String(n === active));
      if (n === active) input.setAttribute('aria-activedescendant', el.id);
    });
  };
  const show = (nextRows, note = '') => {
    rows = nextRows;
    active = -1;
    list.replaceChildren(...rows.map((a, n) => {
      const el = document.createElement('div');
      el.className = 'address-suggest-item';
      el.id = `${list.id}-${n}`;
      el.setAttribute('role', 'option');
      el.setAttribute('aria-selected', 'false');
      const main = document.createElement('span');
      main.className = 'address-suggest-main';
      main.textContent = a.place || a.line1;
      const sub = document.createElement('span');
      sub.className = 'address-suggest-sub';
      const where = `${a.city} ${a.region} ${a.postal}`.replace(/\s+/g, ' ').trim();
      sub.textContent = [a.place ? a.line1 : '', a.name || '', where].filter(Boolean).join(' · ');
      el.append(main, sub);
      el.addEventListener('mousedown', (e) => e.preventDefault());   // keep the focus in the field, so the tap is not lost to a blur
      el.addEventListener('click', () => { hide(); onPick(a); });
      return el;
    }));
    if (note) {
      const el = document.createElement('div');
      el.className = 'address-suggest-note';
      el.textContent = note;
      list.appendChild(el);
    }
    const any = rows.length > 0 || !!note;
    list.classList.toggle('hidden', !any);
    input.setAttribute('aria-expanded', String(any));
  };
  input.addEventListener('keydown', (e) => {
    if (!open()) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setActive(active < 0 ? (e.key === 'ArrowDown' ? 0 : -1) : active + (e.key === 'ArrowDown' ? 1 : -1)); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); const a = rows[active]; hide(); onPick(a); }
    else if (e.key === 'Escape') { e.stopPropagation(); hide(); }   // (closes this list, not the sheet the form is in)
  });
  input.addEventListener('blur', () => setTimeout(hide, 120));
  return { show, hide };
}

/**
 * Tidies the phone and ZIP as they are typed, and gives the name and street fields a dropdown: saved addresses that start with
 * what is typed, and (for the street, once a few characters are in and the typing pauses) the addresses `lookup(text)` finds.
 * While the lookup is down the street field is tagged "Manual entry" and no words are listed (`explainDown` lists them instead:
 * the saved address in Settings). `lookup` resolves { results, unavailable }. Picking a saved address fills every field; picking a found one fills the street,
 * city, state and ZIP. Call once after the fields are on the page. Returns { shown() } for tests: the rows now offered.
 */
export function wireAddressForm(root, suggestions = [], lookup = null, { explainDown = false } = {}) {
  const field = (key) => root.querySelector(`[data-f="${key}"]`);
  const tidy = (key, format) => {
    const el = field(key);
    if (el) el.addEventListener('input', () => { const next = format(el.value); if (next !== el.value) el.value = next; });
  };
  tidy('phone', formatPhone);
  tidy('postal', formatZip);
  if (!suggestions.length && !lookup) return { shown: () => [] };
  const fill = (a) => {
    for (const key of ['name', 'phone', 'line1', 'line2', 'city', 'region', 'postal']) {
      if (!(key in a)) continue;
      const el = field(key);
      if (el) el.value = key === 'phone' ? formatPhone(a[key]) : key === 'postal' ? formatZip(a[key]) : a[key] || '';
    }
    const next = field('line2');
    if (next) next.focus();   // the street is done: on to the apartment
  };
  let shown = [];
  const menus = {};
  for (const key of ['name', 'line1']) {
    const input = field(key);
    if (input && input.parentElement) menus[key] = makeDropdown(input, fill);
  }
  let timer = 0;
  let asked = 0;
  const onType = (key) => {
    const menu = menus[key];
    if (!menu) return;
    const saved = matchSuggestions(suggestions, key, field(key).value);
    shown = saved;
    menu.show(saved);
    clearTimeout(timer);
    ++asked;   // whatever was being looked up for earlier typing is out of date now
    const typed = key === 'line1' ? field('line1').value.trim() : '';
    if (!lookup || typed.length < 5) return;
    const ticket = asked;
    timer = setTimeout(async () => {
      let found;
      try { found = await lookup(typed); } catch (e) { found = { results: [], unavailable: true }; }
      if (ticket !== asked) return;   // the person kept typing: this answer is stale
      const view = suggestionRows(saved, found && Array.isArray(found.results) ? found : { results: [], unavailable: true });
      shown = view.rows;
      const down = !!(found && found.unavailable) || !found || !Array.isArray(found.results);
      const manual = root.querySelector('[data-role="manual"]');
      if (manual && !explainDown) manual.classList.toggle('hidden', !down);
      menu.show(view.rows, down && !explainDown ? '' : view.note);
    }, 350);
  };
  for (const key of Object.keys(menus)) field(key).addEventListener('input', () => onType(key));
  return { shown: () => shown };
}

/** The values typed into the fields inside `root`. */
export function readAddressForm(root) {
  const get = (key) => {
    const el = root.querySelector(`[data-f="${key}"]`);
    return el ? el.value : '';
  };
  return { name: get('name'), phone: get('phone'), line1: get('line1'), line2: get('line2'), city: get('city'), region: get('region'), postal: get('postal'), country: 'US' };
}

/** One line for a saved address: "Julie Buyer, 9 Buyer Lane, Austin TX 78701". */
export function addressLine(a) {
  if (!a) return '';
  return [a.name, a.line1, a.line2, `${a.city} ${a.region} ${a.postal}`.trim()].filter(Boolean).join(', ');
}
