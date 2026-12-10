(function () {
  'use strict';

  const STORAGE_KEY = 'seadays_cruise_budget_v1';
  const MODES = ['party', 'person', 'included'];

  function parseCount(value) {
    const text = value.trim();
    if (!/^\d{1,3}$/.test(text) || Number(text) < 1) return null;
    return BigInt(text);
  }

  function parseAmount(value, digits) {
    const text = value.trim();
    if (!text) return 0n;
    if (!/^(?:\d{1,12}(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(text)) return null;
    const [whole, fraction = ''] = text.split(/[.,]/);
    if (fraction.length > digits) return null;
    return BigInt((whole || '0') + fraction.padEnd(digits, '0'));
  }

  function roundAverage(amount, divisor) {
    return (amount + divisor / 2n) / divisor;
  }

  function calculateBudget(draft, digits) {
    const passengers = parseCount(draft.passengers);
    const nights = parseCount(draft.nights);
    let party = 0n;
    let hasAmount = false;

    const entries = Object.entries(draft.expenses).map(([id, { amount, mode }]) => {
      if (mode === 'included') return { id, mode, amount: 0n, partyCost: 0n };
      const minor = parseAmount(amount, digits);
      if (minor === null) return { id, mode, amount: null, partyCost: null };
      if (amount.trim()) hasAmount = true;
      const partyCost = mode === 'person' && passengers !== null ? minor * passengers : minor;
      party += partyCost;
      return { id, mode, amount: minor, partyCost };
    });

    const ready = passengers !== null && nights !== null && hasAmount && entries.every(entry => entry.amount !== null);
    return {
      passengers, nights, entries, ready,
      party: ready ? party : null,
      person: ready ? roundAverage(party, passengers) : null,
      night: ready ? roundAverage(party, nights) : null,
    };
  }

  function currencyFormatter(currency) {
    const format = new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'code' });
    const digits = format.resolvedOptions().maximumFractionDigits;
    const scale = 10n ** BigInt(digits);
    return {
      digits,
      money(minor) {
        const fractional = (minor % scale).toString().padStart(digits, '0');
        return format.formatToParts(minor / scale)
          .map(part => part.type === 'fraction' ? fractional : part.value)
          .join('');
      },
    };
  }

  function restoreDraft(saved, defaults, currencies) {
    if (saved === null) return { draft: defaults, recovered: false };
    let data;
    try {
      data = JSON.parse(saved);
    } catch {
      return { draft: defaults, recovered: true };
    }
    if (!data || !data.expenses || typeof data.expenses !== 'object' || Array.isArray(data.expenses)) {
      return { draft: defaults, recovered: true };
    }
    let recovered = false;
    const draft = { ...defaults, expenses: { ...defaults.expenses } };

    for (const field of ['passengers', 'nights']) {
      if (typeof data[field] === 'string' && parseCount(data[field]) !== null) draft[field] = data[field];
      else recovered = true;
    }
    if (currencies.includes(data.currency)) draft.currency = data.currency;
    else recovered = true;

    for (const id of Object.keys(defaults.expenses)) {
      const row = data.expenses[id];
      if (row && MODES.includes(row.mode) && typeof row.amount === 'string' && parseAmount(row.amount, 3) !== null) {
        draft.expenses[id] = { amount: row.amount, mode: row.mode };
      } else {
        recovered = true;
      }
    }
    return { draft, recovered };
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { STORAGE_KEY, parseCount, parseAmount, calculateBudget, currencyFormatter, restoreDraft };
    return;
  }

  const section = document.getElementById('cruise-budget-calculator');
  const get = id => section.querySelector('#budget-' + id);
  const fields = { currency: get('currency'), passengers: get('passengers'), nights: get('nights') };
  const totals = { party: get('party-total'), person: get('person-total'), night: get('night-total') };
  const rows = new Map(Array.from(section.querySelectorAll('[data-budget-expense]'), row => [
    row.dataset.budgetExpense,
    { input: row.querySelector('input'), select: row.querySelector('select'), label: row.querySelector('label').textContent },
  ]));
  const workspace = section.querySelector('.budget-workspace');
  const storageNotice = get('storage');
  const summaryNote = get('summary-note');
  const printButton = get('print');
  const printSheet = get('print-sheet');
  const printRows = get('print-rows');

  function newDraft() {
    return {
      currency: 'USD', passengers: '1', nights: '1',
      expenses: Object.fromEntries([...rows.keys()].map(id => [id, { mode: 'party', amount: '' }])),
    };
  }

  function notify(element, message) {
    if (element.textContent !== message) element.textContent = message;
  }

  function loadDraft() {
    const defaults = newDraft();
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      const currencies = Array.from(fields.currency.options, option => option.value);
      const { draft, recovered } = restoreDraft(saved, defaults, currencies);
      if (recovered) notify(storageNotice, 'Part of your saved budget couldn’t be read. Review the entries shown.');
      return draft;
    } catch {
      notify(storageNotice, 'Browser storage is unavailable. You can still calculate or print this budget.');
      return defaults;
    }
  }

  function saveDraft(draft) {
    try {
      if (draft) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
      else window.localStorage.removeItem(STORAGE_KEY);
      notify(storageNotice, 'Your budget stays in this browser.');
    } catch {
      notify(storageNotice, 'Changes couldn’t be saved here. You can still calculate or print this budget.');
    }
  }

  function readDraft() {
    return {
      currency: fields.currency.value,
      passengers: fields.passengers.value,
      nights: fields.nights.value,
      expenses: Object.fromEntries([...rows].map(([id, { input, select }]) => [
        id, { amount: input.value, mode: select.value },
      ])),
    };
  }

  function showDraft(draft) {
    for (const [key, field] of Object.entries(fields)) field.value = draft[key];
    for (const [id, { input, select }] of rows) {
      input.value = draft.expenses[id].amount;
      select.value = draft.expenses[id].mode;
    }
  }

  function refresh(draft) {
    const { digits, money } = currencyFormatter(draft.currency);
    const result = calculateBudget(draft, digits);
    const invalidCount = result.passengers === null || result.nights === null;
    const countError = get('count-error');
    markInvalid(fields.passengers, result.passengers === null, countError.id);
    markInvalid(fields.nights, result.nights === null, countError.id);
    countError.hidden = !invalidCount;
    for (const entry of result.entries) {
      const { input } = rows.get(entry.id);
      input.disabled = entry.mode === 'included';
      const error = get(entry.id + '-error');
      markInvalid(input, entry.amount === null, error.id);
      error.hidden = entry.amount !== null;
      if (!error.hidden) {
        error.textContent = digits === 0
          ? 'Enter a whole amount with up to 12 digits. Leave out signs and separators.'
          : 'Enter a nonnegative amount with up to ' + digits + ' decimal places and 12 whole digits. Leave out thousands separators.';
      }
    }
    for (const [key, output] of Object.entries(totals)) {
      notify(output, result.ready ? money(result[key]) : '—');
    }
    const invalid = invalidCount || result.entries.some(entry => entry.amount === null);
    let status = 'Enter an expense to see your totals.';
    if (invalid) {
      status = 'Correct the highlighted entries to see your totals.';
    } else if (result.ready) {
      status = 'Whole party ' + money(result.party) + ', per person ' + money(result.person) + ', per night ' + money(result.night) + '.';
    }
    notify(summaryNote, status);
    summaryNote.classList.toggle('visually-hidden', result.ready);
    printButton.disabled = !result.ready;
    return { result, money, invalid };
  }

  function markInvalid(field, invalid, errorId) {
    if (invalid) {
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', errorId);
    } else {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
  }

  function printBudget() {
    const draft = readDraft();
    const { result, money } = refresh(draft);
    printSheet.hidden = !result.ready;
    const heading = get('print-trip');
    const printedTotals = get('print-totals');
    if (!result.ready) return;
    heading.textContent = draft.currency + ' · ' + result.passengers + ' passengers · ' + result.nights + ' cruise nights';
    printedTotals.replaceChildren();
    printRows.replaceChildren();

    for (const [label, amount] of [['Whole party', result.party], ['Per person (average)', result.person], ['Per night (whole party)', result.night]]) {
      const term = document.createElement('dt');
      const value = document.createElement('dd');
      term.textContent = label;
      value.textContent = money(amount);
      printedTotals.append(term, value);
    }
    for (const entry of result.entries) {
      if (entry.mode !== 'included' && !draft.expenses[entry.id].amount.trim()) continue;
      const { label, select } = rows.get(entry.id);
      const line = document.createElement('tr');
      for (const content of [label, select.selectedOptions[0].textContent,
        entry.mode === 'included' ? '—' : money(entry.amount), money(entry.partyCost)]) {
        const cell = document.createElement(line.children.length === 0 ? 'th' : 'td');
        if (line.children.length === 0) cell.scope = 'row';
        cell.textContent = content;
        line.append(cell);
      }
      printRows.append(line);
    }
  }

  refreshAfterLoad();
  workspace.addEventListener('input', () => {
    const draft = readDraft();
    const { invalid } = refresh(draft);
    // Keep invalid edits in view without overwriting the last valid saved budget.
    if (invalid) {
      notify(storageNotice, 'Complete the invalid entries to save your changes.');
    } else {
      for (const row of Object.values(draft.expenses)) {
        if (row.mode === 'included' && parseAmount(row.amount, 3) === null) row.amount = '';
      }
      saveDraft(draft);
    }
  });

  get('reset').addEventListener('click', () => {
    if (!window.confirm('Reset this cruise budget and clear its saved entries?')) return;
    const draft = newDraft();
    showDraft(draft);
    refresh(draft);
    saveDraft(null);
    fields.currency.focus();
  });
  printButton.addEventListener('click', () => {
    printBudget();
    window.print();
  });
  window.addEventListener('beforeprint', printBudget);

  function refreshAfterLoad() {
    const draft = loadDraft();
    showDraft(draft);
    refresh(draft);
    workspace.hidden = false;
    get('load').hidden = true;
  }
})();
