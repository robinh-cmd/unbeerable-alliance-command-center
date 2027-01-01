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
  const DEFAULTS = { factory: 25, season: 7, hit: '', bossDays: 6, vsDays: 6, chest: 6, extra: '' };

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
<label>Best boss hit this week<input name="hit" inputmode="decimal" placeholder="e.g. 6.70" maxlength="14"><small>As shown on the Crystal Boss, e.g. 6.70G</small></label>
<label>Highest VS chest you open<select name="chest"><option value="0">None</option>${opts(1, 6, n => `Chest ${n} (${VS_POINTS[n - 1]} points)`)}</select></label></div>
<p class="crystal-error" id="crystalError" role="alert" hidden></p>
<div class="crystal-result" aria-live="polite"><span>You earn about</span><strong id="crystalWeek">0</strong><span>crystals a week</span>
<p><b id="crystalDay">0</b> a day · <b id="crystalMonth">0</b> in <span id="crystalMonthLabel"></span></p>
<p class="crystal-missing" id="crystalMissing">Your boss damage reward is not included yet. Fill in your best boss hit to add it.</p></div>
<div id="crystalMore"></div>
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
    const starts = Array.from({ length: 9 }, (_, i) => addDays(thisMonday, 7 * (i - 3))); // three weeks back, so a running plan is kept until it ends
    const firstMonday = (y, m) => { const d = new Date(y, m, 1); return addDays(d, (8 - d.getDay()) % 7); };
    // Everybody gets the same four weeks: from the first Monday of the month. In the last of those weeks the next month is shown.
    function usualStart() {
      const d = firstMonday(today.getFullYear(), today.getMonth());
      return thisMonday - d >= 21 * DAY - DAY / 2 ? firstMonday(d.getFullYear(), d.getMonth() + 1) : d;
    }
    const short = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const range = d => { const e = addDays(d, 6); return d.getMonth() === e.getMonth() ? `${d.getDate()}–${short(e)}` : `${short(d)}–${short(e)}`; };
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const eventFor = d => { const w = Math.round((d - SEASON_START) / (7 * DAY)); return w < 0 ? 'none' : w < 8 ? SEASON_WEEKS[w] : OFF_WEEKS[(w - 8) % 4]; };

    const hasWeapon = d => WEAPON_WEEKS.includes(Math.round((d - SEASON_START) / (7 * DAY)) + 1);
    const passesFor = (w, ev) => [PASSES[ev[w]], hasWeapon(addDays(startDate(), 7 * w)) && 'Exclusive Weapon'].filter(Boolean);

    const FOCUS = ['Exclusive Weapon', 'Hero Growth', 'Overlord Training', 'Special Training'];
    let perWeek = 0, state = { start: key(usualStart()), done: [], focus: 'Exclusive Weapon', have: '', events: null, buys: null };
    try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); if (s && typeof s === 'object') { state.have = String(s.open ?? '').slice(0, 9); if (FOCUS.includes(s.focus)) state.focus = s.focus; if (starts.some(d => key(d) === s.start)) state = { ...state, start: s.start, events: cleanEvents(s.events), buys: cleanBuys(s.buys), done: Array.isArray(s.done) ? s.done.filter(x => typeof x === 'string').slice(0, 99) : [] }; } } catch {}
    function cleanEvents(e) { return Array.isArray(e) && e.length === WEEKS && e.every(x => Object.hasOwn(EVENTS, x)) ? e : null; }
    function cleanBuys(b) { if (!Array.isArray(b) || b.length !== WEEKS) return null; return b.map(w => Object.fromEntries(Object.entries(w || {}).filter(([k, n]) => Object.hasOwn(ITEMS, k) && Number.isInteger(n) && n >= 0 && n <= 99))); }
    // A saved plan that is just an earlier suggestion is not the player's own: follow the new suggestion instead. Add the old amounts here when suggest() changes.
    const EARLIER = [[{ silver: 5, advanced: 1, premium: 1, weekly: 1 }, { voucher: 3, gold: 8, weekly: 1 }, { silver: 6, gold: 4, advanced: 1 }, { silver: 6, gold: 12, advanced: 1 }],
      [{ silver: 4, advanced: 1, premium: 1, weekly: 1 }, { voucher: 3, gold: 8, weekly: 1 }, { silver: 6, gold: 4, advanced: 2 }, { silver: 6, gold: 12, advanced: 1 }]];
    const same = (a, b) => a.every((w, i) => Object.keys(ITEMS).every(k => (w[k] || 0) === (b[i][k] || 0)));
    if (state.buys && EARLIER.some(x => same(x, state.buys))) state.buys = null;
    const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ start: state.start, focus: state.focus, open: state.have, events: state.events, buys: state.buys, done: state.done })); } catch {} };

    const startDate = () => starts.find(d => key(d) === state.start) || usualStart();
    const haveNow = () => { const t = state.have.replace(/[\s.,]/g, ''); return t === '' ? 0 : /^\d+$/.test(t) ? Number(t) : NaN; };
    const events = () => state.events || Array.from({ length: WEEKS }, (_, i) => eventFor(addDays(startDate(), 7 * i)));
    function money() { return { open: haveNow() || 0, earn: Array(WEEKS).fill(perWeek) }; } // starts at 0: nothing is carried over from before the first week
    // Shop limits reset on the 1st. A week that crosses into a new month uses the new month's limits.
    const monthOf = w => addDays(startDate(), 7 * w + 6).getMonth();
    const bought = (buys, item, month) => sum(buys.map((b, w) => monthOf(w) === month ? b[item] || 0 : 0));
    const cost = w => sum(Object.entries(w).map(([k, n]) => ITEMS[k][1] * n));
    function balances(buys) { const m = money(); let b = m.open; return m.earn.map((e, i) => (b += e - cost(buys[i]))); }

    // Robin's plan (2026-12-30), most important first, so smaller incomes lose the least important things.
    // Weekly pass every week: 2 vouchers, then 4 Gold Brick purchases (2,000 bricks) a week. All 24 Gold Bricks are bought for weekly and battle passes.
    // Ammo Bonanza has 5 packs, so 5 Silver Bricks. If the 5th does not fit, Bounty Hunter gets one less. Never at the cost of a pass or a Gold Brick.
    function suggest() {
      const four = build(4, 6), ev = events(), golds = b => sum(b.map(w => w.gold || 0));
      const passes = b => uses(b, ev).flat().map(x => x[0] + (x[2] || '')).filter(x => x.includes(' pass,')).join();
      return [build(5, 6), build(5, 5)].find(b => passes(b) === passes(four) && golds(b) >= golds(four)) || four;
    }
    function build(ammo, bounty) {
      const ev = events(), buys = ev.map(() => ({}));
      const room = w => Math.min(...balances(buys).slice(w));
      const add = (item, w, want, chunk = 1) => {
        if (w < 0) return 0;
        const n = Math.floor(Math.min(want, ITEMS[item][2] - bought(buys, item, monthOf(w)), Math.max(0, room(w)) / ITEMS[item][1]) / chunk) * chunk;
        if (n > 0) buys[w][item] = (buys[w][item] || 0) + n; return Math.max(0, n);
      };
      const at = e => ev.indexOf(e), weapon = ev.map((_, w) => w).filter(w => passesFor(w, ev).includes('Exclusive Weapon'));
      ev.forEach((_, w) => add('weekly', w, 1) || add('gold', w, 4, 4));
      add('silver', at('ammo'), ammo); add('voucher', at('mobil'), 3);
      add('advanced', at('ammo'), 1); add('advanced', at('bounty'), 1); add('advanced', at('glitter'), 1); weapon.slice(-1).forEach(w => add('advanced', w, 1));
      add('silver', at('glitter'), 6); add('silver', at('bounty'), bounty);
      add('premium', at('ammo'), 1);
      if (ev.join() === 'ammo,mobil,bounty,glitter') { add('gold', 1, 8); add('gold', 3, 8); } // the usual month
      else { // other start weeks: Gold for each Premium pass in its own week or the ones before, then the rest of the month's Gold
        const premium = { 'Exclusive Weapon': weapon.at(-1) ?? -1, 'Hero Growth': at('bounty'), 'Overlord Training': at('glitter') };
        for (const p of [...new Set([state.focus, ...Object.keys(premium)])]) { const before = buys.map(b => ({ ...b })); let left = 4; for (let w = premium[p] ?? -1; w >= 0 && left; w--) left -= add('gold', w, left); if (left) before.forEach((b, w) => { buys[w] = b; }); } // all of it or nothing
        for (let w = WEEKS - 1; w >= 0; w--) add('gold', w, ITEMS.gold[2]);
      }
      weapon.slice(-1).forEach(w => add('premium', w, 1)); // only with a higher income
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
        list.push(week.length ? ['Weekly pass, all five', withWhat(week)] : ['Weekly pass, all five', 'Needs 20,000 crystals', 'bad']);
        for (const p of passesFor(w, ev)) { const m = mine(p); if (m.length) list.push([`${p} pass, ${m.length > 1 ? 'Advanced + Premium' : 'Advanced'}`, withWhat(m)]); }
        const s = b.silver || 0, two = Math.min(6, s), three = Math.min(15, Math.floor(Math.max(0, s - 6) / 2)); let silver = 0;
        if (s && e === 'ammo') { silver = Math.min(5, s); list.push([plural(silver, 'ammo pack'), `${fmt(silver * 5000)} Silver Bricks`]); }
        if (s && (e === 'glitter' || e === 'bounty')) { silver = two + three * 2; list.push([`${two} × Value Pack II${three ? ` + ${three} × Value Pack III` : ''}`, `${fmt(silver * 5000)} Silver Bricks`]); }
        const v = b.voucher || 0, c = coupons(v), mob = e === 'mobil' ? v - c.unused : 0;
        if (mob) list.push([`Mobilization packs, ${c.total} coupons`, plural(mob, 'voucher')]);
        if (b.diamonds) list.push(['VIP time or shields', `${fmt(b.diamonds * 100)} Diamonds`]);
        gold += (b.gold || 0) - spent.gold[w]; adv += (b.advanced || 0) - spent.advanced[w]; prem += (b.premium || 0) - spent.premium[w];
        const keep = [gold && `${fmt(gold * 500)} Gold Bricks`, s > silver && `${fmt((s - silver) * 5000)} Silver Bricks`, v > mob && plural(v - mob, 'Mobilization voucher'), adv && plural(adv, 'Advanced voucher'), prem && plural(prem, 'Premium voucher')].filter(Boolean);
        if (keep.length) list.push(['Save for later', keep.join(' + '), 'keep']);
        return list;
      });
    }

    box.innerHTML = `
<p class="crystal-based">Based on <b id="planBased"></b> crystals a week<span id="planNoHit">, without your boss damage</span>. <button type="button" id="planBack">Change my numbers</button></p>
<p class="crystal-based crystal-own" id="planOwn" hidden><b>You are looking at your own changed plan.</b> <button type="button" id="planReset">Use the suggested plan</button></p>
<div class="crystal-weekbar" id="planBar" role="group" aria-label="Choose a week"></div>
<p id="planStatus" class="crystal-warn" role="status" hidden></p>
<button type="button" class="crystal-all" id="planAll" aria-pressed="false"></button>
<article class="panel crystal-week" id="planWeek"></article>
<details class="panel"><summary>Plan settings</summary><div class="crystal-ask">
<label>First week<select id="planStart">${starts.filter(d => d >= thisMonday || key(d) === state.start).map(d => `<option value="${key(d)}">${+d === +thisMonday ? 'This week, ' : ''}${range(d)}</option>`).join('')}</select></label>
<label>Crystals you start with<input id="planHave" inputmode="numeric" placeholder="0" maxlength="9"><small>Leave empty to start at 0</small></label>
<label>Next Premium pass after Drone<select id="planFocus">${FOCUS.map(p => `<option>${p}</option>`).join('')}</select><small>Pick what your main team needs most</small></label></div></details>
<details class="panel"><summary>Good to know</summary><ul class="crystal-list">
<li>Your crystals come in during the week, so buy the event items first and the rest by Sunday.</li>
<li>The weeks are for server 681. If the event in the game is different, press Change this week and pick the right one.</li>
<li>Tick off what you have done. The ticks are saved on this device only.</li>
<li>Read a voucher’s description before you use it on a pass.</li>
<li>Shop limits reset on the 1st of each month.</li>
<li>Prices and event weeks come from player guides (cpt-hedge.com, lastwarac.com, lastwarhub.com).</li></ul></details>`;
    const $ = id => document.getElementById(id), weekEl = $('planWeek');
    $('planHave').value = state.have; $('planFocus').value = state.focus;
    const thisWeek = () => Math.round((thisMonday - startDate()) / (7 * DAY)); // position of today's week in the plan
    const inPlan = w => w >= 0 && w < WEEKS;
    let shown = inPlan(thisWeek()) ? thisWeek() : 0, editing = false, whole = false; // the week on screen, or the whole month

    const tick = (id, a, b, kind) => { const on = state.done.includes(id); return `<li class="tick${on ? ' done' : ''}${kind ? ' ' + kind : ''}"><label><input type="checkbox" data-tick="${id}"${on ? ' checked' : ''}><span>${a}</span></label><b>${b}</b></li>`; };
    const weekIds = (w, buys, use) => [...Object.keys(ITEMS).filter(k => buys[w][k]).map(k => `${w}:${k}`), ...use[w].filter(x => !x[2]).map(x => `${w}:${x[0]}`)];
    const buyText = b => Object.keys(ITEMS).filter(k => b[k]).map(k => `${b[k]} × ${ITEMS[k][0]}`);
    function asText() {
      const ev = events(), buys = current(), use = uses(buys, ev);
      return ['Crystal plan, ' + short(startDate()) + '–' + short(addDays(startDate(), 27)), ...ev.map((e, w) => `\n${range(addDays(startDate(), 7 * w))}: ${EVENTS[e][0]}\nBuy: ${buyText(buys[w]).join(', ') || 'nothing'}\nUse on: ${use[w].filter(x => !x[2]).map(x => `${x[0]} (${x[1]})`).join(', ') || 'nothing'}`)].join('\n');
    }
    function renderWhole() {
      const ev = events(), buys = current(), use = uses(buys, ev), bal = balances(buys);
      weekEl.innerHTML = `<div class="crystal-head"><div><h2>All 4 weeks</h2><p>${short(startDate())}–${short(addDays(startDate(), 27))}</p></div><button type="button" class="secondary" data-copy>Copy as text</button></div>
<div class="crystal-month">${ev.map((e, w) => `<section><h3>${range(addDays(startDate(), 7 * w))}<span>${EVENTS[e][0]}</span></h3><h4>Buy</h4><ul>${buyText(buys[w]).map(x => `<li>${x}</li>`).join('') || '<li>Nothing</li>'}</ul><h4>Use it on</h4><ul>${use[w].map(x => `<li${x[2] ? ` class="${x[2]}"` : ''}>${x[0]}: ${x[1]}</li>`).join('')}</ul><p>Spend ${fmt(cost(buys[w]))} · Left ${fmt(bal[w])}</p></section>`).join('')}</div>`;
    }
    const row = (a, b, kind) => `<li${kind ? ` class="${kind}"` : ''}><span>${a}</span><b>${b}</b></li>`;
    function render() { // draws the week on screen; not called while typing an amount
      const ev = events(), b = current()[shown], w = shown, e = ev[w], items = Object.keys(ITEMS).filter(k => k in b && (editing || b[k]));
      const pass = passesFor(w, ev).map(p => p === 'Exclusive Weapon' ? p + ' (from Thursday)' : p).join(' + ');
      $('planStart').value = key(startDate());
      $('planBar').innerHTML = ev.map((x, i) => `<button type="button" data-show="${i}" aria-pressed="${!whole && i === w}"><b>${i === thisWeek() ? 'This week' : range(addDays(startDate(), 7 * i))}</b><span>${EVENTS[x][2]}</span></button>`).join('');
      $('planAll').textContent = whole ? 'Back to one week' : 'Show all 4 weeks'; $('planAll').setAttribute('aria-pressed', whole);
      if (whole) { renderWhole(); renderTotals(); return; }
      weekEl.innerHTML = `<div class="crystal-head"><div><h2>${EVENTS[e][0]}</h2><p>${range(addDays(startDate(), 7 * w))}${pass ? ` · Pass: ${pass}` : ''}</p></div><button type="button" class="secondary" data-edit aria-pressed="${editing}">${editing ? 'Done' : 'Change this week'}</button></div>
${editing ? `<label class="crystal-event">Event this week<select data-event>${Object.entries(EVENTS).map(([k, v]) => `<option value="${k}"${k === e ? ' selected' : ''}>${v[0]}</option>`).join('')}</select></label>` : ''}
<div class="crystal-two"><section><h3>Buy in the Crystal Shop</h3>
${editing ? items.map(k => `<div class="crystal-buy" data-item="${k}"><div><b>${ITEMS[k][0]}</b><small>${fmt(ITEMS[k][1])} each, max ${ITEMS[k][2]} a month</small></div><div class="crystal-step"><button type="button" data-step="-1" aria-label="One less ${ITEMS[k][0]}">−</button><input inputmode="numeric" maxlength="2" value="${b[k]}" aria-label="${ITEMS[k][0]}"><button type="button" data-step="1" aria-label="One more ${ITEMS[k][0]}">+</button></div></div>`).join('')
    + `<select data-add aria-label="Add an item"><option value="">+ Add something else</option>${Object.entries(ITEMS).filter(([k]) => !(k in b)).map(([k, v]) => `<option value="${k}">${v[0]}, ${fmt(v[1])}</option>`).join('')}</select>`
    : `<ul class="crystal-lines">${items.map(k => tick(`${w}:${k}`, `${b[k]} × ${ITEMS[k][0]}`, fmt(b[k] * ITEMS[k][1]))).join('') || '<li>Nothing. Save your crystals.</li>'}</ul>`}
<ul class="crystal-lines crystal-sum" data-sum></ul></section>
<section><h3>Then use it on</h3><ul class="crystal-lines" data-use></ul><p class="crystal-tip"><b>In the event:</b> ${EVENTS[e][1]}</p></section></div>`;
      renderTotals();
    }
    function renderTotals() {
      const ev = events(), buys = current(), m = money(), bal = balances(buys), w = shown, open = w ? bal[w - 1] : m.open;
      const use = uses(buys, ev);
      if (!whole) {
        weekEl.querySelector('[data-use]').innerHTML = use[w].map(x => x[2] ? row(...x) : tick(`${w}:${x[0]}`, x[0], x[1])).join('');
        weekEl.querySelector('[data-sum]').innerHTML = (open ? row(w ? 'Left from last week' : 'You start with', fmt(open), open < 0 ? 'bad' : '') : '') + row('You earn', '+ ' + fmt(m.earn[w])) + row('You spend', '− ' + fmt(cost(buys[w]))) + row('Left after this week', fmt(bal[w]), bal[w] < 0 ? 'total bad' : 'total');
      }
      $('planBased').textContent = fmt(perWeek);
      $('planBar').querySelectorAll('button').forEach((x, i) => { const ids = weekIds(i, buys, use), all = ids.length > 0 && ids.every(id => state.done.includes(id)); x.classList.toggle('short', bal[i] < 0); x.classList.toggle('all-done', all); });
      const over = Object.keys(ITEMS).filter(k => ev.some((_, i) => bought(buys, k, monthOf(i)) > ITEMS[k][2])), low = bal.findIndex(b => b < 0);
      const msg = Number.isNaN(haveNow()) ? 'Crystals you start with must be a whole number.' : low >= 0 ? `You are ${fmt(-bal[low])} crystals short in the week of ${range(addDays(startDate(), 7 * low))}. Buy less, or move something to a later week.`
        : over.length ? `Over the monthly shop limit: ${over.map(k => `${ITEMS[k][0]} (max ${ITEMS[k][2]})`).join(', ')}.` : '';
      $('planStatus').textContent = msg; $('planStatus').hidden = !msg;
      $('planOwn').hidden = !state.buys && !state.events;
    }
    const own = () => (state.buys ||= suggest()); // the first change turns the suggestion into the player's own plan

    $('planBar').addEventListener('click', e => { const b = e.target.closest('[data-show]'); if (!b) return; shown = +b.dataset.show; whole = false; render(); $('planBar').children[shown].focus(); });
    $('planAll').onclick = () => { whole = !whole; editing = false; render(); };
    weekEl.addEventListener('click', async e => {
      const copy = e.target.closest('[data-copy]');
      if (copy) { let ok = true; try { await navigator.clipboard.writeText(asText()); } catch { ok = false; } copy.textContent = ok ? 'Copied' : 'Could not copy'; setTimeout(() => { copy.textContent = 'Copy as text'; }, 2000); return; }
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
      if (e.target.matches('[data-tick]')) {
        const id = e.target.dataset.tick; state.done = e.target.checked ? [...state.done, id] : state.done.filter(x => x !== id);
        e.target.closest('li').classList.toggle('done', e.target.checked); $('planBar').children[shown].classList.toggle('all-done', weekIds(shown, current(), uses(current(), events())).every(x => state.done.includes(x))); save(); return;
      }
      if (e.target.matches('[data-event]')) { state.events = events().slice(); state.events[shown] = e.target.value; }
      else if (e.target.matches('[data-add]') && e.target.value) own()[shown][e.target.value] = 1; else return;
      render(); save();
    });
    $('planHave').addEventListener('input', e => { state.have = e.target.value; render(); save(); });
    $('planStart').addEventListener('change', e => { state.start = e.target.value; state.events = null; state.buys = null; state.done = []; shown = inPlan(thisWeek()) ? thisWeek() : 0; render(); save(); });
    $('planFocus').addEventListener('change', e => { state.focus = e.target.value; renderTotals(); save(); });
    $('planReset').onclick = () => { state.events = null; state.buys = null; editing = false; render(); save(); };
    $('planBack').onclick = () => showTab('Numbers');
    return {
      update(week, noHit) { perWeek = Math.round(week); $('planNoHit').hidden = !noHit; render(); },
      month() { const d = startDate(), i = (d.getFullYear() - today.getFullYear()) * 12 + d.getMonth() - today.getMonth(); return String(Math.max(0, i)); } // which month to show the earnings for
    };
  })();

  function showTab(name) {
    for (const t of ['Numbers', 'Plan']) { const on = t === name; document.getElementById('crystal' + t).hidden = !on; const b = document.getElementById('tab' + t); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
  }

  const $ = id => document.getElementById(id), form = $('crystalForm'), f = form.elements;

  // Boss hit in G. Accepts 6.70, 6,70, 6.70G, 6700M and 6,700,000,000. Returns NaN for anything else.
  const decimal = v => {
    const m = /^([\d.,]+)([gbm]?)$/i.exec(v.replace(/\s/g, '')); if (v.trim() === '') return 0; if (!m) return NaN;
    let t = m[1]; if ((t.match(/[.,]/g) || []).length > 1) t = /^\d{1,3}([.,]\d{3})+$/.test(t) ? t.replace(/[.,]/g, '') : 'x'; // 6,700,000,000
    const n = /^(\d+[.,]?\d*|[.,]\d+)$/.test(t) ? Number(t.replace(',', '.')) : NaN;
    return /m/i.test(m[2]) ? n / 1000 : !m[2] && n >= 1e6 ? n / 1e9 : n;
  };
  const whole = v => { const t = v.replace(/[\s.,]/g, ''); return t === '' ? 0 : /^\d+$/.test(t) ? Number(t) : NaN; };

  function fill(v) { for (const k of Object.keys(DEFAULTS)) { f[k].value = v[k] ?? DEFAULTS[k]; if (f[k].tagName === 'SELECT' && f[k].selectedIndex < 0) f[k].value = DEFAULTS[k]; } }

  function calc() {
    let hit = decimal(f.hit.value), extra = whole(f.extra.value);
    const bad = Number.isNaN(hit) ? 'Write your boss hit as in the game, for example 6.70G.' : hit >= 1000 ? 'That boss hit is too high. For 6.70G, type 6.70.' : Number.isNaN(extra) ? 'Extra crystals must be a whole number.' : '';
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
    crystalPlan.update(week, !hit);
    $('crystalMissing').hidden = !!hit || !!bad;
    // The next step for each source, best first.
    const more = [], lv = +f.factory.value, ch = +f.chest.value, part = steps.findIndex(s => s < STEPS);
    if (hit && part >= 0) more.push([`Hit the boss for ${limits[part + 1]}G`, (STEPS - steps[part]) * STEP_REWARD]);
    if (ch < 6 && vsDays) more.push([`Open VS chest ${ch + 1} (${VS_POINTS[ch]} points)`, VS_CHESTS[ch] * vsDays]);
    if (lv < 25) more.push([`Upgrade the factory to level ${lv + 1}`, (FACTORY[lv] - (FACTORY[lv - 1] || 0)) * 56]);
    if (bossDays < 6) more.push(['Use all 3 boss attacks one more day', BOSS_DAILY]);
    more.sort((a, b) => b[1] - a[1]);
    $('crystalMore').innerHTML = more.length ? `<h3>Earn more</h3><ul class="crystal-lines">${more.slice(0, 3).map(([a, n]) => `<li><span>${a}</span><b>+${fmt(n)} a week</b></li>`).join('')}</ul>` : '';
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
  fill(saved); f.month.value = crystalPlan.month(); calc();
  showTab(saved.hit ? 'Plan' : 'Numbers'); // people who have filled in their numbers land on the plan
  const go = name => { showTab(name); window.scrollTo(0, 0); };
  $('tabNumbers').onclick = () => go('Numbers'); $('tabPlan').onclick = $('crystalGo').onclick = () => go('Plan');
  document.querySelector('.crystal-tabs').addEventListener('keydown', e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; const to = $('crystalPlan').hidden ? 'Plan' : 'Numbers'; showTab(to); $('tab' + to).focus(); });
  form.addEventListener('input', () => { calc(); save(); });
  form.addEventListener('submit', e => e.preventDefault());
  $('crystalReset').onclick = () => { fill(DEFAULTS); f.month.value = crystalPlan.month(); calc(); save(); };

  openFromLink(); // direct link: /#crystals
})();
