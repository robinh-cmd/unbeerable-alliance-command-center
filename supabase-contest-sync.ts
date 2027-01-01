// @ts-nocheck  (plain JavaScript; Deno does not type-check this file)
// ---------------------------------------------------------------- contest-sync
// Supabase Edge Function. Reads only the TEXT in Discord #reezor-contest with the bot "8EER Contest":
// which day is push or eco, and the max. No pictures, no Google, nothing that costs money.
// The points come from the game (supabase-contest-game.sql), which also uses the rules stored here.
// Called every 5 minutes by pg_cron. Needs the secret DISCORD_BOT_TOKEN. Deploy with "Verify JWT" turned off:
// it only reads Discord and runs at most once a minute.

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

const CHANNEL = "1573803897313820856"; // #reezor-contest
const SB = Deno.env.get("SUPABASE_URL") || "https://dznwbouaslgmdzfjglcm.supabase.co";
// service key: the classic one, or the first of the new secret keys
const SK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  (() => { try { return Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"))[0]; } catch { return ""; } })();

async function db(path, opts = {}) {
  const r = await fetch(`${SB}/rest/v1/${path}`, {
    method: opts.method || "GET",
    headers: { apikey: SK, ...(SK.startsWith("eyJ") ? { Authorization: `Bearer ${SK}` } : {}), "Content-Type": "application/json", ...(opts.prefer ? { Prefer: opts.prefer } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  if (!r.ok) throw new Error(`database ${opts.method || "GET"} ${path.split("?")[0]}: ${r.status} ${await r.text()}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

async function sync() {
  const r = await fetch(`https://discord.com/api/v10/channels/${CHANNEL}/messages?limit=50`, {
    headers: { Authorization: `Bot ${Deno.env.get("DISCORD_BOT_TOKEN")}` },
  });
  if (!r.ok) throw new Error(`Discord ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const msgs = await r.json();
  if (!msgs.length) return { read: 0 };
  const known = new Map((await db(`contest_messages?id=in.(${msgs.map(m => m.id).join(",")})&select=id,edited_at`)).map(k => [k.id, k]));
  const rounds = await db("contest_rounds?select=id,start_date,end_date&order=start_date.desc");
  const iso = t => t ? new Date(t).toISOString() : null;
  const rows = [];
  for (const m of msgs) {
    const k = known.get(m.id), edited = iso(m.edited_timestamp);
    if (k && iso(k.edited_at) === edited) continue;
    const info = parseDayMessage(m.content, m.timestamp), rule = info && (info.mode || info.cap);
    const round = info && rounds.find(x => info.day >= x.start_date && info.day <= x.end_date);
    rows.push({ id: m.id, posted_at: m.timestamp, edited_at: edited, content: (m.content || "").slice(0, 500), day: info?.day || null,
      mode: info?.mode || null, cap: info?.cap || null, round_id: round?.id || null,
      status: !rule ? "ignored" : round ? "ok" : "no_round", error: null, processed_at: new Date().toISOString() });
  }
  if (rows.length) await db("contest_messages", { method: "POST", prefer: "resolution=merge-duplicates", body: rows });
  return { read: msgs.length, rules: rows.filter(x => x.status === "ok").map(x => [x.day, x.mode, x.cap]), ignored: rows.filter(x => x.status !== "ok").length };
}

Deno.serve(async () => {
  const json = (b, status = 200) => new Response(JSON.stringify(b, null, 1), { status, headers: { "Content-Type": "application/json" } });
  try {
    if (!SK) throw new Error("no service key in the function environment");
    const [st] = await db("contest_sync?id=eq.1&select=last_run");
    if (st?.last_run && Date.now() - Date.parse(st.last_run) < 55e3) return json({ skipped: "ran less than a minute ago" });
    await db("contest_sync?id=eq.1", { method: "PATCH", body: { last_run: new Date().toISOString() } });
    const result = await sync();
    await db("contest_sync?id=eq.1", { method: "PATCH", body: { last_error: null } });
    return json(result);
  } catch (e) {
    const msg = String(e.message || e).slice(0, 1000);
    try { await db("contest_sync?id=eq.1", { method: "PATCH", body: { last_error: msg } }); } catch { /* ignore */ }
    return json({ error: msg }, 500);
  }
});
