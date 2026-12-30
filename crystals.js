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
<div class="section-intro"><div><span class="eyebrow accent">CRYSTAL EVENT</span><h2>Crystal Calculator</h2><p>See how many Amethyst Crystals you earn, and what to buy with them.</p></div></div>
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
<p class="muted small">The month counts real days: no boss or VS on Sundays, and the boss damage reward once per week that starts in the month. Rates come from a player guide (cpt-hedge.com), not from the game itself.</p>
<div id="crystalPlan"></div>`;

  // Four-week shopping plan for free players (same page, under the calculator).
  // Suggested by the maths below, then every amount can be changed. Saved on this device only.
  // Sources, read 2026-12-30: cpt-hedge.com (packs, limits, milestones), lastwarac.com and lastwarhub.com (event weeks).
  const crystalPlan = (() => {
    const SEASON_START = new Date(2026, 11, 14); // Monday of season week 1 for server 681 (servers 677-804). Update every season.
    const SEASON_WEEKS = ['none', 'bounty', 'glitter', 'ammo', 'mobil', 'bounty', 'glitter', 'ammo'];
    const OFF_WEEKS = ['mobil', 'bounty', 'glitter', 'ammo'];
    const EVENTS = {
      none: ['No shop event', 'Nothing to buy for this week. Save your crystals.'],
      ammo: ['Ammo Bonanza', 'Do all free tasks (110 ammo). Reach level 20 for 2 Mythic Gear Blueprints, then stop.'],
      mobil: ['Total Mobilization', 'Buy the 10 daily shards every day of the event. They cost 10 coupons a day.'],
      bounty: ['Bounty Hunter', 'Collect the free bullets daily. Buy the Lv 5 Drone Component Chest first.'],
      glitter: ['Glittering Market', 'Collect the 60 free coins daily. Spend coins on Mythic Gear Blueprints (300 each). Coins carry over.']
    };
    const PASSES = { ammo: 'Drone Training', mobil: 'Special Training', bounty: 'Hero Growth', glitter: 'Overlord Training' }; // runs together with the shop event
    const WEAPON_WEEKS = [1, 3, 6]; // season weeks with the Exclusive Weapon pass (starts Thursday)
    const ITEMS = {
      silver: ['Silver Bricks (5,000)', 5000, 50], voucher: ['Total Mobilization voucher', 5000, 20], gold: ['Gold Bricks (500)', 5000, 24],
      advanced: ['Advanced Battle Pass voucher', 5000, 4], premium: ['Premium Battle Pass voucher', 20000, 2],
      weekly: ['Weekly Pass voucher', 20000, 2], diamonds: ['100 Diamonds', 500, 80]
    };
    const WEEKS = 4, STORE = 'unbeerable_crystal_plan_v1', DAY = 864e5;
    const fmt = n => Math.round(n).toLocaleString('en-US');
    const sum = a => a.reduce((x, y) => x + y, 0);
    const box = document.getElementById('crystalPlan');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
    const thisMonday = addDays(today, -((today.getDay() + 6) % 7));
    const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const starts = Array.from({ length: 6 }, (_, i) => addDays(thisMonday, 7 * i));
    const short = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const eventFor = d => { const w = Math.round((d - SEASON_START) / (7 * DAY)); return w < 0 ? 'none' : w < 8 ? SEASON_WEEKS[w] : OFF_WEEKS[(w - 8) % 4]; };

    const hasWeapon = d => WEAPON_WEEKS.includes(Math.round((d - SEASON_START) / (7 * DAY)) + 1);
    const passesFor = (w, ev) => [PASSES[ev[w]], hasWeapon(addDays(startDate(), 7 * w)) && 'Exclusive Weapon'].filter(Boolean);

    const FOCUS = ['Exclusive Weapon', 'Hero Growth', 'Overlord Training', 'Special Training'];
    let perWeek = 0, factoryDay = 0, eventDay = 0, state = { start: key(starts[today.getDay() === 1 ? 0 : 1]), focus: 'Exclusive Weapon', have: '', events: null, buys: null };
    try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); if (s && typeof s === 'object') { state.have = String(s.open ?? '').slice(0, 9); if (FOCUS.includes(s.focus)) state.focus = s.focus; if (starts.some(d => key(d) === s.start)) state = { ...state, start: s.start, events: cleanEvents(s.events), buys: cleanBuys(s.buys) }; } } catch {}
    function cleanEvents(e) { return Array.isArray(e) && e.length === WEEKS && e.every(x => Object.hasOwn(EVENTS, x)) ? e : null; }
    function cleanBuys(b) { if (!Array.isArray(b) || b.length !== WEEKS) return null; return b.map(w => Object.fromEntries(Object.entries(w || {}).filter(([k, n]) => Object.hasOwn(ITEMS, k) && Number.isInteger(n) && n >= 0 && n <= 99))); }
    const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ start: state.start, focus: state.focus, open: state.have, events: state.events, buys: state.buys })); } catch {} };

    const startDate = () => starts.find(d => key(d) === state.start) || starts[1];
    const haveNow = () => { const t = state.have.replace(/[\s.,]/g, ''); return t === '' ? 0 : /^\d+$/.test(t) ? Number(t) : NaN; };
    const events = () => state.events || Array.from({ length: WEEKS }, (_, i) => eventFor(addDays(startDate(), 7 * i)));
    // From tomorrow until `end`: factory every day, boss attacks and VS chests not on Sundays.
    // Used when the plan starts in the current week. Today and this week's boss damage reward are left out, since they may already be collected.
    function earnedBetween(end) { let n = 0; for (let d = addDays(today, 1); d < end; d = addDays(d, 1)) n += factoryDay + (d.getDay() === 0 ? 0 : eventDay); return Math.round(n); }
    function money() { // crystals at the start, and earned in each week
      const start = startDate(), wait = Math.round((start - today) / DAY), open = haveNow() || 0; // starts at 0: nothing is carried over from before the first week
      return { open, earn: Array.from({ length: WEEKS }, (_, i) => i === 0 && wait < 0 ? earnedBetween(addDays(start, 7)) : perWeek) };
    }
    const cost = w => sum(Object.entries(w).map(([k, n]) => ITEMS[k][1] * n));
    function balances(buys) { const m = money(); let b = m.open; return m.earn.map((e, i) => (b += e - cost(buys[i]))); }

    // Robin's plan (2026-12-30), most important first, so smaller incomes lose the least important things.
    // Weekly pass every week: 2 vouchers, then 4 Gold Brick purchases (2,000 bricks) a week. All 24 Gold Bricks are bought for weekly and battle passes.
    function suggest() {
      const ev = events(), buys = ev.map(() => ({}));
      const room = w => Math.min(...balances(buys).slice(w));
      const add = (item, w, want, chunk = 1) => { if (w < 0) return; const n = Math.floor(Math.min(want, Math.max(0, room(w)) / ITEMS[item][1]) / chunk) * chunk; if (n > 0) buys[w][item] = (buys[w][item] || 0) + n; };
      const at = e => ev.indexOf(e), weapon = ev.findIndex((_, w) => passesFor(w, ev).includes('Exclusive Weapon'));
      add('weekly', 0, 1); add('weekly', 1, 1); add('gold', 2, 4, 4); add('gold', 3, 4, 4);
      add('silver', at('ammo'), 5); add('voucher', at('mobil'), 3);
      add('advanced', at('ammo'), 1); add('advanced', at('bounty'), 1); add('advanced', at('glitter'), 1);
      add('silver', at('glitter'), 6); add('silver', at('bounty'), 6);
      add('premium', at('ammo'), 1);
      add('gold', 1, 8); add('gold', 3, 8);
      add('advanced', weapon, 1); add('premium', weapon, 1); // only with a higher income
      add('silver', at('glitter'), 4, 4);
      return buys;
    }
    const current = () => state.buys || suggest();

    function why(item, n, w, ev, buys) {
      const mob = ev.indexOf('mobil');
      if (item === 'silver') {
        if (ev[w] === 'ammo') return n >= 2 ? `${Math.min(5, n) * 10} extra ammo, normally enough for level 20.` : '10 extra ammo. Take 2 to normally reach level 20.';
        if (ev[w] === 'glitter') return n > 6 ? `6 × Value Pack II and ${Math.floor((n - 6) / 2)} × Value Pack III.` : `${n} × Value Pack II (80 coins each).`;
        if (ev[w] === 'bounty') return n > 6 ? `6 × Value Pack II and ${Math.floor((n - 6) / 2)} × Value Pack III.` : `${n} × Value Pack II (80 bullets each).`;
        return 'No Silver Brick event this week. Keep them for the next one.';
      }
      if (item === 'voucher') {
        if (mob !== w) return 'Save for the next Total Mobilization.';
        const c = coupons(n); return `${c.total} coupons with bonuses${c.unused ? `, ${c.unused} left over (pack sizes are 1, 2, 4 and 10)` : ''}. The 10 daily shards cost 10 coupons a day.`;
      }
      if (item === 'gold') {
        const rest = buys[w].weekly ? n : n - 4;
        return (buys[w].weekly ? '' : n >= 4 ? '4 for this week’s weekly pass. ' : 'A weekly pass costs 4. ') + (rest > 0 ? `${rest} for battle passes: Advanced costs 1, Premium 4.` : '');
      }
      if (item === 'advanced' || item === 'premium') { const p = passesFor(w, ev); const use = p.slice(0, Math.max(1, n)); return p.length ? `For the ${use.join(' and ')} pass${use.length > 1 ? 'es' : ''}.${item === 'premium' ? ' Needs Advanced first.' : ''}` : 'No battle pass this week. Save it for a later one.'; }
      return { weekly: 'This week’s weekly pass, all five in one.', diamonds: 'For VIP time or shields.' }[item];
    }
    function coupons(n) { // vouchers -> coupons. Each small pack once per event; Deluxe and Super twice.
      let fit = new Set([0]); for (const s of [1, 2, 4, 10, 10, 20, 20]) fit = new Set([...fit, ...[...fit].map(x => x + s)]);
      const used = Math.max(...[...fit].filter(x => x <= n)); let total = used * 10;
      for (const [need, bonus] of [[20, 20], [70, 40], [200, 100]]) if (used * 10 >= need) total += bonus;
      return { total, unused: n - used };
    }
    // What every purchase is used on. Goes down the list in order of importance and only spends vouchers and Gold already bought by that week.
    function uses(buys, ev) {
      const list = ev.map(() => []), spent = { gold: ev.map(() => 0), advanced: ev.map(() => 0), premium: ev.map(() => 0), weekly: ev.map(() => 0) };
      const free = (k, w) => { let have = 0, min = Infinity; ev.forEach((_, i) => { have += (buys[i][k] || 0) - spent[k][i]; if (i >= w) min = Math.min(min, have); }); return min; };
      const pay = (name, w, voucher, gold) => {
        const how = free(voucher, w) >= 1 ? voucher : free('gold', w) >= gold ? 'gold' : '';
        if (how) spent[how][w] += how === 'gold' ? gold : 1;
        if (how || voucher === 'weekly') list[w].push([name, how === 'gold' ? `${fmt(gold * 500)} Gold Bricks` : how ? '1 voucher' : 'Not covered', !how]);
        return !!how;
      };
      const all = ev.flatMap((_, w) => passesFor(w, ev).map(p => ({ p, w })));
      const rank = first => all.slice().sort((a, b) => first.indexOf(a.p) - first.indexOf(b.p));
      ev.forEach((_, w) => pay('Weekly pass, all five', w, 'weekly', 4));
      const order = ['Drone Training', state.focus, 'Exclusive Weapon', 'Hero Growth', 'Overlord Training', 'Special Training'];
      const got = rank(['Drone Training', 'Hero Growth', 'Exclusive Weapon', 'Overlord Training', 'Special Training']).filter(x => pay(`${x.p}: Advanced`, x.w, 'advanced', 1));
      rank(order).filter(x => got.some(g => g.p === x.p && g.w === x.w)).forEach(x => pay(`${x.p}: Premium`, x.w, 'premium', 4)); // Premium needs Advanced first
      ev.forEach((e, w) => {
        list[w].sort((a, b) => a[0].startsWith('Weekly') ? -1 : b[0].startsWith('Weekly') ? 1 : a[0].localeCompare(b[0]));
        const s = buys[w].silver || 0, v = buys[w].voucher || 0, two = Math.min(6, s), three = Math.floor(Math.max(0, s - 6) / 2);
        const packs = `${two} × Value Pack II${three ? ` + ${three} × Value Pack III` : ''}`;
        if (s && e === 'ammo') list[w].push([`Ammo Bonanza: ${Math.min(5, s)} ammo packs`, `${fmt(Math.min(5, s) * 5000)} Silver Bricks`]);
        if (s && (e === 'glitter' || e === 'bounty')) list[w].push([`${EVENTS[e][0]}: ${packs}`, `${fmt((two + three * 2) * 5000)} Silver Bricks`]);
        if (v && e === 'mobil') { const c = coupons(v); list[w].push([`Total Mobilization packs: ${c.total} coupons`, `${v - c.unused} voucher${v - c.unused > 1 ? 's' : ''}`]); }
      });
      let kept = 0; const keep = ev.map((_, w) => (kept += (buys[w].gold || 0) - spent.gold[w]));
      return { list, keep };
    }
    function blueprints(buys, ev) {
      let n = 0;
      ev.forEach((e, i) => { const s = buys[i].silver || 0; if (e === 'ammo' && s >= 2) n += 2; if (e === 'glitter') n += Math.min(5, Math.floor((360 + Math.min(6, s) * 80 + Math.min(15, Math.floor(Math.max(0, s - 6) / 2)) * 100) / 300)); });
      return n;
    }

    box.innerHTML = `
  <div class="crystal-plan-head"><span class="eyebrow accent">FREE PLAYER PLAN</span><h2>What to buy: 4 weeks</h2><p>Built from your numbers above, for the most strength without spending money. A weekly pass every week comes first. Change anything you like.</p></div>
  <article class="panel"><div class="crystal-form crystal-plan-form"><label>Crystals at the start (optional)<input id="planHave" inputmode="numeric" placeholder="0" maxlength="9"><small>Leave empty to start at 0</small></label>
  <label>First week<select id="planStart">${starts.map((d, i) => `<option value="${key(d)}">${i === 0 ? 'This week, ' : ''}${short(d)}–${short(addDays(d, 6))}</option>`).join('')}</select></label>
  <label>Premium pass to buy after Drone Training<select id="planFocus">${FOCUS.map(p => `<option>${p}</option>`).join('')}</select><small>Pick what your main team needs most</small></label></div>
  <div class="crystal-plan-sum" aria-live="polite"><div><span>To spend, 4 weeks</span><strong id="planBudget"></strong></div><div><span>Planned</span><strong id="planSpent"></strong></div><div><span>Left</span><strong id="planLeft"></strong></div><div><span>Mythic blueprints</span><strong id="planBlue"></strong></div></div>
  <p id="planStatus" class="crystal-plan-status" role="status"></p><button type="button" class="secondary" id="planReset">Use suggested plan</button></article>
  <div class="crystal-weeks" id="planWeeks"></div>
  <p class="muted small">Event and battle pass weeks are for server 681 and may shift, so check Hot Deals in the game and change the event here if it differs. Check a voucher’s description before you use it on a pass. Shop limits reset on the 1st of each month. Save up for an event before it starts: the plan counts a whole week’s crystals by Sunday. Blueprint numbers are estimates from player guides (cpt-hedge.com, lastwarac.com, lastwarhub.com).</p>`;
    const $ = id => document.getElementById(id), weeksEl = $('planWeeks');
    $('planHave').value = state.have; $('planFocus').value = state.focus;

    function renderWeeks() { // rebuilds the cards; not called while typing an amount
      const ev = events(), buys = current(), d0 = startDate();
      $('planStart').value = key(d0);
      weeksEl.innerHTML = ev.map((e, w) => {
        const from = addDays(d0, 7 * w), rows = Object.keys(ITEMS).filter(k => k in buys[w]);
        return `<article class="panel crystal-week" data-week="${w}"><div class="crystal-week-top"><div><small>Week ${w + 1}</small><b>${short(from)}–${short(addDays(from, 6))}</b></div>
  <select data-event aria-label="Event in week ${w + 1}">${Object.entries(EVENTS).map(([k, v]) => `<option value="${k}"${k === e ? ' selected' : ''}>${v[0]}</option>`).join('')}</select></div>
  <p class="crystal-tip">${EVENTS[e][1]}</p>
<p class="crystal-pass"><span>Battle pass</span><b>${passesFor(w, ev).map(p => p === 'Exclusive Weapon' ? p + ' (from Thursday)' : p).join(' + ') || 'None'}</b></p>
  ${rows.map(k => `<div class="crystal-buy" data-item="${k}"><div><b>${ITEMS[k][0]}</b><small data-why></small></div><div class="crystal-step"><button type="button" data-step="-1" aria-label="One less ${ITEMS[k][0]}, week ${w + 1}">−</button><input inputmode="numeric" maxlength="2" value="${buys[w][k]}" aria-label="${ITEMS[k][0]}, week ${w + 1}"><button type="button" data-step="1" aria-label="One more ${ITEMS[k][0]}, week ${w + 1}">+</button></div></div>`).join('') || '<p class="crystal-none">Buy nothing. Save this week.</p>'}
  <select data-add aria-label="Add an item to week ${w + 1}"><option value="">+ Add item…</option>${Object.entries(ITEMS).filter(([k]) => !(k in buys[w])).map(([k, v]) => `<option value="${k}">${v[0]}, ${fmt(v[1])}</option>`).join('')}</select>
  <div class="crystal-use"><h4>Spend it on</h4><ul data-use></ul></div>
  <div class="crystal-week-sum"><span>${w ? 'From last week' : 'At the start'}<b data-open></b></span><span>+ Earn<b data-earn></b></span><span>− Spend<b data-spend></b></span><span>= Left<b data-left></b></span></div></article>`;
      }).join('');
      renderTotals();
    }
    function renderTotals() {
      const ev = events(), buys = current(), use = uses(buys, ev), m = money(), bal = balances(buys), budget = m.open + sum(m.earn), spent = sum(buys.map(cost));
      weeksEl.querySelectorAll('.crystal-week').forEach((c, w) => {
        c.querySelector('[data-use]').innerHTML = use.list[w].map(([a, b, bad]) => `<li><span>${a}</span><b${bad ? ' class="bad"' : ''}>${b}</b></li>`).join('') + (use.keep[w] ? `<li class="keep"><span>${w === WEEKS - 1 ? 'Keep for next month' : 'Keep for later weeks'}</span><b>${fmt(use.keep[w] * 500)} Gold Bricks</b></li>` : '');
        const o = c.querySelector('[data-open]'), open = w ? bal[w - 1] : m.open; o.textContent = fmt(open); o.classList.toggle('bad', open < 0);
        c.querySelector('[data-earn]').textContent = fmt(m.earn[w]); c.querySelector('[data-spend]').textContent = fmt(cost(buys[w]));
        const l = c.querySelector('[data-left]'); l.textContent = fmt(bal[w]); l.classList.toggle('bad', bal[w] < 0);
        c.querySelectorAll('.crystal-buy').forEach(r => { const k = r.dataset.item, n = buys[w][k] || 0; r.querySelector('[data-why]').textContent = n ? `${fmt(n * ITEMS[k][1])} crystals. ${why(k, n, w, ev, buys)}` : 'None'; });
      });
      $('planBudget').textContent = fmt(budget); $('planSpent').textContent = fmt(spent); $('planLeft').textContent = fmt(budget - spent); $('planLeft').classList.toggle('bad', budget < spent);
      $('planBlue').textContent = '~' + blueprints(buys, ev);
      const over = Object.keys(ITEMS).filter(k => sum(buys.map(b => b[k] || 0)) > ITEMS[k][2]), low = bal.findIndex(b => b < 0), badHave = Number.isNaN(haveNow());
      const msg = badHave ? 'Crystals at the start must be a whole number.' : low >= 0 ? `You run short in week ${low + 1} by ${fmt(-bal[low])} crystals. Buy less or move it to a later week.`
        : over.length ? `More than the monthly shop limit: ${over.map(k => `${ITEMS[k][0]} (max ${ITEMS[k][2]})`).join(', ')}.` : state.buys ? 'Your own plan. It fits your crystals.' : 'Suggested plan. It fits your crystals.';
      $('planStatus').textContent = msg; $('planStatus').classList.toggle('bad', badHave || low >= 0 || over.length > 0);
      $('planReset').disabled = !state.buys && !state.events;
    }
    const own = () => (state.buys ||= suggest()); // the first change turns the suggestion into the player's own plan

    weeksEl.addEventListener('click', e => {
      const b = e.target.closest('[data-step]'); if (!b) return;
      const w = +b.closest('[data-week]').dataset.week, row = b.closest('[data-item]'), k = row.dataset.item, buys = own();
      buys[w][k] = Math.max(0, Math.min(99, (buys[w][k] || 0) + Number(b.dataset.step))); row.querySelector('input').value = buys[w][k]; renderTotals(); save();
    });
    weeksEl.addEventListener('input', e => {
      const row = e.target.closest('[data-item]'); if (!row) return;
      const t = e.target.value.replace(/\D/g, ''); if (t !== e.target.value) e.target.value = t;
      own()[+row.closest('[data-week]').dataset.week][row.dataset.item] = Number(t || 0); renderTotals(); save();
    });
    weeksEl.addEventListener('change', e => {
      const w = +e.target.closest('[data-week]').dataset.week;
      if (e.target.matches('[data-event]')) { state.events = events().slice(); state.events[w] = e.target.value; }
      else if (e.target.matches('[data-add]') && e.target.value) own()[w][e.target.value] = 1; else return;
      renderWeeks(); save();
    });
    $('planHave').addEventListener('input', e => { state.have = e.target.value; state.buys ? renderTotals() : renderWeeks(); save(); });
    $('planStart').addEventListener('change', e => { state.start = e.target.value; state.events = null; state.buys = null; renderWeeks(); save(); });
    $('planFocus').addEventListener('change', e => { state.focus = e.target.value; renderTotals(); save(); });
    $('planReset').onclick = () => { state.events = null; state.buys = null; renderWeeks(); save(); };
    return { update(week, perDay, perEventDay) { perWeek = Math.round(week); factoryDay = perDay; eventDay = perEventDay; state.buys ? (weeksEl.children.length ? renderTotals() : renderWeeks()) : renderWeeks(); } };
  })();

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
    crystalPlan.update(week, factory, (BOSS_DAILY * bossDays + chests * vsDays) / 6);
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
