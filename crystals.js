// Crystal calculator (public page, no login). Works only in the browser: nothing is
// sent to or read from the database. Inputs are remembered on this device.
// Reward rates: cpt-hedge.com player guide, read 2026-12-29. Change them here if the game changes.
(() => {
  const root = document.getElementById('crystals');
  if (!root) return;

  const FACTORY = [4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 66, 72, 78, 84, 90, 98, 107, 121, 134, 147]; // per 3 h, level 1-25
  const VS_CHESTS = [500, 500, 1500, 1000, 1000, 2000];
  const VS_POINTS = ['40K', '150K', '540K', '660K', '1M', '2.3M'];
  const PHASES = ['Weapon', 'Armor', 'Radar', 'Chip', 'Core'];
  const SEASONS = { // damage (G) where each phase starts, last value = Core done
    1: [0.1, 0.4, 0.9, 1.6, 3, 5.5], 2: [0.3, 0.8, 1.5, 2.2, 4.5, 7.5], 3: [0.5, 1, 2, 3, 5.5, 10],
    4: [0.8, 1.2, 2.5, 5.5, 7.5, 13], 5: [1, 1.6, 3.5, 5.5, 10, 18], 6: [1.2, 2, 5, 7.2, 14, 24.5], 7: [1.5, 2.5, 7, 9.5, 20, 35]
  };
  const BOSS_DAILY = 2500, STEP_REWARD = 60, STEPS = 100;
  const STORE = 'unbeerable_crystal_calc_v1';
  const DEFAULTS = { factory: 20, season: 7, hit: '', bossDays: 6, vsDays: 6, chest: 6, extra: '' };

  const fmt = n => Math.round(n).toLocaleString('en-US');
  const opts = (from, to, label) => Array.from({ length: to - from + 1 }, (_, i) => `<option value="${from + i}">${label ? label(from + i) : from + i}</option>`).join('');
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => new Date(now.getFullYear(), now.getMonth() + i, 1));

  root.innerHTML = `
<div class="section-intro"><div><span class="eyebrow accent">CRYSTAL EVENT</span><h2>Crystal Calculator</h2><p>See how many Amethyst Crystals you earn per day, week and month.</p></div></div>
<div class="metric-grid crystal-totals" aria-live="polite">
<article class="metric"><span>Per day (average)</span><strong id="crystalDay">0</strong></article>
<article class="metric"><span>Per week</span><strong id="crystalWeek">0</strong></article>
<article class="metric"><span id="crystalMonthLabel">Per month</span><strong id="crystalMonth">0</strong></article></div>
<div class="crystal-cols"><article class="panel"><h3>Your numbers</h3><form class="crystal-form" id="crystalForm" autocomplete="off">
<label>Month<select name="month">${months.map((d, i) => `<option value="${i}">${d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</option>`).join('')}</select></label>
<label>Crystal Factory level<select name="factory"><option value="0">No factory</option>${opts(1, 25)}</select></label>
<label>Season<select name="season">${opts(1, 7)}</select></label>
<label>Best boss hit this week (G)<input name="hit" inputmode="decimal" placeholder="e.g. 6.70" maxlength="8"></label>
<label>Boss days per week<select name="bossDays">${opts(0, 6)}</select><small>Days you use all 3 attacks</small></label>
<label>VS days per week<select name="vsDays">${opts(0, 6)}</select><small>Days you open VS chests</small></label>
<label>Highest VS chest you reach<select name="chest"><option value="0">None</option>${opts(1, 6, n => `Chest ${n} (${VS_POINTS[n - 1]} points)`)}</select></label>
<label>Extra crystals this month<input name="extra" inputmode="numeric" placeholder="0" maxlength="9"><small>One-time rewards, e.g. achievements</small></label>
</form><p class="crystal-error" id="crystalError" role="alert" hidden></p><button type="button" class="secondary" id="crystalReset">Reset</button></article>
<div><article class="panel"><h3>What you earn</h3><div class="crystal-scroll"><table class="crystal-table"><thead><tr><th>Source</th><th>Day</th><th>Week</th><th>Month</th></tr></thead><tbody id="crystalRows"></tbody></table></div></article>
<article class="panel"><h3>Weekly boss damage reward</h3><div id="crystalPhases"></div><p class="muted small" id="crystalNext"></p></article></div></div>
<p class="muted small">The month counts real days: no boss or VS on Sundays, and the boss damage reward once per week that starts in the month. Rates come from a player guide (cpt-hedge.com), not from the game itself.</p>`;

  const $ = id => document.getElementById(id), form = $('crystalForm'), f = form.elements;

  // Accepts 6.70 and 6,70. Returns NaN for anything that is not a plain positive number.
  const decimal = v => { const t = v.trim().replace(',', '.'); return t === '' ? 0 : /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN; };
  const whole = v => { const t = v.replace(/[\s.,]/g, ''); return t === '' ? 0 : /^\d+$/.test(t) ? Number(t) : NaN; };

  function fill(v) { for (const k of Object.keys(DEFAULTS)) { f[k].value = v[k] ?? DEFAULTS[k]; if (f[k].tagName === 'SELECT' && f[k].selectedIndex < 0) f[k].value = DEFAULTS[k]; } }

  function calc() {
    let hit = decimal(f.hit.value), extra = whole(f.extra.value);
    const bad = Number.isNaN(hit) ? 'Boss hit must be a number in G, for example 6.70.' : hit >= 1000 ? 'Boss hit is in G (billions). For 6.70G, type 6.70.' : Number.isNaN(extra) ? 'Extra crystals must be a whole number.' : '';
    $('crystalError').textContent = bad; $('crystalError').hidden = !bad;
    if (bad) { if (Number.isNaN(hit) || hit >= 1000) hit = 0; if (Number.isNaN(extra)) extra = 0; }

    const first = months[+f.month.value] || months[0], y = first.getFullYear(), m = first.getMonth();
    const days = new Date(y, m + 1, 0).getDate();
    let sundays = 0, mondays = 0;
    for (let d = 1; d <= days; d++) { const w = new Date(y, m, d).getDay(); if (w === 0) sundays++; if (w === 1) mondays++; }
    const eventDays = days - sundays;

    const limits = SEASONS[f.season.value];
    const steps = PHASES.map((_, i) => Math.max(0, Math.min(STEPS, Math.floor((hit - limits[i]) / (limits[i + 1] - limits[i]) * STEPS + 1e-6))));
    const damage = steps.reduce((a, b) => a + b, 0) * STEP_REWARD;
    const factory = (FACTORY[f.factory.value - 1] || 0) * 8;
    const chests = VS_CHESTS.slice(0, +f.chest.value).reduce((a, b) => a + b, 0);
    const bossDays = +f.bossDays.value, vsDays = +f.vsDays.value;
    const rows = [
      ['Crystal Factory', factory * 7, factory * days],
      ['Boss: 3 daily attacks', BOSS_DAILY * bossDays, BOSS_DAILY * bossDays / 6 * eventDays],
      ['Boss: weekly damage', damage, damage * mondays],
      ['VS chests', chests * vsDays, chests * vsDays / 6 * eventDays]
    ];
    const week = rows.reduce((a, r) => a + r[1], 0), month = rows.reduce((a, r) => a + r[2], 0) + extra;
    $('crystalDay').textContent = fmt(week / 7); $('crystalWeek').textContent = fmt(week); $('crystalMonth').textContent = fmt(month);
    $('crystalMonthLabel').textContent = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    $('crystalRows').innerHTML = rows.map(r => `<tr><th scope="row">${r[0]}</th><td>${fmt(r[1] / 7)}</td><td>${fmt(r[1])}</td><td>${fmt(r[2])}</td></tr>`).join('')
      + (extra ? `<tr><th scope="row">Extra (one-time)</th><td>–</td><td>–</td><td>${fmt(extra)}</td></tr>` : '')
      + `<tr class="total"><th scope="row">Total</th><td>${fmt(week / 7)}</td><td>${fmt(week)}</td><td>${fmt(month)}</td></tr>`;
    $('crystalPhases').innerHTML = PHASES.map((p, i) => `<div class="crystal-phase"><span>${p}<small>${limits[i]}–${limits[i + 1]}G</small></span><div class="crystal-bar"><i style="width:${steps[i]}%"></i></div><b>${fmt(steps[i] * STEP_REWARD)}</b></div>`).join('');
    const next = steps.findIndex(s => s < STEPS);
    $('crystalNext').textContent = !hit ? 'Enter your best boss hit to see this reward.' : next < 0 ? 'All phases cleared. This is the maximum.' : `Reach ${limits[next + 1]}G to finish ${PHASES[next]}: +${fmt((STEPS - steps[next]) * STEP_REWARD)} crystals a week.`;
  }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(Object.keys(DEFAULTS).map(k => [k, f[k].value])))); } catch {} }

  let saved = {}; try { saved = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch {}
  fill(saved); calc();
  form.addEventListener('input', () => { calc(); save(); });
  form.addEventListener('submit', e => e.preventDefault());
  $('crystalReset').onclick = () => { f.month.value = '0'; fill(DEFAULTS); calc(); save(); };

  // Direct link: /#crystals
  document.querySelector('.nav').addEventListener('click', e => {
    const b = e.target.closest('[data-page]'); if (!b) return;
    history.replaceState(null, '', b.dataset.page === 'crystals' ? '#crystals' : location.pathname + location.search);
  });
  const fromLink = () => { if (location.hash === '#crystals') showPage('crystals'); };
  window.addEventListener('hashchange', fromLink); fromLink();
})();
