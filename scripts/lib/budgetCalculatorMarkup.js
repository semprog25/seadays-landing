'use strict';

const currencies = [
  ['USD', 'US dollar'], ['EUR', 'Euro'], ['GBP', 'British pound'],
  ['CAD', 'Canadian dollar'], ['AUD', 'Australian dollar'], ['NZD', 'New Zealand dollar'],
  ['CHF', 'Swiss franc'], ['JPY', 'Japanese yen'], ['SGD', 'Singapore dollar'],
  ['AED', 'UAE dirham'], ['KWD', 'Kuwaiti dinar'],
];

const expenses = [
  ['fare', 'Cruise fare'], ['taxes', 'Taxes and fees'], ['transfers', 'Transfers'],
  ['accommodation', 'Accommodation'], ['drinks', 'Drinks'], ['dining', 'Dining'],
  ['excursions', 'Excursions'], ['wifi', 'Wi-Fi'], ['other', 'Other expenses'],
];

function buildBudgetCalculatorMarkup() {
  const options = currencies.map(([code, name]) => '<option value="' + code + '">' + code + ' · ' + name + '</option>');
  const rows = expenses.map(([id, name]) => `        <div class="budget-expense" data-budget-expense="${id}">
          <label for="budget-${id}">${name}</label>
          <div class="budget-expense-fields">
            <select aria-label="${name} charge type">
              <option value="party">Whole party</option>
              <option value="person">Per person</option>
              <option value="included">Included elsewhere</option>
            </select>
            <input id="budget-${id}" type="text" inputmode="decimal" autocomplete="off" aria-describedby="budget-${id}-error">
          </div>
          <p class="budget-error" id="budget-${id}-error" hidden></p>
        </div>`);

  return `<section class="budget-calculator" id="cruise-budget-calculator" aria-labelledby="budget-title">
      <header class="budget-hero">
        <div>
          <h1 id="budget-title">Saili’s Cruise Budget Calculator</h1>
          <p>Use your own prices to work out what the cruise will cost your party.</p>
        </div>
        <img src="/checklist/img/saili-explorer.webp" width="369" height="480" alt="" decoding="async">
      </header>
      <p class="budget-load" id="budget-load">Enable JavaScript to calculate and save a budget in this browser.</p>
      <div class="budget-workspace" hidden>
        <section class="budget-trip" aria-labelledby="budget-trip-heading">
          <h2 id="budget-trip-heading">Your trip</h2>
          <div class="budget-trip-fields">
            <label for="budget-currency">Currency
              <select id="budget-currency" aria-describedby="budget-currency-note">${options.join('')}</select>
            </label>
            <label for="budget-passengers">Passengers
              <input id="budget-passengers" type="text" inputmode="numeric" value="1" autocomplete="off" aria-describedby="budget-count-error">
            </label>
            <label for="budget-nights">Cruise nights
              <input id="budget-nights" type="text" inputmode="numeric" value="1" autocomplete="off" aria-describedby="budget-count-error">
            </label>
          </div>
          <p class="budget-help" id="budget-currency-note">Changing currency keeps the numbers you entered. It applies no exchange rate.</p>
          <p class="budget-error" id="budget-count-error" hidden>Enter a whole number from 1 to 999 for passengers and nights.</p>
        </section>

        <section class="budget-summary" id="budget-totals" aria-labelledby="budget-total-heading">
          <h2 id="budget-total-heading" tabindex="-1">Estimated totals</h2>
          <dl class="budget-amounts">
            <div class="budget-party"><dt>Whole party</dt><dd id="budget-party-total">—</dd></div>
            <div><dt>Per person <span>(average)</span></dt><dd id="budget-person-total">—</dd></div>
            <div><dt>Per night <span>(whole party)</span></dt><dd id="budget-night-total">—</dd></div>
          </dl>
          <p class="budget-help" id="budget-summary-note" role="status">Enter an expense to see your totals.</p>
          <div class="budget-actions">
            <button type="button" class="budget-button budget-primary" id="budget-print" disabled>Print budget</button>
            <button type="button" class="budget-button" id="budget-reset">Reset budget</button>
          </div>
          <p class="budget-help" id="budget-storage" role="status">Your budget stays in this browser.</p>
        </section>

        <section class="budget-costs" aria-labelledby="budget-cost-heading">
          <h2 id="budget-cost-heading">Trip expenses</h2>
          <p class="budget-help">Use <strong>Per person</strong> when everyone pays the same amount. Otherwise enter the combined cost as <strong>Whole party</strong>. If a cost is already in your fare or another amount, choose <strong>Included elsewhere</strong>. Use a period or comma for decimals and leave out thousands separators.</p>
${rows.join('\n')}
          <a class="budget-jump" href="#budget-total-heading">View estimated totals</a>
        </section>
      </div>
      <section class="budget-print-sheet" aria-labelledby="budget-print-heading" id="budget-print-sheet" hidden>
        <h2 id="budget-print-heading">Budget breakdown</h2>
        <p id="budget-print-trip"></p>
        <dl id="budget-print-totals"></dl>
        <table>
          <caption>Trip expenses</caption>
          <thead><tr><th scope="col">Expense</th><th scope="col">Charge type</th><th scope="col">Entered amount</th><th scope="col">Party cost</th></tr></thead>
          <tbody id="budget-print-rows"></tbody>
        </table>
      </section>
    </section>`;
}

module.exports = { buildBudgetCalculatorMarkup };
