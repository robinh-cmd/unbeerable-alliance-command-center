// @ts-nocheck  (plain JavaScript parsing helpers below; Deno does not type-check this file)
// ---------------------------------------------------------------- contest-sync
// Supabase Edge Function. Reads Discord #reezor-contest with the bot "8EER Contest",
// reads the ranking screenshots with Google Cloud Vision and stores the scores.
// Called every 5 minutes by pg_cron (see supabase-contest.sql). Needs the secrets
// DISCORD_BOT_TOKEN and GOOGLE_VISION_KEY. Deploy with "Verify JWT" turned off:
// it only reads Discord and runs at most once a minute.
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

// ---------------------------------------------------------------- parsing (same as tests/contest-parse.js)
// deno-lint-ignore-file no-explicit-any
// Contest parsing helpers. Plain JavaScript so the same code runs in the Supabase
// Edge Function (Deno) and in local tests (Node). No imports.

const DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

// "Tuesday 22th push", "Wednesday 23th Eco 10m max", "eco tue", "push 15M thu", "Friday 18th".
// Returns { day: 'YYYY-MM-DD', mode: 'eco'|'push'|null, cap: number|null } or null.
function parseDayMessage(text, postedAt) {
  const t = String(text || '').toLowerCase().replace(/\(ändrad\)|\(edited\)/g, ' ');
  const wd = t.match(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?\b/);
  if (!wd) return null;
  const weekday = DAYS[wd[1]];
  const dom = t.match(/\b(\d{1,2})\s*(?:st|nd|rd|th)?\b(?!\s*(?:m\b|mil|,\d))/);
  const mode = /\beco\b/.test(t) ? 'eco' : /\bpush\b/.test(t) ? 'push' : null;
  const capM = t.match(/(\d+(?:[.,]\d+)?)\s*(m|mil|million)\b/);
  const cap = capM ? Math.round(parseFloat(capM[1].replace(',', '.')) * 1e6) : null;
  const posted = new Date(postedAt);
  // Walk back from the post date (Stockholm calendar day) to the latest matching date.
  const base = new Date(Date.UTC(posted.getUTCFullYear(), posted.getUTCMonth(), posted.getUTCDate()));
  const local = new Date(posted.getTime() + 3600e3); // CET is close enough to pick the calendar day
  base.setUTCFullYear(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const domNum = dom ? parseInt(dom[1], 10) : null;
  for (let back = 0; back < 21; back++) {
    const d = new Date(base.getTime() - back * 864e5);
    if (d.getUTCDay() !== weekday) continue;
    if (domNum && d.getUTCDate() !== domNum) continue;
    return { day: d.toISOString().slice(0, 10), mode, cap };
  }
  return null;
}

// words: [{ text, x0, y0, x1, y1 }] in pixels; width/height of the image.
// Returns rows [{ rank, name, points }] read from a Last War daily-rank screenshot.
function parseRanking(words, width, height) {
  const W = width, H = height;
  const items = words
    .filter(w => w.text && w.text.trim())
    .map(w => ({ ...w, text: w.text.trim(), cx: (w.x0 + w.x1) / 2, cy: (w.y0 + w.y1) / 2 }));
  const find = re => items.find(w => re.test(w.text));
  // The table header ("Ranking  Commander  Points") marks where rows start.
  const header = find(/^points$/i);
  const top = header ? header.y1 : H * 0.2;
  // Points: words in the right column, joined when the OCR split "15,195,500" up.
  const right = items.filter(w => w.cx > W * 0.62 && w.cy > top).sort((a, b) => a.cy - b.cy || a.x0 - b.x0);
  const groups = [];
  for (const w of right) {
    const g = groups.find(g => Math.abs(g.cy - w.cy) < H * 0.008);
    if (g) g.words.push(w); else groups.push({ cy: w.cy, words: [w] });
  }
  const rows = [];
  for (const g of groups) {
    const txt = g.words.sort((a, b) => a.x0 - b.x0).map(w => w.text).join('').replace(/[.]/g, ',');
    const pm = txt.match(/^(\d{1,3}(?:,\d{3})+|0)$/);
    if (!pm) continue;
    const points = parseInt(pm[1].replace(/,/g, ''), 10);
    const pcy = g.cy;
    // Rank: big digits in the left column at the same height.
    const rankTxt = items.filter(w => w.cx < W * 0.22 && Math.abs(w.cy - pcy) < H * 0.02 && /^\d+$/.test(w.text))
      .sort((a, b) => a.x0 - b.x0).map(w => w.text).join('');
    const rank = rankTxt ? parseInt(rankTxt, 10) : null;
    // Name: the words just above the points, in the middle column, without the alliance tag.
    const cand = items.filter(w => w.x0 >= W * 0.32 && w.x1 < W * 0.78 && w.cy < pcy - H * 0.004 && w.cy > pcy - H * 0.035 &&
      !/8EER|unBEER|^\[.EER\]$/i.test(w.text));
    let name = '';
    if (cand.length) {
      const yTop = Math.max(...cand.map(w => w.cy));
      name = cand.filter(w => Math.abs(w.cy - yTop) < H * 0.008).sort((a, b) => a.x0 - b.x0).map(w => w.text).join(' ').trim();
    }
    rows.push({ rank: rank && rank <= 120 ? rank : null, name, points, y: pcy / H });
  }
  // The green row above "Your Alliance" is the screenshot owner's own entry. Keep it
  // only when its rank was read; it is never used to work out other ranks.
  const your = items.find(w => /^your$/i.test(w.text) && items.some(o => /^alliance$/i.test(o.text) && Math.abs(o.cy - w.cy) < H * 0.01));
  const ownZone = your ? your.cy / H - 0.13 : 0.9;
  const list = rows.filter(r => r.y < ownZone).sort((a, b) => a.y - b.y);
  const own = rows.filter(r => r.y >= ownZone && r.rank);
  // A rank the OCR missed is filled in from a neighbour in the same screenshot.
  // Rows are evenly spaced, so the gap in height says how many ranks apart they are.
  const known = list.filter(r => r.rank);
  const steps = [];
  for (let i = 1; i < known.length; i++) {
    const dr = known[i].rank - known[i - 1].rank;
    if (dr > 0) steps.push((known[i].y - known[i - 1].y) / dr);
  }
  steps.sort((a, b) => a - b);
  const step = steps.length ? steps[Math.floor(steps.length / 2)] : 0.0805 * (W / H) / (1206 / 2622);
  if (known.length) for (const r of list) if (!r.rank) {
    const a = known.reduce((b, k) => Math.abs(k.y - r.y) < Math.abs(b.y - r.y) ? k : b);
    r.rank = a.rank + Math.round((r.y - a.y) / step);
    r.guessed = true;
  }
  return [...list.filter(r => r.rank > 0), ...own];
}

// Merge rows from several screenshots of the same day: one row per rank.
// When the same rank shows up twice (overlap, or the green "own" row) keep the one
// with the longer name, which is usually the cleaner read.
function mergeRows(lists) {
  const byRank = new Map();
  for (const rows of lists) for (const r of rows) {
    const old = byRank.get(r.rank);
    if (!old || (r.name.length > old.name.length && r.y < 0.8)) byRank.set(r.rank, r);
  }
  const out = [...byRank.values()].sort((a, b) => a.rank - b.rank);
  // Points must not go up as rank goes down; mark rows that break the order.
  for (let i = 0; i < out.length; i++) {
    const prev = out[i - 1], next = out[i + 1];
    out[i].suspect = !!((prev && prev.rank === out[i].rank - 1 && out[i].points > prev.points) ||
      (next && next.rank === out[i].rank + 1 && out[i].points < next.points && prev && prev.rank === out[i].rank - 1 && prev.points < next.points));
  }
  return out;
}

// Do the screenshots reach past both limits? Ranks that are not on them must then lie
// between the cap and the minimum. Returns the rank ranges nobody can see that could
// hide a broken rule.
function coverage(rows, min, cap, nPlayers) {
  const gaps = [];
  if (!rows.length) return { complete: false, gaps: ['no rows'] };
  const first = rows[0], last = rows[rows.length - 1];
  if (first.rank > 1 && (cap || first.points < min)) gaps.push(`above #${first.rank}`);
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    if (b.rank <= a.rank + 1) continue;
    const hidesCap = cap && a.points > cap;      // ranks below a could still be over the cap
    const hidesMin = b.points < min;             // ranks above b could already be under the minimum
    if (hidesCap && hidesMin) gaps.push(`#${a.rank + 1}-${b.rank - 1}`);
    else if (hidesCap) gaps.push(`below #${a.rank}`);
    else if (hidesMin) gaps.push(`above #${b.rank}`);
  }
  if ((cap && last.points > cap) || (last.points >= min && last.rank < nPlayers)) gaps.push(`below #${last.rank}`);
  return { complete: gaps.length === 0, gaps };
}

// Game names mix in Greek/Cyrillic letters that look Latin (Μαηυ = Manu, Pøsεįðøŋ = Poseidon):
// fold them to the Latin letter they look like before comparing.
const LOOKALIKE = { 'α': 'a', 'β': 'b', 'γ': 'y', 'δ': 'd', 'ε': 'e', 'ɛ': 'e', 'ζ': 'z', 'η': 'n', 'ι': 'i', 'κ': 'k', 'λ': 'l', 'μ': 'm', 'ν': 'v',
  'ο': 'o', 'π': 'n', 'ρ': 'p', 'σ': 'o', 'ς': 'c', 'τ': 't', 'υ': 'u', 'φ': 'o', 'χ': 'x', 'ω': 'w', 'ð': 'd', 'ŋ': 'n', 'ø': 'o', 'æ': 'ae', 'ß': 'ss',
  'а': 'a', 'в': 'b', 'е': 'e', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'ш': 'w', 'і': 'i', 'ı': 'i' };
function normName(s) {
  return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '').replace(/./gu, c => LOOKALIKE[c] ?? c);
}

function similarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

// players: [{ id, name }], aliases: [{ alias_norm, player_id }]. Returns player id or null.
function matchPlayer(rawName, players, aliases) {
  const n = normName(rawName);
  if (!n) return null;
  const alias = aliases.find(a => a.alias_norm === n);
  if (alias) return alias.player_id;
  // compare with every name and every known other spelling; best player must stand out
  const best = new Map();
  const consider = (id, s) => { if (s > (best.get(id) || 0)) best.set(id, s); };
  for (const p of players) consider(p.id, similarity(n, normName(p.name)));
  for (const a of aliases) consider(a.player_id, similarity(n, a.alias_norm));
  const ranked = [...best.entries()].sort((x, y) => y[1] - x[1]);
  const [top, next] = ranked;
  if (top && top[1] >= 0.72 && top[1] - (next ? next[1] : 0) >= 0.08) return top[0];
  return null;
}



const CHANNEL = "1573803897313820856"; // #reezor-contest
const MAX_IMAGE_MESSAGES = 2;          // screenshot messages per run (keeps each run short)
const SB = Deno.env.get("SUPABASE_URL") || "https://dznwbouaslgmdzfjglcm.supabase.co";
// service key: the classic one, or the first of the new secret keys
const SK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  (() => { try { return Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"))[0] as string; } catch { return ""; } })();

async function db(path: string, opts: { method?: string; body?: unknown; prefer?: string } = {}) {
  const r = await fetch(`${SB}/rest/v1/${path}`, {
    method: opts.method || "GET",
    headers: { apikey: SK, ...(SK.startsWith("eyJ") ? { Authorization: `Bearer ${SK}` } : {}), "Content-Type": "application/json", ...(opts.prefer ? { Prefer: opts.prefer } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  if (!r.ok) throw new Error(`database ${opts.method || "GET"} ${path.split("?")[0]}: ${r.status} ${await r.text()}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
const q = (v: string | number) => encodeURIComponent(String(v));

async function discordMessages() {
  const r = await fetch(`https://discord.com/api/v10/channels/${CHANNEL}/messages?limit=100`, {
    headers: { Authorization: `Bot ${Deno.env.get("DISCORD_BOT_TOKEN")}` },
  });
  if (!r.ok) throw new Error(`Discord ${r.status}: ${await r.text()}`);
  const list = await r.json();
  return list.sort((a: any, b: any) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
}

async function vision(att: any) {
  const key = Deno.env.get("GOOGLE_VISION_KEY");
  const call = async (image: unknown) => {
    const r = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${key}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requests: [{ image, features: [{ type: "TEXT_DETECTION" }] }] }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(`Vision ${r.status}: ${j?.error?.message || ""}`);
    return j.responses?.[0] || {};
  };
  let res = await call({ source: { imageUri: att.url } });
  if (res.error) { // Google could not fetch the Discord link: send the picture itself
    const img = await fetch(att.url);
    if (!img.ok) throw new Error(`picture download ${img.status}`);
    res = await call({ content: encodeBase64(new Uint8Array(await img.arrayBuffer())) });
    if (res.error) throw new Error(`Vision: ${res.error.message}`);
  }
  const page = res.fullTextAnnotation?.pages?.[0];
  const width = att.width || page?.width, height = att.height || page?.height;
  const words = (res.textAnnotations || []).slice(1).map((a: any) => {
    const xs = a.boundingPoly.vertices.map((v: any) => v.x || 0), ys = a.boundingPoly.vertices.map((v: any) => v.y || 0);
    return { text: a.description, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  return parseRanking(words, width, height);
}

async function mapLimit<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>) {
  const out: R[] = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

const isImage = (a: any) => (a.content_type || "").startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(a.filename || "");

// Rebuild one day from every Discord message for it.
async function recomputeDay(roundId: number, day: string) {
  const [existing] = await db(`contest_days?round_id=eq.${roundId}&day=eq.${day}&select=source,mode,cap`);
  if (existing?.source === "manual") return { day, skipped: "checked by hand" };
  const msgs = await db(`contest_messages?round_id=eq.${roundId}&day=eq.${day}&status=eq.ok&select=mode,cap,rows,posted_at&order=posted_at`);
  const withMode = msgs.filter((m: any) => m.mode || m.cap);
  // an editor who set the day's rule on the website wins over the Discord text
  const last = existing?.source === "editor" ? existing : withMode[withMode.length - 1];
  const merged = mergeRows(msgs.map((m: any) => m.rows || []));
  const [round] = await db(`contest_rounds?id=eq.${roundId}&select=min_points,eco_cap`);
  const nPlayers = (await db(`contest_players?round_id=eq.${roundId}&select=id`)).length;
  const mode = last?.mode || null;
  const cap = mode === "eco" ? (last?.cap || round.eco_cap) : (last?.cap || null);
  const cover = coverage(merged, round.min_points, cap, nPlayers);
  await db("contest_days", {
    method: "POST", prefer: "resolution=merge-duplicates",
    body: { round_id: roundId, day, mode: last?.mode || null, cap: last?.cap || null, source: existing?.source === "editor" ? "editor" : "discord",
      rows_read: merged.length, ranks_seen: merged.reduce((m: number, r: any) => Math.max(m, r.rank), 0),
      complete: cover.complete, gaps: cover.gaps.join(", ") || null, updated_at: new Date().toISOString() },
  });
  if (!merged.length) return { day, rows: 0 };

  let players = await db(`contest_players?round_id=eq.${roundId}&select=id,name`);
  if (!players.length) { // first screenshots of a new round: everyone on them takes part
    const names = [...new Set(merged.map((r: any) => r.name).filter(Boolean))];
    players = await db("contest_players?select=id,name", { method: "POST", prefer: "return=representation", body: names.map(name => ({ round_id: roundId, name })) });
  }
  const aliases = await db(`contest_aliases?round_id=eq.${roundId}&select=alias_norm,player_id`);
  const edited = new Set((await db(`contest_scores?round_id=eq.${roundId}&day=eq.${day}&edited=eq.true&select=player_id`)).map((s: any) => s.player_id));
  const scores: any[] = [], unmatched: any[] = [], used = new Set<number>();
  for (const r of merged) {
    const pid = matchPlayer(r.name, players, aliases);
    if (pid && !used.has(pid)) {
      used.add(pid);
      if (!edited.has(pid)) scores.push({ round_id: roundId, day, player_id: pid, rank: r.rank, points: r.points, raw_name: r.name, suspect: !!r.suspect });
    } else unmatched.push({ round_id: roundId, day, rank: r.rank, raw_name: r.name, points: r.points });
  }
  await db(`contest_scores?round_id=eq.${roundId}&day=eq.${day}&edited=eq.false`, { method: "DELETE" });
  await db(`contest_unmatched?round_id=eq.${roundId}&day=eq.${day}`, { method: "DELETE" });
  if (scores.length) await db("contest_scores", { method: "POST", body: scores });
  if (unmatched.length) await db("contest_unmatched", { method: "POST", body: unmatched });
  return { day, rows: merged.length, matched: scores.length + edited.size, unmatched: unmatched.length };
}

async function sync() {
  const msgs = await discordMessages();
  const ids = msgs.map((m: any) => m.id);
  const known = new Map<string, any>();
  for (let i = 0; i < ids.length; i += 50) {
    for (const k of await db(`contest_messages?id=in.(${ids.slice(i, i + 50).join(",")})&select=id,edited_at,status,day,round_id,processed_at`)) known.set(k.id, k);
  }
  const rounds = await db("contest_rounds?select=id,start_date,end_date&order=start_date");
  const affected = new Map<string, { roundId: number; day: string }>();
  const done: any[] = [];
  let imageMsgs = 0;
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i], k = known.get(m.id);
    const edited = m.edited_timestamp ? new Date(m.edited_timestamp).toISOString() : null;
    const retry = k?.status === "error" && Date.now() - Date.parse(k.processed_at) > 3600e3;
    if (k && (k.edited_at ? new Date(k.edited_at).toISOString() : null) === edited && !retry) continue;
    const images = (m.attachments || []).filter(isImage);
    if (images.length && imageMsgs >= MAX_IMAGE_MESSAGES) break; // rest next run, in order
    let info = parseDayMessage(m.content, m.timestamp);
    if (!info && images.length) { // pictures posted just after a text-only day line
      for (let j = i - 1; j >= 0; j--) {
        const p = msgs[j];
        if (Date.parse(m.timestamp) - Date.parse(p.timestamp) > 15 * 60e3) break;
        if (p.author?.id === m.author?.id && !(p.attachments || []).some(isImage)) { info = parseDayMessage(p.content, p.timestamp); if (info) break; }
      }
    }
    const round = info && rounds.find((r: any) => info!.day >= r.start_date && info!.day <= r.end_date);
    const row: any = { id: m.id, posted_at: m.timestamp, edited_at: edited, content: (m.content || "").slice(0, 500),
      day: info?.day || null, mode: info?.mode || null, cap: info?.cap || null, round_id: round?.id || null,
      images: images.length, rows: [], error: null, processed_at: new Date().toISOString() };
    if (!info) row.status = images.length ? "no_day" : "ignored";
    else if (!round) row.status = "no_round";
    else {
      row.status = "ok";
      if (images.length) {
        imageMsgs++;
        try { row.rows = mergeRows(await mapLimit(images, 4, vision)).map(({ rank, name, points, suspect, guessed }: any) => ({ rank, name, points, suspect, guessed })); }
        catch (e) { row.status = "error"; row.error = String((e as Error).message || e).slice(0, 500); }
      }
      affected.set(`${round.id}|${info.day}`, { roundId: round.id, day: info.day });
    }
    if (k?.round_id && k?.day) affected.set(`${k.round_id}|${k.day}`, { roundId: k.round_id, day: k.day });
    await db("contest_messages", { method: "POST", prefer: "resolution=merge-duplicates", body: row });
    done.push({ id: m.id, day: row.day, status: row.status, images: images.length, rows: row.rows.length, error: row.error || undefined });
  }
  const days = [];
  for (const a of affected.values()) days.push(await recomputeDay(a.roundId, a.day));
  return { messages: done, days };
}

Deno.serve(async () => {
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b, null, 1), { status, headers: { "Content-Type": "application/json" } });
  try {
    if (!SK) throw new Error("no service key in the function environment");
    const [st] = await db("contest_sync?id=eq.1&select=last_run");
    if (st?.last_run && Date.now() - Date.parse(st.last_run) < 55e3) return json({ skipped: "ran less than a minute ago" });
    await db("contest_sync?id=eq.1", { method: "PATCH", body: { last_run: new Date().toISOString() } });
    const result = await sync();
    await db("contest_sync?id=eq.1", { method: "PATCH", body: { last_ok: new Date().toISOString(), last_error: null } });
    return json(result);
  } catch (e) {
    const msg = String((e as Error).message || e).slice(0, 1000);
    try { await db("contest_sync?id=eq.1", { method: "PATCH", body: { last_error: msg } }); } catch { /* ignore */ }
    return json({ error: msg }, 500);
  }
});
