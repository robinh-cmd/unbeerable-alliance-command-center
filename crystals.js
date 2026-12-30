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
<div class="crystal-page">
<div class="crystal-tabs" role="tablist" aria-label="Crystal calculator">
<button type="button" role="tab" id="tabNumbers" aria-controls="crystalNumbers"><b>1</b> My crystals</button>
<button type="button" role="tab" id="tabPlan" aria-controls="crystalPlan"><b>2</b> What to buy</button></div>
<div id="crystalNumbers" role="tabpanel" aria-labelledby="tabNumbers"><form id="crystalForm" autocomplete="off">
<article class="panel crystal-main"><div class="crystal-ask">
<label>Crystal Factory level<select name="factory"><option value="0">No factory</option>${opts(1, 25)}</select></label>
<label>Best boss hit this week<input name="hit" inputmode="decimal" placeholder="e.g. 6.70" maxlength="8"><small>In G, as shown on the Crystal Boss</small></label>
<label>Highest VS chest you open<select name="chest"><option value="0">None</option>${opts(1, 6, n => `Chest ${n} (${VS_POINTS[n - 1]} points)`)}</select></label></div>
<p class="crystal-error" id="crystalError" role="alert" hidden></p>
<div class="crystal-result" aria-live="polite"><span>You earn about</span><strong id="crystalWeek">0</strong><span>crystals a week</span>
<p><b id="crystalDay">0</b> a day · <b id="crystalMonth">0</b> in <span id="crystalMonthLabel"></span></p></div>
<button type="button" class="crystal-go" id="crystalGo">See what to buy</button></article>
<details class="panel"><summary>More settings</summary><div class="crystal-ask">
<label>Season<select name="season">${opts(1, 7)}</select></label>
<label>Boss days a week<select name="bossDays">${opts(0, 6)}</select><small>Days you use all 3 attacks</small></label>
<label>VS days a week<select name="vsDays">${opts(0, 6)}</select><small>Days you open the chests</small></label>
<label>Month<select name="month">${months.map((d, i) => `<option value="${i}">${d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</option>`).join('')}</select></label>
<label>Extra crystals this month<input name="extra" inputmode="numeric" placeholder="0" maxlength="9"><small>For example achievements</small></label></div>
<button type="button" class="secondary" id="crystalReset">Reset all numbers</button></details>
<details class="panel"><summary>Where the crystals come from</summary>
<table class="crystal-table"><thead><tr><th>Source</th><th>Day</th><th>Week</th><th>Month</th></tr></thead><tbody id="crystalRows"></tbody></table>
<h3>Weekly boss damage reward</h3><div id="crystalPhases"></div><p class="crystal-note" id="crystalNext"></p>
<p class="crystal-note">The month counts real days: no boss or VS on Sundays. Rates come from a player guide (cpt-hedge.com), not from the game.</p></details></form></div>
<div id="crystalPlan" role="tabpanel" aria-labelledby="tabPlan" hidden></div></div>`;

  // Four-week shopping plan for free players (second tab).
  // Suggested by the maths below, then every amount can be changed. Saved on this device only.
  // Sources, read 2026-12-30: cpt-hedge.com (packs, limits, milestones), lastwarac.com and lastwarhub.com (event weeks).
  const crystalPlan = (() => {
    const SEASON_START = new Date(2026, 11, 14); // Monday of season week 1 for server 681 (servers 677-804). Update every season.
    const SEASON_WEEKS = ['none', 'bounty', 'glitter', 'ammo', 'mobil', 'bounty', 'glitter', 'ammo'];
    const OFF_WEEKS = ['mobil', 'bounty', 'glitter', 'ammo'];
    const EVENTS = { // name, tip, short name for the week buttons
      none: ['No shop event', 'Nothing to buy for this week. Save your crystals.', 'No event'],
      ammo: ['Ammo Bonanza', 'Do all free tasks (110 ammo). Reach level 20 for 2 Mythic Gear Blueprints, then stop.', 'Ammo'],
      mobil: ['Total Mobilization', 'Buy the 10 daily shards every day of the event. They cost 10 coupons a day.', 'Mobilization'],
      bounty: ['Bounty Hunter', 'Collect the free bullets daily. Buy the Lv 5 Drone Component Chest first.', 'Bounty'],
      glitter: ['Glittering Market', 'Collect the 60 free coins daily. Spend coins on Mythic Gear Blueprints (300 each). Coins carry over.', 'Glittering']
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
    const range = d => { const e = addDays(d, 6); return d.getMonth() === e.getMonth() ? `${d.getDate()}–${short(e)}` : `${short(d)}–${short(e)}`; };
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const eventFor = d => { const w = Math.round((d - SEASON_START) / (7 * DAY)); return w < 0 ? 'none' : w < 8 ? SEASON_WEEKS[w] : OFF_WEEKS[(w - 8) % 4]; };

    const hasWeapon = d => WEAPON_WEEKS.includes(Math.round((d - SEASON_START) / (7 * DAY)) + 1);
    const passesFor = (w, ev) => [PASSES[ev[w]], hasWeapon(addDays(startDate(), 7 * w)) && 'Exclusive Weapon'].filter(Boolean);

    const FOCUS = ['Exclusive Weapon', 'Hero Growth', 'Overlord Training', 'Special Training'];
    let perWeek = 0, factoryDay = 0, eventDay = 0, state = { start: key(starts[today.getDay() === 1 ? 0 : 1]), focus: 'Exclusive Weapon', have: '', events: null, buys: null };
    try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); if (s && typeof s === 'object') { state.have = String(s.open ?? '').slice(0, 9); if (FOCUS.includes(s.focus)) state.focus = s.focus; if (starts.some(d => key(d) === s.start)) state = { ...state, start: s.start, events: cleanEvents(s.events), buys: cleanBuys(s.buys) }; } } catch {}
    function cleanEvents(e) { return Array.isArray(e) && e.length === WEEKS && e.every(x => Object.hasOwn(EVENTS, x)) ? e : null; }
    function cleanBuys(b) { if (!Array.isArray(b) || b.length !== WEEKS) return null; return b.map(w => Object.fromEntries(Object.entries(w || {}).filter(([k, n]) => Object.hasOwn(ITEMS, k) && Number.isInteger(n) && n >= 0 && n <= 99))); }
    // A saved plan that is just an earlier suggestion is not the player's own: follow the new suggestion instead. Add the old amounts here when suggest() changes.
    const EARLIER = [[{ silver: 5, advanced: 1, premium: 1, weekly: 1 }, { voucher: 3, gold: 8, weekly: 1 }, { silver: 6, gold: 4, advanced: 1 }, { silver: 6, gold: 12, advanced: 1 }]];
    const same = (a, b) => a.every((w, i) => Object.keys(ITEMS).every(k => (w[k] || 0) === (b[i][k] || 0)));
    if (state.buys && EARLIER.some(x => same(x, state.buys))) state.buys = null;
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
      add('silver', at('ammo'), 4); add('voucher', at('mobil'), 3);
      add('advanced', at('ammo'), 1); add('advanced', at('bounty'), 1); add('advanced', at('glitter'), 1); add('advanced', weapon, 1);
      add('silver', at('glitter'), 6); add('silver', at('bounty'), 6);
      add('premium', at('ammo'), 1);
      add('gold', 1, 8); add('gold', 3, 8);
      add('premium', weapon, 1); // only with a higher income
      add('silver', at('glitter'), 4, 4);
      return buys;
    }
    const current = () => state.buys || suggest();

    function coupons(n) { // vouchers -> coupons. Each small pack once per event; Deluxe and Super twice.
      let fit = new Set([0]); for (const s of [1, 2, 4, 10, 10, 20, 20]) fit = new Set([...fit, ...[...fit].map(x => x + s)]);
      const used = Math.max(...[...fit].filter(x => x <= n)); let total = used * 10;
      for (const [need, bonus] of [[20, 20], [70, 40], [200, 100]]) if (used * 10 >= need) total += bonus;
      return { total, unused: n - used };
    }
    // What every purchase is used on: [what, paid with, kind]. Goes down in order of importance and only spends what is already bought by that week.
    function uses(buys, ev) {
      const zero = () => ev.map(() => 0), spent = { gold: zero(), advanced: zero(), premium: zero(), weekly: zero() }, paid = [];
      const free = (k, w) => { let have = 0, min = Infinity; ev.forEach((_, i) => { have += (buys[i][k] || 0) - spent[k][i]; if (i >= w) min = Math.min(min, have); }); return min; };
      const pay = (pass, w, voucher, gold) => {
        const how = free(voucher, w) >= 1 ? voucher : free('gold', w) >= gold ? 'gold' : '';
        if (how) { spent[how][w] += how === 'gold' ? gold : 1; paid.push({ pass, w, voucher, gold: how === 'gold' ? gold * 500 : 0 }); }
        return !!how;
      };
      const all = ev.flatMap((_, w) => passesFor(w, ev).map(p => ({ p, w })));
      const rank = first => all.slice().sort((a, b) => first.indexOf(a.p) - first.indexOf(b.p));
      ev.forEach((_, w) => pay('week', w, 'weekly', 4));
      // Special Training comes last (gear materials only), unless the player picked it: its 500 bricks would cost the Premium Hero Growth pass.
      const late = x => x.p === 'Special Training' && state.focus !== x.p;
      const buy = some => { const got = some.filter(x => pay(x.p, x.w, 'advanced', 1)); rank(['Drone Training', state.focus, 'Exclusive Weapon', 'Hero Growth', 'Overlord Training', 'Special Training']).filter(x => got.some(g => g.p === x.p && g.w === x.w)).forEach(x => pay(x.p, x.w, 'premium', 4)); }; // Premium needs Advanced first
      const order = rank(['Drone Training', 'Hero Growth', 'Exclusive Weapon', 'Overlord Training', 'Special Training']);
      buy(order.filter(x => !late(x))); buy(order.filter(late));
      const withWhat = p => { const v = p.filter(x => !x.gold).length, g = sum(p.map(x => x.gold)); return [v && plural(v, 'voucher'), g && `${fmt(g)} Gold Bricks`].filter(Boolean).join(' + '); };
      let gold = 0, adv = 0, prem = 0;
      return ev.map((e, w) => {
        const b = buys[w], list = [], mine = pass => paid.filter(x => x.w === w && x.pass === pass), week = mine('week');
        list.push(week.length ? ['Weekly pass, all five', withWhat(week)] : ['Weekly pass, all five', 'Not covered', 'bad']);
        for (const p of passesFor(w, ev)) { const m = mine(p); if (m.length) list.push([`${p} pass, ${m.length > 1 ? 'Advanced + Premium' : 'Advanced'}`, withWhat(m)]); }
        const s = b.silver || 0, two = Math.min(6, s), three = Math.min(15, Math.floor(Math.max(0, s - 6) / 2)); let silver = 0;
        if (s && e === 'ammo') { silver = Math.min(5, s); list.push([plural(silver, 'ammo pack'), `${fmt(silver * 5000)} Silver Bricks`]); }
        if (s && (e === 'glitter' || e === 'bounty')) { silver = two + three * 2; list.push([`${two} × Value Pack II${three ? ` + ${three} × Value Pack III` : ''}`, `${fmt(silver * 5000)} Silver Bricks`]); }
        const v = b.voucher || 0, c = coupons(v), mob = e === 'mobil' ? v - c.unused : 0;
        if (mob) list.push([`Mobilization packs, ${c.total} coupons`, plural(mob, 'voucher')]);
        if (b.diamonds) list.push(['VIP time or shields', `${fmt(b.diamonds * 100)} Diamonds`]);
        gold += (b.gold || 0) - spent.gold[w]; adv += (b.advanced || 0) - spent.advanced[w]; prem += (b.premium || 0) - spent.premium[w];
        const keep = [gold && `${fmt(gold * 500)} Gold Bricks`, s > silver && `${fmt((s - silver) * 5000)} Silver Bricks`, v > mob && plural(v - mob, 'Mobilization voucher'), adv && plural(adv, 'Advanced voucher'), prem && plural(prem, 'Premium voucher')].filter(Boolean);
        if (keep.length) list.push([w === WEEKS - 1 ? 'Save for next month' : 'Save for later weeks', keep.join(' + '), 'keep']);
        return list;
      });
    }

    box.innerHTML = `
<p class="crystal-based">Based on <b id="planBased"></b> crystals a week. <button type="button" id="planBack">Change my numbers</button></p>
<p class="crystal-based crystal-own" id="planOwn" hidden><b>You are looking at your own changed plan.</b> <button type="button" id="planReset">Use the suggested plan</button></p>
<div class="crystal-weekbar" id="planBar" role="group" aria-label="Choose a week"></div>
<p id="planStatus" class="crystal-warn" role="status" hidden></p>
<article class="panel crystal-week" id="planWeek"></article>
<details class="panel"><summary>Plan settings</summary><div class="crystal-ask">
<label>First week<select id="planStart">${starts.map((d, i) => `<option value="${key(d)}">${i === 0 ? 'This week, ' : ''}${range(d)}</option>`).join('')}</select></label>
<label>Crystals you start with<input id="planHave" inputmode="numeric" placeholder="0" maxlength="9"><small>Leave empty to start at 0</small></label>
<label>Next Premium pass after Drone<select id="planFocus">${FOCUS.map(p => `<option>${p}</option>`).join('')}</select><small>Pick what your main team needs most</small></label></div></details>
<details class="panel"><summary>Good to know</summary><ul class="crystal-list">
<li>Your crystals come in during the week, so buy the event items first and the rest by Sunday.</li>
<li>The weeks are for server 681. If the event in the game is different, press Change this week and pick the right one.</li>
<li>Read a voucher’s description before you use it on a pass.</li>
<li>Shop limits reset on the 1st of each month.</li>
<li>Prices and event weeks come from player guides (cpt-hedge.com, lastwarac.com, lastwarhub.com).</li></ul></details>`;
    const $ = id => document.getElementById(id), weekEl = $('planWeek');
    $('planHave').value = state.have; $('planFocus').value = state.focus;
    let shown = 0, editing = false; // the week on screen

    const row = (a, b, kind) => `<li${kind ? ` class="${kind}"` : ''}><span>${a}</span><b>${b}</b></li>`;
    function render() { // draws the week on screen; not called while typing an amount
      const ev = events(), b = current()[shown], w = shown, e = ev[w], items = Object.keys(ITEMS).filter(k => k in b && (editing || b[k]));
      const pass = passesFor(w, ev).map(p => p === 'Exclusive Weapon' ? p + ' (from Thursday)' : p).join(' + ');
      $('planStart').value = key(startDate());
      $('planBar').innerHTML = ev.map((x, i) => `<button type="button" data-show="${i}" aria-pressed="${i === w}"><b>${range(addDays(startDate(), 7 * i))}</b><span>${EVENTS[x][2]}</span></button>`).join('');
      weekEl.innerHTML = `<div class="crystal-head"><div><h2>${EVENTS[e][0]}</h2><p>${range(addDays(startDate(), 7 * w))}${pass ? ` · Pass: ${pass}` : ''}</p></div><button type="button" class="secondary" data-edit aria-pressed="${editing}">${editing ? 'Done' : 'Change this week'}</button></div>
${editing ? `<label class="crystal-event">Event this week<select data-event>${Object.entries(EVENTS).map(([k, v]) => `<option value="${k}"${k === e ? ' selected' : ''}>${v[0]}</option>`).join('')}</select></label>` : ''}
<div class="crystal-two"><section><h3>Buy in the Crystal Shop</h3>
${editing ? items.map(k => `<div class="crystal-buy" data-item="${k}"><div><b>${ITEMS[k][0]}</b><small>${fmt(ITEMS[k][1])} each, max ${ITEMS[k][2]} a month</small></div><div class="crystal-step"><button type="button" data-step="-1" aria-label="One less ${ITEMS[k][0]}">−</button><input inputmode="numeric" maxlength="2" value="${b[k]}" aria-label="${ITEMS[k][0]}"><button type="button" data-step="1" aria-label="One more ${ITEMS[k][0]}">+</button></div></div>`).join('')
    + `<select data-add aria-label="Add an item"><option value="">+ Add something else</option>${Object.entries(ITEMS).filter(([k]) => !(k in b)).map(([k, v]) => `<option value="${k}">${v[0]}, ${fmt(v[1])}</option>`).join('')}</select>`
    : `<ul class="crystal-lines">${items.map(k => row(`${b[k]} × ${ITEMS[k][0]}`, fmt(b[k] * ITEMS[k][1]))).join('') || '<li>Nothing. Save your crystals.</li>'}</ul>`}
<ul class="crystal-lines crystal-sum" data-sum></ul></section>
<section><h3>Then use it on</h3><ul class="crystal-lines" data-use></ul><p class="crystal-tip"><b>In the event:</b> ${EVENTS[e][1]}</p></section></div>`;
      renderTotals();
    }
    function renderTotals() {
      const ev = events(), buys = current(), m = money(), bal = balances(buys), w = shown, open = w ? bal[w - 1] : m.open;
      weekEl.querySelector('[data-use]').innerHTML = uses(buys, ev)[w].map(x => row(...x)).join('');
      weekEl.querySelector('[data-sum]').innerHTML = (open ? row(w ? 'Left from last week' : 'You start with', fmt(open), open < 0 ? 'bad' : '') : '') + row('You earn', '+ ' + fmt(m.earn[w])) + row('You spend', '− ' + fmt(cost(buys[w]))) + row('Left after this week', fmt(bal[w]), bal[w] < 0 ? 'total bad' : 'total');
      $('planBased').textContent = fmt(perWeek);
      $('planBar').querySelectorAll('button').forEach((x, i) => x.classList.toggle('short', bal[i] < 0));
      const over = Object.keys(ITEMS).filter(k => sum(buys.map(b => b[k] || 0)) > ITEMS[k][2]), low = bal.findIndex(b => b < 0);
      const msg = Number.isNaN(haveNow()) ? 'Crystals you start with must be a whole number.' : low >= 0 ? `You are ${fmt(-bal[low])} crystals short in the week of ${range(addDays(startDate(), 7 * low))}. Buy less, or move something to a later week.`
        : over.length ? `Over the monthly shop limit: ${over.map(k => `${ITEMS[k][0]} (max ${ITEMS[k][2]})`).join(', ')}.` : '';
      $('planStatus').textContent = msg; $('planStatus').hidden = !msg;
      $('planOwn').hidden = !state.buys && !state.events;
    }
    const own = () => (state.buys ||= suggest()); // the first change turns the suggestion into the player's own plan

    $('planBar').addEventListener('click', e => { const b = e.target.closest('[data-show]'); if (!b) return; shown = +b.dataset.show; render(); $('planBar').children[shown].focus(); });
    weekEl.addEventListener('click', e => {
      if (e.target.closest('[data-edit]')) { editing = !editing; render(); weekEl.querySelector('[data-edit]').focus(); return; }
      const b = e.target.closest('[data-step]'); if (!b) return;
      const line = b.closest('[data-item]'), k = line.dataset.item, buys = own();
      buys[shown][k] = Math.max(0, Math.min(99, (buys[shown][k] || 0) + Number(b.dataset.step))); line.querySelector('input').value = buys[shown][k]; renderTotals(); save();
    });
    weekEl.addEventListener('input', e => {
      const line = e.target.closest('[data-item]'); if (!line) return;
      const t = e.target.value.replace(/\D/g, ''); if (t !== e.target.value) e.target.value = t;
      own()[shown][line.dataset.item] = Number(t || 0); renderTotals(); save();
    });
    weekEl.addEventListener('change', e => {
      if (e.target.matches('[data-event]')) { state.events = events().slice(); state.events[shown] = e.target.value; }
      else if (e.target.matches('[data-add]') && e.target.value) own()[shown][e.target.value] = 1; else return;
      render(); save();
    });
    $('planHave').addEventListener('input', e => { state.have = e.target.value; render(); save(); });
    $('planStart').addEventListener('change', e => { state.start = e.target.value; state.events = null; state.buys = null; shown = 0; render(); save(); });
    $('planFocus').addEventListener('change', e => { state.focus = e.target.value; renderTotals(); save(); });
    $('planReset').onclick = () => { state.events = null; state.buys = null; editing = false; render(); save(); };
    $('planBack').onclick = () => showTab('Numbers');
    return { update(week, perDay, perEventDay) { perWeek = Math.round(week); factoryDay = perDay; eventDay = perEventDay; render(); } };
  })();

  function showTab(name) {
    for (const t of ['Numbers', 'Plan']) { const on = t === name; document.getElementById('crystal' + t).hidden = !on; const b = document.getElementById('tab' + t); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
  }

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
  showTab(saved.hit ? 'Plan' : 'Numbers'); // people who have filled in their numbers land on the plan
  const go = name => { showTab(name); window.scrollTo(0, 0); };
  $('tabNumbers').onclick = () => go('Numbers'); $('tabPlan').onclick = $('crystalGo').onclick = () => go('Plan');
  document.querySelector('.crystal-tabs').addEventListener('keydown', e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; const to = $('crystalPlan').hidden ? 'Plan' : 'Numbers'; showTab(to); $('tab' + to).focus(); });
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
