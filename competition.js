// Competition page (public, also before login): ReezOr's VS contest.
// Scores come from the game sync, push or eco from the text in Discord #reezor-contest, Today's Schedule or the day rules here
// (see supabase-contest-game.sql). This page only reads,
// except for editors, who can fix scores and names.
(() => {
  const root = document.getElementById('competition');
  if (!root) return;
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const S = { rounds: [], round: null, standings: [], days: [], unmatched: [], ignored: [], ignoredOk: false, misread: new Set(), sync: null, filter: '', open: null, scores: {}, busy: false, error: '', rulesOpen: false, allWeeks: false, allOut: false, rules: false };
  const h = s => (typeof esc === 'function' ? esc(s) : String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`));
  const editor = () => typeof isEditor !== 'undefined' && isEditor;
  const get = p => api('/rest/v1/' + p);
  const rpc = (f, b) => api('/rest/v1/rpc/' + f, { method: 'POST', body: JSON.stringify(b) });
  const M = n => n == null ? '—' : (n / 1e6).toFixed(n % 1e5 === 0 ? 1 : 2).replace(/\.?0+$/, '') + 'M';
  const full = n => n == null ? '—' : Number(n).toLocaleString('en-US');
  const dt = s => { const d = new Date(s + 'T12:00:00Z'); return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
  const ago = s => { if (!s) return 'never'; const m = Math.round((Date.now() - Date.parse(s)) / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const LOOKALIKE = { 'α': 'a', 'β': 'b', 'γ': 'y', 'δ': 'd', 'ε': 'e', 'ɛ': 'e', 'ζ': 'z', 'η': 'n', 'ι': 'i', 'κ': 'k', 'λ': 'l', 'μ': 'm', 'ν': 'v',
    'ο': 'o', 'π': 'n', 'ρ': 'p', 'σ': 'o', 'ς': 'c', 'τ': 't', 'υ': 'u', 'φ': 'o', 'χ': 'x', 'ω': 'w', 'ð': 'd', 'ŋ': 'n', 'ø': 'o', 'æ': 'ae', 'ß': 'ss',
    'а': 'a', 'в': 'b', 'е': 'e', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'ш': 'w', 'і': 'i', 'ı': 'i' };
  // same as normName in the contest-sync function: must give the same result
  const norm = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '').replace(/./gu, c => LOOKALIKE[c] ?? c);
  const ignoreKey = s => norm(s) || String(s || '').trim();
  // the game's day changes at 02:00 UTC = 03:00 CET
  const todayISO = () => new Date(Date.now() - 72e5).toISOString().slice(0, 10);
  const vsDays = r => { const out = []; for (let d = new Date(r.start_date + 'T12:00:00Z'); d <= new Date(r.end_date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay()) out.push(d.toISOString().slice(0, 10)); return out; };
  // Friday and Saturday are neutral: no maximum, only the minimum (contest_standings does the same)
  const neutral = day => [5, 6].includes(new Date(day + 'T12:00:00Z').getUTCDay());
  const ruleFor = day => {
    const r = S.round, d = S.days.find(x => x.day === day);
    if (!d) return null;
    if (neutral(day)) return { mode: 'neutral', cap: null, min: r.min_points, d };
    const cap = d.mode === 'eco' ? (d.cap || r.eco_cap) : d.cap;
    return { mode: d.mode || 'push', cap, min: r.min_points, d };
  };
  const noRule = d => d.from_game && !d.mode && !d.cap && !neutral(d.day);
  const reason = p => {
    if (p.status !== 'out') return '';
    if (p.out_reason === 'over') return `${full(p.out_points)}, over ${M(p.out_limit)}`;
    if (p.out_reason === 'under') return `${full(p.out_points)}, under ${M(p.out_limit)}`;
    return p.out_reason || 'Out';
  };

  async function load() {
    if (S.busy) return;
    S.busy = true;
    try {
      S.rounds = await get('contest_rounds?select=*&order=start_date.desc');
      if (!S.round || !S.rounds.some(r => r.id === S.round.id)) {
        const t = todayISO();
        S.round = S.rounds.find(r => r.start_date <= t && r.end_date >= t) || S.rounds[0] || null;
      } else S.round = S.rounds.find(r => r.id === S.round.id);
      if (S.round) {
        const id = S.round.id;
        [S.standings, S.days, S.unmatched, S.sync] = await Promise.all([
          rpc('contest_standings', { p_round: id }),
          get(`contest_days?round_id=eq.${id}&select=*&order=day`),
          get(`contest_unmatched?round_id=eq.${id}&select=*&order=day.desc,rank`),
          get('contest_sync?select=*').then(x => x[0] || null),
        ]);
        // new players who are not in this round (only R4s see these)
        S.ignored = []; S.ignoredOk = false;
        if (editor()) try { S.ignored = await get(`contest_ignored?round_id=eq.${id}&select=name_norm,raw_name&order=created_at`); S.ignoredOk = true; } catch (e) { console.warn('Ignored names failed to load', e); }
      }
      S.error = '';
    } catch (e) { S.error = e.message || String(e); }
    S.busy = false;
    render();
  }

  async function loadPlayer(pid) {
    S.scores[pid] = await get(`contest_scores?round_id=eq.${S.round.id}&player_id=eq.${pid}&select=day,rank,points,raw_name,suspect,edited&order=day`);
    const ex = await get(`contest_exceptions?round_id=eq.${S.round.id}&player_id=eq.${pid}&select=day,note`);
    S.scores[pid].exceptions = ex;
    render();
  }

  function playerCard(p) {
    const cls = p.status === 'out' ? 'out' : p.status === 'check' ? 'check' : 'in';
    const sub = p.status === 'out' ? `Out ${p.out_day ? dt(p.out_day) : ''}` : p.status === 'check' ? `Check ${p.missing_days.map(dt).join(', ')}` : p.last_points != null ? `Last: ${M(p.last_points)}` : 'In';
    const open = S.open === p.player_id;
    return `<button type="button" class="cmp-player ${cls}${open ? ' open' : ''}" data-pid="${p.player_id}" aria-expanded="${open}">
<span class="cmp-name">${h(p.name)}</span><span class="cmp-sub">${h(sub)}</span>${p.status === 'out' ? `<span class="cmp-why">${h(reason(p))}</span>` : ''}</button>
${open ? detail(p) : ''}`;
  }

  function detail(p) {
    const sc = S.scores[p.player_id];
    if (!sc) return `<div class="cmp-detail">Loading…</div>`;
    const days = vsDays(S.round).filter(d => d <= todayISO());
    const rows = days.map(day => {
      const rule = ruleFor(day), s = sc.find(x => x.day === day), ex = sc.exceptions.find(x => x.day === day);
      let verdict = '', cls = '';
      if (!rule) { verdict = 'No scores yet'; cls = 'muted'; }
      else if (ex) { verdict = 'Excused' + (ex.note ? ` (${ex.note})` : ''); cls = 'ok'; }
      else if (!s) { verdict = rule.d.source === 'manual' ? 'Checked by hand' : rule.d.from_game ? 'Not in the alliance list that day' : rule.d.rows_read ? 'OK (between the limits)' : 'No scores yet'; cls = rule.d.source === 'manual' || rule.d.from_game ? 'muted' : rule.d.rows_read ? 'ok' : 'muted'; }
      else if (s.points < rule.min) { verdict = `Under ${M(rule.min)}`; cls = 'bad'; }
      else if (rule.cap && s.points > rule.cap) { verdict = `Over ${M(rule.cap)}`; cls = 'bad'; }
      else { verdict = 'OK'; cls = 'ok'; }
      const tag = rule ? noRule(rule.d) ? 'Not set yet' : (rule.mode === 'neutral' ? 'Neutral' : rule.mode === 'eco' ? `Eco ≤${M(rule.cap)}` : rule.cap ? `Push ≤${M(rule.cap)}` : 'Push') : '';
      const edit = editor() && rule ? `<span class="cmp-edit"><input aria-label="Points ${dt(day)}" data-score="${day}" inputmode="numeric" value="${s ? s.points : ''}" placeholder="points"><button type="button" class="secondary" data-save-score="${day}">Save</button><button type="button" class="secondary" data-excuse="${day}">${ex ? 'Remove excuse' : 'Excuse'}</button></span>` : '';
      return `<tr><td class="nowrap">${dt(day)}</td><td class="nowrap">${h(tag)}</td><td>${s ? full(s.points) : '—'}${s?.suspect ? ' <span class="cmp-flag" title="Out of order with the ranks around it: check the screenshot">?</span>' : ''}${s?.edited ? ' <span class="cmp-flag" title="Changed by an editor">✎</span>' : ''}</td><td class="${cls}">${h(verdict)}</td>${editor() ? `<td>${edit}</td>` : ''}</tr>`;
    }).join('');
    const ov = editor() ? `<div class="cmp-override">
<label>Decision<select data-override="${p.player_id}"><option value="">From the scores</option><option value="in">Keep in</option><option value="out">Out</option></select></label>
<label>Out day<select data-override-day>${vsDays(S.round).map(d => `<option value="${d}">${dt(d)}</option>`).join('')}</select></label>
<label>Note<input data-override-note maxlength="80" placeholder="e.g. Dug during DS"></label>
<button type="button" class="primary" data-save-override="${p.player_id}">Save decision</button></div>` : '';
    return `<div class="cmp-detail"><table><thead><tr><th>Day</th><th>Rule</th><th>Points</th><th>Result</th>${editor() ? '<th>Fix</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>${p.note ? `<p class="muted small">Note: ${h(p.note)}</p>` : ''}${ov}</div>`;
  }

  function render() {
    if (S.error && !S.round) { root.innerHTML = `<div class="cmp"><p class="cmp-error">Could not load the competition: ${h(S.error)}</p></div>`; return; }
    if (!S.round) { root.innerHTML = `<div class="cmp"><article class="panel"><h3>No competition yet</h3><p class="muted">The next round shows here as soon as it starts.</p>${editor() ? newRoundForm() : ''}</article></div>`; return; }
    const r = S.round, list = S.standings;
    const f = norm(S.filter);
    const shown = list.filter(p => !f || norm(p.name).includes(f));
    const ins = shown.filter(p => p.status === 'in'), check = shown.filter(p => p.status === 'check'), outs = shown.filter(p => p.status === 'out').sort((a, b) => String(b.out_day || '').localeCompare(String(a.out_day || '')));
    const counts = { in: list.filter(p => p.status === 'in').length, check: list.filter(p => p.status === 'check').length, out: list.filter(p => p.status === 'out').length };
    const t = todayISO();
    const dayBox = day => {
      const rule = ruleFor(day);
      const open = rule && noRule(rule.d), cls = !rule ? (day < t ? 'missing' : 'future') : open ? 'missing' : rule.mode;
      const label = !rule ? (day < t ? 'No scores yet' : day === t ? 'Today, until 03:00 CET' : neutral(day) ? 'Neutral' : '') : rule.mode === 'neutral' ? 'Neutral' : open ? (editor() ? 'Push or eco?' : 'No limit yet') : rule.mode === 'eco' ? `Eco ≤${M(rule.cap)}` : rule.cap ? `Push ≤${M(rule.cap)}` : 'Push';
      const wait = rule && rule.d.source !== 'manual' && !rule.d.rows_read ? '<em>No scores yet</em>' : '';
      return `<div class="cmp-day ${cls}${day === t ? ' today' : ''}" title="${rule?.d?.rows_read ? rule.d.rows_read + ' players read' : ''}"><b>${dt(day)}</b><span>${h(label)}</span>${wait}</div>`;
    };
    // One row per VS week (Monday-Saturday); days outside the round are empty slots.
    const weeks = [];
    for (const day of vsDays(r)) {
      const d = new Date(day + 'T12:00:00Z'), mon = new Date(d); mon.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
      const key = mon.toISOString().slice(0, 10);
      if (!weeks.length || weeks[weeks.length - 1].mon !== key) weeks.push({ mon: key, days: [] });
      weeks[weeks.length - 1].days.push(day);
    }
    const isNow = w => t >= w.mon && t <= new Date(Date.parse(w.mon) + 6 * 864e5).toISOString().slice(0, 10), nowWeek = weeks.findIndex(isNow);
    const strip = weeks.map((w, i) => {
      if (!S.allWeeks && nowWeek >= 0 && i !== nowWeek) return '';
      const slots = Array.from({ length: 6 }, (_, k) => { const d = new Date(w.mon + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); });
      const sat = slots[5], cur = i === nowWeek;
      return `<div class="cmp-week${cur ? ' current' : ''}"><div class="cmp-week-label"><b>Week ${i + 1}</b><span>${dt(w.mon).slice(4)} – ${dt(sat).slice(4)}</span></div>
<div class="cmp-week-days">${slots.map(s => w.days.includes(s) ? dayBox(s) : `<div class="cmp-day off"><b>${dt(s)}</b><span>${s < r.start_date ? 'Not counted' : ''}</span></div>`).join('')}</div></div>`;
    }).join('');
    const ignoredNames = new Set(S.ignored.map(x => x.name_norm)), toFix = S.unmatched.filter(u => !ignoredNames.has(ignoreKey(u.raw_name)));
    const unmatched = editor() && (toFix.length || S.ignored.length) ? `<article class="panel cmp-tools"><div class="panel-head"><div><span class="eyebrow">${toFix.length ? 'TO FIX' : 'NEW PLAYERS'}</span><h3>${toFix.length ? 'Names the reader could not match' : 'Not in this round'}</h3></div></div>
${toFix.length ? `<p class="muted small">Pick who it is, or “New player” if they joined after the round started. The name is remembered for the rest of the round. If the reader just got it wrong, tick “Only misread” before you pick the player.</p>` : ''}
${toFix.map(u => `<div class="cmp-unmatched"><span>${dt(u.day)} · #${u.rank} · <b>${h(u.raw_name || '(no name)')}</b> · ${full(u.points)}</span>
<div class="cmp-link"><label><input type="checkbox" data-misread="${u.day}|${u.rank}"${S.misread.has(u.day + '|' + u.rank) ? ' checked' : ''}>Only misread, don’t save this name</label><select data-link="${u.day}|${u.rank}" data-raw="${h(u.raw_name || '')}" aria-label="Who is ${h(u.raw_name || 'this')}?"><option value="">Who is it?</option>${S.ignoredOk && ignoreKey(u.raw_name) ? '<option value="new">New player, not in this round</option>' : ''}${[...list].sort((a, b) => a.name.localeCompare(b.name)).map(p => `<option value="${p.player_id}">${h(p.name)}</option>`).join('')}</select></div></div>`).join('')}
${S.ignored.length ? `<div class="cmp-ignored">${toFix.length ? '<b>Not in this round</b>' : ''}<p class="muted small">New players. They don’t count in this round, and only R4s see this.</p>${S.ignored.map(x => `<span>${h(x.raw_name)}<button type="button" class="mini-btn" data-unignore="${h(x.name_norm)}" aria-label="Undo ${h(x.raw_name)}">Undo</button></span>`).join('')}</div>` : ''}</article>` : '';
    const form = (day, pick) => `<div class="cmp-dayform" data-rule>${pick ? `<label>Day<select data-rule-day>${vsDays(r).filter(d => !neutral(d)).map(d => `<option value="${d}"${d === day ? ' selected' : ''}>${dt(d)}</option>`).join('')}</select></label>` : `<b>${dt(day)}</b>`}
<label>Mode<select data-rule-mode><option value="">Choose…</option><option value="push">Push</option><option value="eco">Eco</option></select></label><label>Max (M)<input data-rule-cap inputmode="decimal" placeholder="eco: ${M(r.eco_cap).replace('M', '')}"></label><button type="button" class="secondary" data-rule-save="${pick ? '' : day}">Save</button></div>`;
    const open = S.days.filter(noRule).map(d => d.day), vsNow = vsDays(r).filter(d => d <= t && !neutral(d)).pop();
    const todo = editor() && open.length ? `<article class="panel cmp-tools"><div class="panel-head"><div><span class="eyebrow">TO DO</span><h3>Push or eco?</h3></div></div>
<p class="muted small">The scores are in, but no rule. Write it in Discord #reezor-contest, e.g. <code>${DOW[new Date(open[0] + 'T12:00:00Z').getUTCDay()]} ${+open[0].slice(8)} eco 10m max</code>, or choose it here. Until then only the minimum of ${M(r.min_points)} counts.</p>${open.map(d => form(d)).join('')}</article>` : '';
    const tools = editor() ? `<article class="panel cmp-tools"><div class="panel-head"><div><span class="eyebrow">EDITORS</span><h3>Scores from the game</h3></div><button type="button" class="secondary" id="cmpSyncNow">Update now</button></div>
<p class="muted small">The nightly sync reads everybody’s VS points just before the game day ends. Scores from: ${S.sync?.last_ok ? ago(S.sync.last_ok) : 'not yet'}. </p>
<p class="muted small">Push or eco: from the text in Discord #reezor-contest, read every 5 minutes (last ${ago(S.sync?.last_run)}). No pictures needed. Or choose it in Today’s Schedule or under “Day rules”.${S.sync?.last_error ? ` <span class="bad">Discord error: ${h(S.sync.last_error)}</span>` : ''}</p>
<details><summary>Day rules and rounds</summary>${form(vsNow, true)}${newRoundForm()}</details></article>` : '';
    const section = (title, items, cls, empty, total = items.length) => `<div class="look-head"><h2>${title}</h2><span>${total > items.length ? `latest ${items.length} of ${total}` : total}</span></div><div class="cmp-grid ${cls}">${items.map(playerCard).join('') || `<p class="muted">${empty}</p>`}</div>`;
    root.innerHTML = `<div class="cmp">
<article class="panel cmp-head"><div class="cmp-title"><h3>Giveaway VS Contest · ${h(r.name)}</h3><span>${dt(r.start_date)} – ${dt(r.end_date)}</span></div>
<p class="cmp-totals"><b class="in">${counts.in}</b> still in${counts.check ? ` <b class="check">${counts.check}</b> to check` : ''} <b class="out">${counts.out}</b> out</p>
<button type="button" class="secondary" id="cmpRules" aria-expanded="${S.rules}" aria-controls="cmpRulesText">${S.rules ? 'Hide rules' : 'Rules'}</button>
${S.rounds.length > 1 ? `<label class="cmp-round">Round<select id="cmpRound">${S.rounds.map(x => `<option value="${x.id}"${x.id === r.id ? ' selected' : ''}>${h(x.name)}</option>`).join('')}</select></label>` : ''}
<ul class="cmp-rules" id="cmpRulesText"${S.rules ? '' : ' hidden'}><li>At least ${M(r.min_points)} every VS day.</li><li>Eco days: at most ${M(r.eco_cap)}, or the day's own limit.</li><li>Push days: no maximum, unless an R4 sets one.</li><li>Friday and Saturday are neutral: no maximum, only the ${M(r.min_points)}.</li><li>One broken day means you are out.</li></ul></article>
<p class="muted small cmp-updated">${S.sync?.last_ok ? `Scores from the game, ${ago(S.sync.last_ok)}. ` : ''}Press a name to see each day.</p>
${S.error ? `<p class="cmp-error">${h(S.error)}</p>` : ''}
${todo}${unmatched}
<input class="cmp-search" id="cmpSearch" placeholder="Search a name…" value="${h(S.filter)}" aria-label="Search a name">
${section('Still in', ins, 'in', f ? 'No match here.' : 'Nobody.')}
${check.length ? section('To check', check, 'check', '') + '<p class="muted small">Not in the alliance list that day. Maybe they left.</p>' : ''}
<div class="look-head"><h2>${S.allWeeks || nowWeek < 0 ? 'All weeks' : 'This week'}</h2><span>Limits for each day</span></div>
<div class="cmp-strip" id="cmpStrip">${strip}</div>${nowWeek >= 0 && weeks.length > 1 ? `<button type="button" class="secondary cmp-more" id="cmpWeeks" aria-expanded="${S.allWeeks}" aria-controls="cmpStrip">${S.allWeeks ? 'Show this week only' : `Show all ${weeks.length} weeks`}</button>` : ''}
${section('Out', f || S.allOut ? outs : outs.slice(0, 12), 'out', f ? 'No match here.' : 'Nobody is out yet.', outs.length)}
${!f && outs.length > 12 ? `<button type="button" class="secondary cmp-more" id="cmpOut" aria-expanded="${S.allOut}">${S.allOut ? 'Show the latest 12' : `Show all ${outs.length} who are out`}</button>` : ''}
${tools}</div>`;
    const sel = root.querySelector('[data-override]');
    if (sel && S.open) { const p = list.find(x => x.player_id === S.open); const box = sel.closest('.cmp-override'); sel.value = p.status === 'out' && p.out_reason !== 'over' && p.out_reason !== 'under' ? 'out' : p.note ? 'in' : ''; if (p.out_day) box.querySelector('[data-override-day]').value = p.out_day; }
  }

  function newRoundForm() {
    return `<div class="cmp-dayform"><label>New round<input id="cmpRoundName" placeholder="Round 3" maxlength="40"></label><label>First day<input id="cmpRoundStart" type="date"></label><label>Last day<input id="cmpRoundEnd" type="date"></label><button type="button" class="secondary" id="cmpNewRound">Start round</button></div><p class="muted small">Everyone in the alliance on the first day takes part. They show up after that night’s sync.</p>`;
  }

  async function act(fn) {
    try { await fn(); await load(); } catch (e) { S.error = e.message || String(e); render(); }
  }

  root.addEventListener('input', e => {
    if (e.target.id === 'cmpSearch') {
      S.filter = e.target.value; const pos = e.target.selectionStart; render();
      const i = root.querySelector('#cmpSearch'); i.focus(); i.setSelectionRange(pos, pos);
    }
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'cmpRound') { S.round = S.rounds.find(r => r.id === +t.value); S.open = null; S.scores = {}; load(); }
    if (t.dataset.misread) S.misread[t.checked ? 'add' : 'delete'](t.dataset.misread);
    if (t.dataset.link && t.value) {
      const [day, rank] = t.dataset.link.split('|'), raw = t.dataset.raw;
      if (t.value === 'new') { act(() => api('/rest/v1/contest_ignored', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ round_id: S.round.id, name_norm: ignoreKey(raw), raw_name: raw }) })); return; }
      act(() => rpc('contest_link_name', { p_round: S.round.id, p_day: day, p_rank: +rank, p_player: +t.value, p_alias: S.misread.has(t.dataset.link) ? '' : norm(t.dataset.raw) }));
    }
  });
  root.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const rid = S.round?.id;
    if (b.dataset.pid) { const pid = +b.dataset.pid; S.open = S.open === pid ? null : pid; render(); if (S.open) loadPlayer(pid); return; }
    if (b.id === 'cmpRules') { S.rules = !S.rules; render(); root.querySelector('#cmpRules').focus(); return; }
    if (b.id === 'cmpWeeks') { S.allWeeks = !S.allWeeks; render(); root.querySelector('#cmpWeeks').focus(); return; }
    if (b.id === 'cmpOut') { S.allOut = !S.allOut; render(); root.querySelector('#cmpOut').focus({ preventScroll: S.allOut }); return; }
    if (b.id === 'cmpSyncNow') { b.disabled = true; b.textContent = 'Updating…'; act(() => rpc('contest_sync_now', {})); }
    if (b.dataset.unignore) { b.disabled = true; act(() => api(`/rest/v1/contest_ignored?round_id=eq.${rid}&name_norm=eq.${encodeURIComponent(b.dataset.unignore)}`, { method: 'DELETE' })); }
    if (b.dataset.saveScore) {
      const day = b.dataset.saveScore, pid = S.open, v = root.querySelector(`[data-score="${day}"]`).value.replace(/[^0-9]/g, '');
      act(async () => {
        if (v === '') await api(`/rest/v1/contest_scores?round_id=eq.${rid}&day=eq.${day}&player_id=eq.${pid}`, { method: 'DELETE' });
        else await api('/rest/v1/contest_scores', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ round_id: rid, day, player_id: pid, points: +v, edited: true, updated_at: new Date().toISOString() }) });
        await loadPlayer(pid);
      });
    }
    if (b.dataset.excuse) {
      const day = b.dataset.excuse, pid = S.open, has = S.scores[pid]?.exceptions.some(x => x.day === day);
      act(async () => {
        if (has) await api(`/rest/v1/contest_exceptions?round_id=eq.${rid}&day=eq.${day}&player_id=eq.${pid}`, { method: 'DELETE' });
        else { const note = prompt('Why is this day excused? (e.g. told ReezOr: no internet)', '') ?? ''; await api('/rest/v1/contest_exceptions', { method: 'POST', body: JSON.stringify({ round_id: rid, day, player_id: pid, note: note.slice(0, 80) }) }); }
        await loadPlayer(pid);
      });
    }
    if (b.dataset.saveOverride) {
      const pid = +b.dataset.saveOverride, box = b.closest('.cmp-override'), st = box.querySelector('[data-override]').value;
      act(async () => {
        if (!st) await api(`/rest/v1/contest_overrides?round_id=eq.${rid}&player_id=eq.${pid}`, { method: 'DELETE' });
        else await api('/rest/v1/contest_overrides', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ round_id: rid, player_id: pid, status: st, out_day: st === 'out' ? box.querySelector('[data-override-day]').value : null, note: box.querySelector('[data-override-note]').value.slice(0, 80) || null }) });
      });
    }
    if (b.dataset.ruleSave !== undefined) {
      const box = b.closest('[data-rule]'), day = b.dataset.ruleSave || box.querySelector('[data-rule-day]').value, mode = box.querySelector('[data-rule-mode]').value, cap = parseFloat(box.querySelector('[data-rule-cap]').value.replace(',', '.'));
      if (!mode) { S.error = 'Choose push or eco first.'; render(); return; }
      act(() => api('/rest/v1/contest_days', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ round_id: rid, day, mode, cap: cap > 0 ? Math.round(cap * 1e6) : null, source: 'editor', updated_at: new Date().toISOString() }) }));
    }
    if (b.id === 'cmpNewRound') {
      const name = root.querySelector('#cmpRoundName').value.trim(), start = root.querySelector('#cmpRoundStart').value, end = root.querySelector('#cmpRoundEnd').value;
      if (!name || !start || !end || end < start) { S.error = 'Fill in a name, a first day and a last day after it.'; render(); return; }
      act(async () => { await api('/rest/v1/contest_rounds', { method: 'POST', body: JSON.stringify({ name, start_date: start, end_date: end }) }); S.round = null; });
    }
  });

  // Load when the page is opened, and refresh every minute while it is open.
  let timer = 0;
  const watch = () => {
    const active = root.classList.contains('active');
    if (active && !timer) { load(); timer = setInterval(() => { if (!document.hidden && !root.querySelector('.cmp-detail input:focus, .cmp-tools :is(input,select):focus')) load(); }, 60e3); }
    if (!active && timer) { clearInterval(timer); timer = 0; }
  };
  new MutationObserver(watch).observe(root, { attributes: true, attributeFilter: ['class'] });
  // Editors see more: reload when the login changes.
  let wasViewer = document.body.classList.contains('viewer');
  new MutationObserver(() => {
    const v = document.body.classList.contains('viewer');
    if (v !== wasViewer) { wasViewer = v; if (root.classList.contains('active')) load(); }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  watch();
})();
