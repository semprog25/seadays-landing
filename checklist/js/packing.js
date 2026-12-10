(function () {
  'use strict';

  const section = document.getElementById('packing-assistant');
  const workspace = section.querySelector('.cl-pack-workspace');
  const templates = {
    essentials: ['Passport or ID', 'Cruise tickets', 'Wallet or cash', 'Phone and charger', 'Medications', 'Toiletries kit', 'Sunscreen', 'Sunglasses'],
    beach: ['Swimsuit', 'Beach towel', 'Flip-flops', 'Sun hat', 'Waterproof phone case', 'Cover-up', 'Beach bag', 'Water bottle'],
    cold: ['Warm jacket', 'Thermal layers', 'Gloves', 'Warm hat', 'Scarf', 'Waterproof boots', 'Wool socks', 'Umbrella'],
    formal: ['Evening gown or suit', 'Dress shoes', 'Jewelry or accessories', 'Evening bag', 'Tie or bow tie', 'Dress socks'],
  };
  const storageKey = 'seadays_packing_list_v1';
  const storageNotice = section.querySelector('.cl-pack-storage');
  const form = section.querySelector('#packing-add');
  const input = section.querySelector('#packing-name');
  const feedback = section.querySelector('#packing-feedback');
  const list = section.querySelector('#packing-items');
  const rowTemplate = section.querySelector('#packing-item-row');
  const empty = section.querySelector('#packing-empty');
  const count = section.querySelector('#packing-count');
  const progress = section.querySelector('#packing-progress');
  const print = section.querySelector('#packing-print');
  const reset = section.querySelector('#packing-reset');
  const clear = section.querySelector('#packing-clear');
  const maxLength = input.maxLength;
  const items = loadItems();

  function tidy(name) {
    return name.trim().replace(/\s+/gu, ' ');
  }

  function nameKey(name) {
    return tidy(name.normalize('NFKC')).toLowerCase();
  }

  function loadItems() {
    let saved;
    try {
      saved = window.localStorage.getItem(storageKey);
    } catch {
      storageNotice.textContent = 'Browser storage is unavailable. Your changes will last until you leave or reload this page.';
      return [];
    }
    if (saved === null) return [];

    let records;
    try {
      records = JSON.parse(saved);
    } catch {
      records = null;
    }
    if (!Array.isArray(records)) {
      storageNotice.textContent = 'Your saved list couldn’t be read. You can start a new list.';
      return [];
    }

    const names = new Set();
    const restored = [];
    for (const record of records) {
      if (!record || typeof record.name !== 'string' || typeof record.packed !== 'boolean') continue;
      const name = tidy(record.name);
      const key = nameKey(name);
      if (!name || name.length > maxLength || names.has(key)) continue;
      names.add(key);
      restored.push({ name, packed: record.packed });
    }
    if (restored.length !== records.length) {
      storageNotice.textContent = 'Some saved items couldn’t be restored. Your remaining items are shown here.';
    }
    return restored;
  }

  function setStorageNotice(message) {
    if (storageNotice.textContent !== message) storageNotice.textContent = message;
  }

  function save() {
    try {
      if (items.length) window.localStorage.setItem(storageKey, JSON.stringify(items));
      else window.localStorage.removeItem(storageKey);
      setStorageNotice('Your list is saved in this browser.');
    } catch {
      setStorageNotice('Changes couldn’t be saved in this browser. You can still use or print your list before leaving.');
    }
  }

  function updateProgress() {
    const packed = items.filter(item => item.packed).length;
    count.textContent = packed + ' of ' + items.length + ' packed';
    progress.max = items.length || 1;
    progress.value = packed;
    empty.hidden = items.length > 0;
    print.disabled = items.length === 0;
    clear.disabled = items.length === 0;
    reset.disabled = packed === 0;
  }

  function validName(field, editingItem) {
    field.setCustomValidity('');
    const name = tidy(field.value);
    const key = nameKey(name);
    if (!key) {
      field.setCustomValidity('Enter an item name.');
    } else if (items.some(item => item !== editingItem && nameKey(item.name) === key)) {
      field.setCustomValidity('That item is already on your list.');
    } else {
      return name;
    }
    field.reportValidity();
    return null;
  }

  function startEdit(row, label, actions, item, editButton) {
    const editor = document.createElement('form');
    editor.className = 'cl-pack-editor';
    editor.noValidate = true;
    const field = document.createElement('input');
    field.type = 'text';
    field.required = true;
    field.maxLength = maxLength;
    field.autocomplete = 'off';
    field.setAttribute('aria-label', 'Rename ' + item.name);
    field.value = item.name;
    const commit = document.createElement('button');
    commit.type = 'submit';
    commit.className = 'cl-pack-button cl-pack-primary';
    commit.textContent = 'Save';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'cl-pack-button';
    cancel.textContent = 'Cancel';
    editor.append(field, commit, cancel);
    actions.hidden = true;
    row.classList.add('cl-pack-editing');
    row.append(editor);
    field.focus();
    field.select();

    function closeEditor() {
      editor.remove();
      row.classList.remove('cl-pack-editing');
      actions.hidden = false;
      editButton.focus();
    }

    field.addEventListener('input', () => field.setCustomValidity(''));
    cancel.addEventListener('click', closeEditor);
    editor.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeEditor();
      }
    });
    editor.addEventListener('submit', event => {
      event.preventDefault();
      const name = validName(field, item);
      if (name === null) return;
      item.name = name;
      label.querySelector('span').textContent = name;
      editButton.setAttribute('aria-label', 'Edit ' + name);
      row.querySelector('[data-packing-remove]').setAttribute('aria-label', 'Remove ' + name);
      save();
      feedback.textContent = 'Item updated.';
      closeEditor();
    });
  }

  function appendRow(item) {
    const row = rowTemplate.content.firstElementChild.cloneNode(true);
    const label = row.querySelector('.cl-pack-check');
    const checkbox = label.querySelector('input');
    const actions = row.querySelector('.cl-pack-item-actions');
    const edit = actions.querySelector('[data-packing-edit]');
    const remove = actions.querySelector('[data-packing-remove]');
    checkbox.checked = item.packed;
    label.querySelector('span').textContent = item.name;
    edit.setAttribute('aria-label', 'Edit ' + item.name);
    remove.setAttribute('aria-label', 'Remove ' + item.name);

    checkbox.addEventListener('change', () => {
      item.packed = checkbox.checked;
      save();
      updateProgress();
    });
    edit.addEventListener('click', () => startEdit(row, label, actions, item, edit));
    remove.addEventListener('click', () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      const focusTarget = next?.querySelector('.cl-pack-editor input') || next?.querySelector('.cl-pack-check input') || input;
      items.splice(items.indexOf(item), 1);
      row.remove();
      save();
      updateProgress();
      feedback.textContent = 'Item removed.';
      focusTarget.focus();
    });
    list.append(row);
  }

  function addItem(name) {
    const item = { name, packed: false };
    items.push(item);
    appendRow(item);
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const name = validName(input);
    if (name === null) return;
    addItem(name);
    input.value = '';
    input.focus();
    save();
    updateProgress();
    feedback.textContent = 'Item added.';
  });
  input.addEventListener('input', () => input.setCustomValidity(''));

  for (const button of section.querySelectorAll('[data-packing-template]')) {
    button.addEventListener('click', () => {
      const existing = new Set(items.map(item => nameKey(item.name)));
      const additions = templates[button.dataset.packingTemplate].filter(name => !existing.has(nameKey(name)));
      for (const name of additions) addItem(name);
      if (additions.length) {
        save();
        updateProgress();
      }
      feedback.textContent = additions.length
        ? additions.length + (additions.length === 1 ? ' item added from ' : ' items added from ') + button.textContent + '.'
        : 'All items from ' + button.textContent + ' are already on your list.';
    });
  }

  reset.addEventListener('click', () => {
    for (const item of items) item.packed = false;
    for (const checkbox of list.querySelectorAll('.cl-pack-check input')) checkbox.checked = false;
    save();
    updateProgress();
    feedback.textContent = 'All items are now unchecked.';
    clear.focus();
  });
  clear.addEventListener('click', () => {
    if (!window.confirm('Clear every item from your packing list?')) return;
    items.length = 0;
    list.replaceChildren();
    save();
    updateProgress();
    feedback.textContent = 'Packing list cleared.';
    input.focus();
  });
  print.addEventListener('click', () => window.print());

  for (const item of items) appendRow(item);
  updateProgress();
  workspace.hidden = false;
  section.querySelector('#packing-load-note').hidden = true;
})();
