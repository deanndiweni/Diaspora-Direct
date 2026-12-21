import { serviceClient } from "./_lib/server.js";
import {
  contactClient,
  followupCopy,
  followupSubject,
  followupsAllowed,
  recentFollowup,
  recordFollowup,
  threadPaused,
} from "./_lib/contact.js";
import { toE164 } from "./_lib/telnyx.js";

const DAY = 24 * 60 * 60 * 1000;

function authorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.authorization || "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  const alt = req.headers["x-cron-secret"] || "";
  return bearer === secret || alt === secret;
}

async function sendFollowup(admin, { client, request, phone, kind }) {
  if (phone && await threadPaused(admin, phone)) return { skipped: "paused" };
  const text = followupCopy(kind, { clientName: client?.full_name, request });
  const result = await contactClient(admin, {
    client: client || { phone, email: null, full_name: "" },
    request,
    text,
    subject: followupSubject(kind, request),
    origin: "followup",
  });
  if (!result.sent) return result;
  await recordFollowup(admin, {
    client_id: client?.id || null,
    request_id: request?.id || null,
    phone_e164: toE164(phone || client?.phone) || null,
    email: client?.email || null,
    kind,
    channel: result.channel,
    body: text,
  });
  if (phone) {
    await admin.from("whatsapp_threads").update({
      last_followup_at: new Date().toISOString(),
      last_followup_kind: kind,
      updated_at: new Date().toISOString(),
    }).eq("phone_e164", toE164(phone));
  }
  return result;
}

async function unansweredEnquiries(admin) {
  const cutoff = new Date(Date.now() - DAY).toISOString();
  const { data: threads } = await admin
    .from("whatsapp_threads")
    .select("*")
    .lt("last_inbound_at", cutoff)
    .order("last_inbound_at", { ascending: true })
    .limit(40);
  const sent = [];
  for (const thread of threads || []) {
    if (thread.auto_reply_paused) continue;
    if (thread.last_outbound_at && new Date(thread.last_outbound_at) > new Date(thread.last_inbound_at)) continue;
    if (await recentFollowup(admin, { phone: thread.phone_e164, kind: "unanswered_enquiry", withinMs: 3 * DAY })) continue;
    let client = null;
    if (thread.client_id) {
      const { data } = await admin.from("profiles").select("id, full_name, email, phone").eq("id", thread.client_id).maybeSingle();
      client = data;
    }
    const result = await sendFollowup(admin, {
      client: client || { phone: thread.phone_e164 },
      request: thread.request_id ? { id: thread.request_id } : null,
      phone: thread.phone_e164,
      kind: "unanswered_enquiry",
    });
    if (result.sent) sent.push(thread.phone_e164);
  }
  return sent;
}

async function unpaidRequests(admin) {
  const cutoff = new Date(Date.now() - DAY).toISOString();
  const { data: rows } = await admin
    .from("requests")
    .select("*")
    .in("status", ["pending_payment", "awaiting_transfer", "quoted", "payment_review"])
    .is("paid_at", null)
    .lt("created_at", cutoff)
    .order("created_at", { ascending: true })
    .limit(40);
  const sent = [];
  for (const request of rows || []) {
    if (await recentFollowup(admin, { requestId: request.id, kind: "unpaid_request", withinMs: 3 * DAY })) continue;
    const { data: client } = await admin.from("profiles").select("id, full_name, email, phone").eq("id", request.client_id).maybeSingle();
    if (!client) continue;
    const result = await sendFollowup(admin, { client, request, phone: client.phone, kind: "unpaid_request" });
    if (result.sent) sent.push(request.id);
  }
  return sent;
}

async function completedCheckins(admin) {
  const cutoff = new Date(Date.now() - 3 * DAY).toISOString();
  const { data: rows } = await admin
    .from("requests")
    .select("*")
    .eq("status", "completed")
    .lt("completed_at", cutoff)
    .order("completed_at", { ascending: true })
    .limit(40);
  const sent = [];
  for (const request of rows || []) {
    if (await recentFollowup(admin, { requestId: request.id, kind: "completed_checkin", withinMs: 30 * DAY })) continue;
    const { data: client } = await admin.from("profiles").select("id, full_name, email, phone").eq("id", request.client_id).maybeSingle();
    if (!client) continue;
    const result = await sendFollowup(admin, { client, request, phone: client.phone, kind: "completed_checkin" });
    if (result.sent) sent.push(request.id);
  }
  return sent;
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  if (!process.env.CRON_SECRET) {
    res.status(503).json({ error: "Follow up cron is not configured." });
    return;
  }
  if (!authorized(req)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const admin = serviceClient();
  if (!admin) {
    res.status(503).json({ error: "Follow ups are temporarily unavailable." });
    return;
  }

  try {
    if (!(await followupsAllowed(admin))) {
      res.status(200).json({ ok: true, skipped: "follow ups off" });
      return;
    }
    const unanswered = await unansweredEnquiries(admin);
    const unpaid = await unpaidRequests(admin);
    const completed = await completedCheckins(admin);
    res.status(200).json({ ok: true, unanswered, unpaid, completed });
  } catch (e) {
    console.error("Follow up cron failed", e);
    res.status(500).json({ error: "Follow up cron failed." });
  }
}
