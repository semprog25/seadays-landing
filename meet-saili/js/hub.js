(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const dialog = byId('planner');
  const back = byId('plan-back');
  const title = byId('plan-title');
  const menu = byId('tools');
  const choices = Array.from(menu.querySelectorAll('[data-tool]'));
  let panel = menu;

  function selectTool(id) {
    const choice = choices.find(button => button.dataset.tool === id);
    const previous = choices.find(button => button.dataset.tool === panel.id);
    panel.hidden = true;
    panel = choice ? byId(id) : menu;
    panel.hidden = false;
    title.textContent = choice ? choice.textContent : 'Plan with Saili';
    back.hidden = !choice;
    byId('plan-subtitle').hidden = !!choice;
    dialog.querySelector('.plan-body').scrollTop = 0;
    if (dialog.open) (choice ? title : previous || title).focus();
  }

  function bindOpener(opener, tool) {
    opener.hidden = false;
    opener.onclick = () => {
      selectTool(tool);
      // Native dialog dismissal restores the focused control, including on touch.
      opener.focus({ preventScroll: true });
      dialog.showModal();
    };
  }
  bindOpener(byId('plan-open'), 'tools');
  bindOpener(byId('boarding-open'), 'boarding');
  byId('plan-close').onclick = () => dialog.close();
  back.onclick = () => selectTool('tools');
  dialog.addEventListener('click', event => {
    const button = event.target.closest('[data-tool]');
    if (button) selectTool(button.dataset.tool);
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    }
  });
  byId('next').onclick = event => {
    const hash = event.currentTarget.hash;
    if (hash === '#boarding' || hash === '#tools') {
      event.preventDefault();
      selectTool(hash.slice(1));
    }
  };

  const prefix = 'seadays.meet-saili.v1.';
  function unavailable() {
    byId('storage').textContent = 'Browser storage unavailable. Changes may be lost when you leave this page.';
  }
  function read(key) {
    try {
      return JSON.parse(localStorage.getItem(prefix + key));
    } catch {
      unavailable();
      return null;
    }
  }
  function save(key, value) {
    try {
      if (value === null) localStorage.removeItem(prefix + key);
      else localStorage.setItem(prefix + key, JSON.stringify(value));
    } catch {
      unavailable();
    }
  }

  const form = byId('trip');
  const date = byId('departure');
  const name = byId('nickname');
  let trip = read('trip');
  date.value = trip?.date || '';
  if (!date.validity.valid || typeof trip?.name !== 'string') trip = null;
  let timer;

  function countdown() {
    clearTimeout(timer);
    const now = new Date();
    // Compare calendar labels in UTC so a local 23 or 25 hour day still counts as one.
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const sailing = trip && new Date(trip.date + 'T00:00:00Z');
    const days = (sailing - today) / 86400000;
    byId('voyage').textContent = trip ? trip.name || 'My cruise' : 'When do we sail?';
    byId('remaining').textContent = !trip ? '' : days < 0 ? 'Departure passed' :
      days === 0 ? 'Sailing today!' : days === 1 ? '1 day to go' : days + ' days to go';
    byId('tip').textContent = !trip ? 'Pick a date and I’ll count down with you.' :
      days < 0 ? 'What a voyage! Edit your cruise when you have a new date.' :
      days === 0 ? 'Bon voyage! Keep your boarding pass handy.' :
      days === 1 ? 'Tomorrow we sail! Set an alarm for your transfer.' :
      days <= 7 ? 'The last week! Shall we check the carry-on?' :
      days <= 30 ? 'Getting close! Let’s plan the route back from each port.' :
      'Plenty of time to dream. Which port shall we explore first?';
    byId('sailing-date').textContent = trip ?
      sailing.toLocaleDateString(undefined, { dateStyle: 'long', timeZone: 'UTC' }) : '';
    if (trip && !document.hidden) {
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(countdown, midnight - now + 50);
    }
  }
  function showForm(editing) {
    form.hidden = !editing;
    byId('saved').hidden = editing;
    byId('cancel').hidden = !trip;
    name.value = trip?.name || '';
    date.value = trip?.date || '';
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    trip = { date: date.value, name: name.value.trim() };
    save('trip', trip);
    countdown();
    showForm(false);
    byId('edit').focus();
  });
  byId('edit').onclick = () => { showForm(true); name.focus(); };
  byId('cancel').onclick = () => { showForm(false); byId('edit').focus(); };
  byId('clear').onclick = () => {
    if (!confirm('Remove the cruise name and date? Your checklists will stay as they are.')) return;
    trip = null;
    save('trip', null);
    countdown();
    showForm(true);
    name.focus();
  };
  document.addEventListener('visibilitychange', countdown);
  window.addEventListener('pageshow', countdown);
  showForm(!trip);
  countdown();

  const steps = {
    documents: ['Review the boarding steps', '#boarding'],
    packing: ['Build your packing list', '/checklist/#packing-assistant'],
    budget: ['Estimate your budget', '/cruise-budget-planner/'],
    ports: ['Plan a port day', '/port-day-planner/'],
    boarding: ['Open your embarkation checklist', '#boarding']
  };
  function checklist(id) {
    const section = byId(id);
    const boxes = Array.from(section.querySelectorAll('input[type=checkbox]'));
    const saved = read(id);
    boxes.forEach(box => { box.checked = Array.isArray(saved) && saved.includes(box.value); });
    function update() {
      const done = boxes.filter(box => box.checked);
      const bar = section.querySelector('progress');
      bar.max = boxes.length;
      bar.value = done.length;
      section.querySelector('.score').textContent =
        done.length + ' of ' + boxes.length + ' tasks complete · ' + Math.round(bar.position * 100) + '%';
      if (id === 'readiness') {
        const first = boxes.find(box => !box.checked);
        const link = byId('next');
        const [label, href] = first ? steps[first.value] : ['Revisit your plans', '#tools'];
        link.textContent = label + ' →';
        link.href = href;
      }
      return done.map(box => box.value);
    }
    section.addEventListener('change', () => save(id, update()));
    update();
    return () => {
      if (!confirm('Uncheck all embarkation tasks?')) return;
      boxes.forEach(box => { box.checked = false; });
      update();
      save(id, null);
    };
  }
  checklist('readiness');
  byId('reset').onclick = checklist('boarding');
  byId('print').onclick = () => window.print();
})();
