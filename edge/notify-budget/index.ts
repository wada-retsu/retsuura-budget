// notify-budget: budget transaction push, invoked by a Postgres trigger
// (pg_net) on every INSERT into public.transactions.
// Sends a Web Push describing the new record to every row in
// budget_push_subscriptions (both partners, including the person who
// entered the record).
// Auth: header x-cron-token must equal the CRON_TOKEN secret
// (same project-level secrets as notify-push: VAPID_PUBLIC_KEY /
// VAPID_PRIVATE_KEY / CRON_TOKEN are shared across functions).
// Expected body (Supabase webhook / trigger style):
//   { "type": "INSERT", "record": { ...transactions row... } }
// A bare transactions row as the body is also accepted.
// Body {"test": true, "record": {...}} runs the same path for test sends.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "https://esm.sh/web-push@3.6.7";

const PERSON_LABEL: Record<string, string> = {
  retsu: "れつ🐸",
  urara: "うらら🥟",
  muse: "Muse",
};
const APP_URL = "https://wada-retsu.github.io/retsuura-budget/";

function formatBody(rec: any): string {
  const who = PERSON_LABEL[String(rec?.entered_by ?? "")] ?? String(rec?.entered_by ?? "");
  let md = "";
  const d = String(rec?.date ?? "");
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) md = `${Number(m[2])}/${Number(m[3])}`;
  const amount = Number(rec?.amount ?? 0).toLocaleString("ja-JP");
  let body = `${who} ${md} ${rec?.category ?? ""} ¥${amount}`;
  if (rec?.store) body += `（${rec.store}）`;
  if (rec?.type === "income") body += "（収入）";
  return body.trim();
}

Deno.serve(async (req) => {
  const token = req.headers.get("x-cron-token");
  if (!token || token !== Deno.env.get("CRON_TOKEN")) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }
  let payload: any = null;
  try { payload = await req.json(); } catch (_) {}
  const rec = payload?.record ?? payload;
  if (!rec || typeof rec !== "object" || !rec.category) {
    return new Response(JSON.stringify({ error: "no transaction record in body" }), { status: 400 });
  }

  const sb = createClient(Deno.env.get("SUPABASE_URL")!,
                          Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: subs } = await sb.from("budget_push_subscriptions")
    .select("id,endpoint,p256dh,auth");
  if (!subs || subs.length === 0) {
    return Response.json({ skipped: "no_subscriptions" });
  }

  webpush.setVapidDetails("mailto:sanjiguitar02@gmail.com",
    Deno.env.get("VAPID_PUBLIC_KEY")!, Deno.env.get("VAPID_PRIVATE_KEY")!);
  const body = formatBody(rec);
  const pushPayload = JSON.stringify({
    title: "家計簿に記録があったよ",
    body,
    url: APP_URL,
  });

  let sent = 0, pruned = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, pushPayload);
      sent++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        await sb.from("budget_push_subscriptions").delete().eq("id", s.id);
        pruned++;
      } else {
        console.error("push failed", e?.statusCode, e?.body ?? e?.message);
      }
    }
  }
  return Response.json({ ok: true, body, sent, pruned });
});
