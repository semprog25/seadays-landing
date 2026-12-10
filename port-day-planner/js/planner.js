'use strict';

(function () {
  const storageKey = 'seadays_port_day_plan_v1';
  const maxActivities = 20;
  const maxDraftSize = 16_000;
  const minute = 60_000;
  const events = [
    ['arrival', 'Arrival'],
    ['allAboard', 'All aboard'],
    ['departure', 'Departure'],
  ];
  const durations = [
    ['outbound', 'Outbound travel'],
    ['returnTravel', 'Return travel'],
    ['buffer', 'Return buffer'],
  ];
  const stopFields = ['name', 'duration', 'transfer'];
  const fieldIds = [
    'port-name',
    ...events.flatMap(([field]) => [field, field + 'Offset']),
    ...durations.map(([field]) => field),
  ];
  const blankPlan = () => ({
    ...Object.fromEntries(fieldIds.map(field => [field, ''])),
    useOffsets: false,
    activities: [],
  });
  const blankStop = () => ({ name: '', duration: '', transfer: '' });

  function clockMinutes(value) {
    // Interpret the entered civil date/time on a fixed clock, never the device zone.
    if (!/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
    const time = Date.parse(value + ':00Z');
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 16) !== value) return null;
    return time / minute;
  }

  function offsetMinutes(value) {
    const match = /^([+\-−])(\d{2}):([0-5]\d)$/.exec(value.trim());
    if (!match) return null;
    const minutes = (Number(match[2]) * 60 + Number(match[3])) * (match[1] === '+' ? 1 : -1);
    return minutes >= -720 && minutes <= 840 ? minutes : null;
  }

  function wholeMinutes(value, minimum) {
    if (!/^\d{1,4}$/.test(value.trim())) return null;
    const minutes = Number(value);
    return minutes >= minimum ? minutes : null;
  }

  const invalid = (field, message) => ({ field, message });

  function calculatePlan(plan) {
    const times = {};
    let displayOffset = 0;
    for (const [field, label] of events) {
      const clock = clockMinutes(plan[field]);
      if (clock === null) return invalid(field, label + ' needs a valid date and time.');
      const offset = plan.useOffsets ? offsetMinutes(plan[field + 'Offset']) : 0;
      if (offset === null) {
        return invalid(field + 'Offset', label + ' needs a signed UTC offset between −12:00 and +14:00.');
      }
      times[field] = clock - offset;
      if (field === 'allAboard') displayOffset = offset;
    }
    if (times.allAboard <= times.arrival) return invalid('allAboard', 'All aboard must be after arrival.');
    if (times.departure < times.allAboard) return invalid('departure', 'Departure must be at or after all aboard.');

    const travel = {};
    for (const [field, label] of durations) {
      const minimum = field === 'buffer' ? 1 : 0;
      const value = wholeMinutes(plan[field], minimum);
      if (value === null) return invalid(field, label + ' needs a whole number from ' + minimum + ' to 9999.');
      travel[field] = value;
    }

    let cursor = times.arrival + travel.outbound;
    const stops = [];
    for (const [index, activity] of plan.activities.entries()) {
      const label = 'Activity ' + (index + 1);
      const field = 'activity-' + index + '-';
      const name = activity.name.trim();
      if (!name) return invalid(field + 'name', label + ' needs a name.');
      const duration = wholeMinutes(activity.duration, 1);
      if (duration === null) return invalid(field + 'duration', label + ' needs 1 to 9999 whole minutes at the stop.');
      const transfer = index === 0 ? 0 : wholeMinutes(activity.transfer, 0);
      if (transfer === null) {
        return invalid(field + 'transfer', label + ' needs a whole travel estimate from 0 to 9999 minutes.');
      }
      const start = cursor + transfer;
      cursor = start + duration;
      stops.push({ name, start, end: cursor });
    }

    const target = times.allAboard - travel.buffer;
    const leave = target - travel.returnTravel;
    const shipReturn = cursor + travel.returnTravel;
    return { target, leave, shipReturn, spare: target - shipReturn, stops, displayOffset };
  }

  function restorePlan(raw) {
    if (raw === null) return { plan: blankPlan(), recovered: false };
    if (raw.length > maxDraftSize) return { plan: blankPlan(), recovered: true };
    try {
      const plan = JSON.parse(raw);
      if (!plan || typeof plan.useOffsets !== 'boolean'
          || !fieldIds.every(field => typeof plan[field] === 'string')
          || !Array.isArray(plan.activities) || plan.activities.length > maxActivities
          || !plan.activities.every(stop => stop && stopFields.every(field => typeof stop[field] === 'string'))) {
        return { plan: blankPlan(), recovered: true };
      }
      return { plan, recovered: false };
    } catch {
      return { plan: blankPlan(), recovered: true };
    }
  }

  function formatTime(value, offset) {
    const date = new Date((value + offset) * minute);
    const day = date.toLocaleDateString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
    });
    return day + ' · ' + date.toISOString().slice(11, 16);
  }

  function formatOffset(offset) {
    const absolute = Math.abs(offset);
    const hours = String(Math.floor(absolute / 60)).padStart(2, '0');
    const minutes = String(absolute % 60).padStart(2, '0');
    return 'UTC' + (offset < 0 ? '−' : '+') + hours + ':' + minutes;
  }

  function mount(form) {
    const byId = id => document.getElementById(id);
    const activities = byId('port-activities');
    const add = byId('port-add');
    const storage = byId('port-storage');
    const status = byId('port-status');
    const projection = byId('port-projection');
    const startingStatus = status.textContent;
    let checked = false;

    function announce(element, message) {
      if (element.textContent !== message) element.textContent = message;
    }

    function readForm() {
      return {
        ...Object.fromEntries(fieldIds.map(field => [field, byId(field).value])),
        useOffsets: byId('useOffsets').checked,
        activities: [...activities.children].map(stop =>
          Object.fromEntries(stopFields.map(field => [field, stop.querySelector('[data-field="' + field + '"]').value]))
        ),
      };
    }

    function syncOffsets() {
      const enabled = byId('useOffsets').checked;
      byId('port-offsets').hidden = !enabled;
      for (const [field] of events) byId(field + 'Offset').disabled = !enabled;
    }

    function syncActivities() {
      for (const [index, stop] of [...activities.children].entries()) {
        const label = 'Activity ' + (index + 1);
        stop.querySelector('legend').textContent = label;
        stop.querySelector('[data-remove]').setAttribute('aria-label', 'Remove activity ' + (index + 1));
        for (const input of stop.querySelectorAll('input')) input.id = 'activity-' + index + '-' + input.dataset.field;
        const transfer = stop.querySelector('[data-field="transfer"]');
        transfer.disabled = index === 0;
        transfer.closest('label').hidden = index === 0;
      }
      const full = activities.children.length >= maxActivities;
      add.disabled = full;
      byId('port-limit').hidden = !full;
    }

    function addStop(values) {
      const stop = byId('port-stop-template').content.firstElementChild.cloneNode(true);
      for (const input of stop.querySelectorAll('input')) input.value = values[input.dataset.field];
      stop.querySelector('[data-remove]').addEventListener('click', () => {
        const next = stop.nextElementSibling || stop.previousElementSibling;
        stop.remove();
        syncActivities();
        edited();
        (next ? next.querySelector('[data-field="name"]') : add).focus();
      });
      activities.append(stop);
      return stop;
    }

    function fillForm(plan) {
      for (const field of fieldIds) byId(field).value = plan[field];
      byId('useOffsets').checked = plan.useOffsets;
      activities.replaceChildren();
      for (const stop of plan.activities) addStop(stop);
      syncOffsets();
      syncActivities();
    }

    function setStatus(message, warning = false) {
      status.dataset.state = warning ? 'warning' : 'neutral';
      announce(status, message);
    }

    function clearError() {
      const previous = form.querySelector('[aria-invalid]');
      if (previous) {
        previous.removeAttribute('aria-invalid');
        const descriptions = (previous.getAttribute('aria-describedby') || '').split(' ')
          .filter(id => id && id !== 'port-status');
        if (descriptions.length) previous.setAttribute('aria-describedby', descriptions.join(' '));
        else previous.removeAttribute('aria-describedby');
      }
    }

    function edited() {
      clearError();
      projection.hidden = true;
      if (checked) setStatus('Plan changed. Check the itinerary again.');
      try {
        const content = JSON.stringify(readForm());
        if (content.length > maxDraftSize) {
          announce(storage, 'These edits are too large to save. Shorten the overlong entries.');
          return;
        }
        localStorage.setItem(storageKey, content);
        announce(storage, 'Saved in this browser.');
      } catch {
        announce(storage, 'This browser could not save your edits. Keep this page open to retain them.');
      }
    }

    function showResults(result, useOffsets) {
      byId('port-basis').textContent = useOffsets
        ? 'Times shown at the all-aboard offset (' + formatOffset(result.displayOffset) + ').'
        : 'Times shown on your ship’s clock.';
      for (const [id, value] of [['port-leave', result.leave], ['port-return', result.shipReturn], ['port-target', result.target]]) {
        byId(id).textContent = formatTime(value, result.displayOffset);
      }
      const stops = result.stops.map(stop => {
        const row = document.createElement('li');
        const range = document.createElement('span');
        range.className = 'port-range';
        range.textContent = formatTime(stop.start, result.displayOffset) + ' to ' + formatTime(stop.end, result.displayOffset);
        row.append(document.createTextNode(stop.name), range);
        return row;
      });
      byId('port-stops').replaceChildren(...stops);
      byId('port-timeline').hidden = stops.length === 0;
      projection.hidden = false;
    }

    add.addEventListener('click', () => {
      const stop = addStop(blankStop());
      syncActivities();
      edited();
      stop.querySelector('[data-field="name"]').focus();
    });
    form.addEventListener('input', () => {
      syncOffsets();
      edited();
    });

    form.addEventListener('submit', event => {
      event.preventDefault();
      checked = true;
      clearError();
      projection.hidden = true;
      const plan = readForm();
      const result = calculatePlan(plan);
      if (result.field) {
        setStatus(result.message, true);
        const input = byId(result.field);
        const description = input.getAttribute('aria-describedby');
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', description ? description + ' port-status' : 'port-status');
        input.focus();
        return;
      }
      if (result.spare < 0) {
        setStatus('This plan does not fit. It runs ' + Math.abs(result.spare)
          + ' min past your buffered return time. Shorten the itinerary or review your travel estimates.', true);
      } else {
        setStatus('Your estimates leave ' + result.spare + ' min beyond your chosen return buffer.');
        showResults(result, plan.useOffsets);
      }
      status.focus();
    });

    byId('port-clear').addEventListener('click', () => {
      if (!window.confirm('Clear this port-day plan from this browser?')) return;
      try {
        localStorage.removeItem(storageKey);
        announce(storage, 'Plan cleared from this browser.');
      } catch {
        announce(storage, 'The saved plan could not be removed from this browser.');
      }
      checked = false;
      clearError();
      fillForm(blankPlan());
      projection.hidden = true;
      setStatus(startingStatus);
      byId('port-name').focus();
    });

    try {
      const raw = localStorage.getItem(storageKey);
      const { plan, recovered } = restorePlan(raw);
      fillForm(plan);
      if (recovered) announce(storage, 'The saved plan could not be read. You can start a new one.');
      else if (raw !== null) announce(storage, 'Plan restored from this browser.');
    } catch {
      announce(storage, 'Browser storage is unavailable. You can still check an itinerary.');
    }
    byId('port-load').hidden = true;
    form.hidden = false;
  }

  if (typeof module !== 'undefined') {
    module.exports = { blankPlan, calculatePlan, restorePlan, formatTime };
  } else {
    mount(document.getElementById('port-plan'));
  }
})();
