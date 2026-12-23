'use strict';

// Directory comparison diagrams. One horizontal unit per metre of published hull
// length, with schematic decks and livery. These are not construction drawings.
function profile(id, metres, sky, horizon, sea, sun, vessel) {
  const x = (390 - metres) / 2;
  const ref = name => 'url(#' + id + '-' + name + ')';
  return `<span class="ship-profile">
    <svg viewBox="0 0 390 260" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="${id}-sky" x2="0" y2="1">
          <stop stop-color="${sky}"/><stop offset="1" stop-color="${horizon}"/>
        </linearGradient>
        <linearGradient id="${id}-water" x2="0" y2="1">
          <stop stop-color="${sea}"/><stop offset="1" stop-color="#082540"/>
        </linearGradient>
        <pattern id="${id}-glass" width="7" height="6" patternUnits="userSpaceOnUse">
          <rect width="7" height="6" fill="#ecf7ff"/><path fill="#285470" d="M0 0h6v4H0z"/>
          <path fill="#6593a6" d="M0 2h6v2H0z"/>
        </pattern>
        <pattern id="${id}-boats" width="19" height="7" patternUnits="userSpaceOnUse">
          <rect width="17" height="6" rx="3" fill="#fb9332"/><path stroke="#ad4817" d="M3 2h11"/>
        </pattern>
      </defs>
      <path fill="${ref('sky')}" d="M0 0h390v166H0z"/>
      <circle cx="${sun}" cy="101" r="44" fill="#fff" opacity=".14"/>
      <circle cx="${sun}" cy="101" r="33" fill="#fff5d6"/>
      <path fill="#fff" opacity=".52" d="M0 86q27 -6 63 -1l49 2H0zM275 68q26 -7 67 -2l48 4H254zM81 61l72 -3 39 3z"/>
      <path fill="${ref('water')}" d="M0 166h390v94H0z"/>
      <g transform="translate(${x} 0)" fill="#fff">
        ${vessel}
        <path fill="${ref('glass')}" d="M30 133h${metres-92}v15H30z"/>
        <path fill="${ref('boats')}" d="M43 154h${metres===272?152:209}v7H43z"/>
        <path stroke="#537187" stroke-width="2.5" stroke-dasharray="2 4" d="M27 166h${metres-112}m-${metres-112} 5h${metres-126}"/>
        <path fill="#032439" opacity=".37" d="M8 179h${metres-17}l-24 8H38z"/>
        <path d="M0 179H${metres}M0 186h42m18 4h33m${metres-147} -5h44" fill="none" stroke="#fff" opacity=".75"/>
      </g>
      <path d="M0 175h20m350 0h20M6 197h55m6 -3h67m31 -5h62m29 9h52m14 -4h56m-263 12h70m50 -3h37" stroke="#acfffc" opacity=".42"/>
      <path d="M${x} 218v12m0 -6H124m142 0H${390-x}m0 -6v12" fill="none" stroke="#c8efff" stroke-width="2"/>
    </svg>
    <span class="profile-key">Illustration</span>
    <span class="profile-length" aria-label="Approximate length ${metres} metres">≈ ${metres} m</span>
  </span>`;
}

module.exports = {
  // https://www.meyerwerft.de/en/ships/ship_detail/ship_detail_11200
  'carnival-festivale': profile('festivale',344,'#3185cb','#f9d5a5','#1686a3',273,`
    <path d="M0 150h12v-28h82v-9h198l-5 10 16 26h41l-22 30H15L2 169z"/>
    <path fill="#183d61" d="M11 125h78v5H11zm85 -9h194l-3 6H96zM19 150h250v3H19z"/>
    <path fill="url(#festivale-glass)" d="M17 131h268v16H17zm79 -7h186v9H96z"/>
    <path stroke="#de2544" stroke-width="2" fill="#11346b" d="M16 178h156q45 0 76 -14t95 -14l-21 29"/>
    <path fill="#d32237" d="M89 122l1 -15 -19 -7 1 -5 26 6 22 -6 2 5 -19 8 3 14z"/>
    <path fill="#163558" d="M73 95h13l12 4 13 -4h9l-22 8z"/>
    <path fill="none" stroke="#ffd029" stroke-width="4" d="M66 103q-38 -1 -26 6t-16 9"/>
    <path stroke="white" stroke-width="3" d="M252 113l-8 -21m-5 8h17m-20 -5h13"/>
    <circle cx="181" cy="109" r="6"/><circle cx="197" cy="109" r="5"/>`),
  // https://www.fincantieri.com/en/business/products/cruise-ships/Costa-Fortuna
  'margaritaville-at-sea-beachcomber': profile('beachcomber',272,'#008bc1','#b9f4e3','#029eaa',103,`
    <path d="M0 150h10v-24h25v-6h50v10h63v-10h71l-4 9 23 22h34l-24 28H16L1 169z"/>
    <path fill="#12bdb9" d="M11 129h143v4H11zM0 151h25l33 28H16L1 169zM184 179q33 -25 50 -26h37l-23 26z"/>
    <path fill="#ffc442" d="M211 135h13l6 6h-19zm-12 44q30 -20 36 -20l-14 20zM24 148h215v4H24z"/>
    <path fill="#16455b" d="M36 122h48v5H36zm118 0h64l-3 5h-61z"/>
    <path fill="#2ab7b4" d="M52 120V99h17v21z"/><path fill="#163753" d="M52 99h17v6H52z"/>
    <path stroke="#08716e" stroke-width="2" d="M59 120l2 -10m-5 4q4 -7 10 -1m-11 -5 6 3 5 -4"/>
    <path stroke="white" stroke-width="2" d="M195 120l-9 -21m-3 7h15m-18 -5h13"/>
    <circle cx="158" cy="116" r="5"/><circle cx="172" cy="116" r="5"/>`),
  // https://www.fincantieri.com/en/newsroom/press-releases/2026/fincantieri-norwegian-aura-launched-in-monfalcone
  'norwegian-aura': profile('aura',344,'#4754a3','#feb5a9','#3677aa',208,`
    <path d="M0 151h12v-22h47v-12h138l16 -9h55q13 0 24 11l-5 6 13 24h44l-3 30H9L1 172z"/>
    <path fill="url(#aura-glass)" d="M16 132h47v15H16zm47 -9h219v24H63z"/>
    <path fill="#0c3652" d="M60 118h141l15 -7h52l19 8H60zM6 149h293v5H6zm258 -26h33l-7 6h-32zM93 111l-5 -16h6l6 16zm11 0 -5 -18h6l6 18z"/>
    <path fill="#00a0bd" d="M70 117q23 -20 51 -9l27 9zM0 154q23 3 40 19l21 6H9zM182 179q48 -5 72 -17t46 0l44 -10 -3 27z"/>
    <path fill="#70408f" d="M24 179q49 -15 87 0zm114 0q28 -8 48 0zm81 0q29 -24 67 -9t57 -10l-2 19z"/>
    <path fill="#ed87ad" d="M245 179q18 -17 49 0zm51 0q30 0 46 -9l-1 9z"/>
    <path fill="none" stroke="#fff" stroke-width="2" d="M236 109l-12 -16 17 2 10 13m-33 -15h14"/>
    <circle cx="176" cy="112" r="6"/>`)
};
