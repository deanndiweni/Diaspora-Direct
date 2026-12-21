import { cors, requireAdmin } from "./_lib/server.js";
import { autoReplyEnvEnabled, pauseThread, resumeThread } from "./_lib/whatsapp-enquiry.js";
import { contactClient, followupCopy, followupSubject, recordFollowup } from "./_lib/contact.js";
import {
  persistWhatsAppMessage,
  sendWhatsAppText,
  toE164,
  whatsappConfigured,
  whatsappFromNumber,
} from "./_lib/telnyx.js";

async function readSettings(admin) {
  const { data } = await admin.from("whatsapp_settings").select("auto_reply_enabled, followups_enabled, updated_at").eq("id", 1).maybeSingle();
  return {
    autoReplyEnabled: Boolean(data && data.auto_reply_enabled),
    followupsEnabled: Boolean(data && data.followups_enabled),
    envEnabled: autoReplyEnvEnabled(),
    followupsEnvEnabled: process.env.TELNYX_WHATSAPP_FOLLOWUPS_ENABLED === "true",
  };
}

async function handleSettings(req, res, admin) {
  if (req.method === "GET") {
    res.status(200).json(await readSettings(admin));
    return;
  }
  if (typeof req.body?.autoReplyEnabled === "boolean" || typeof req.body?.followupsEnabled === "boolean") {
    const { data: current } = await admin.from("whatsapp_settings").select("auto_reply_enabled, followups_enabled").eq("id", 1).maybeSingle();
    const { error } = await admin.from("whatsapp_settings").upsert({
      id: 1,
      auto_reply_enabled: typeof req.body?.autoReplyEnabled === "boolean" ? req.body.autoReplyEnabled : Boolean(current && current.auto_reply_enabled),
      followups_enabled: typeof req.body?.followupsEnabled === "boolean" ? req.body.followupsEnabled : Boolean(current && current.followups_enabled),
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  }
  if (req.body?.phone && typeof req.body?.paused === "boolean") {
    const phone = toE164(req.body.phone);
    if (!phone) {
      res.status(400).json({ error: "Add a valid phone number." });
      return;
    }
    if (req.body.paused) await pauseThread(admin, phone, "admin");
    else await resumeThread(admin, phone);
  }
  res.status(200).json({ ok: true, ...(await readSettings(admin)) });
}

async function handleSend(req, res, admin) {
  const to = toE164(req.body?.to || "");
  const text = String(req.body?.text || "").trim();
  if (!to || !text) {
    res.status(400).json({ error: "Add a phone number and a message." });
    return;
  }
  if (!whatsappConfigured()) {
    res.status(503).json({ error: "WhatsApp sending is not configured." });
    return;
  }
  const sent = await sendWhatsAppText({ to, text });
  if (sent.skipped) {
    res.status(503).json({ error: "WhatsApp sending is not configured." });
    return;
  }
  await persistWhatsAppMessage(admin, {
    telnyx_message_id: sent.id,
    direction: "outbound",
    origin: "admin",
    channel: "whatsapp",
    from_number: whatsappFromNumber(),
    to_number: to,
    body: text,
    message_type: "text",
    status: "queued",
    client_id: req.body?.clientId || null,
    request_id: req.body?.requestId || null,
  });
  await pauseThread(admin, to, "admin");
  res.status(200).json({ ok: true, id: sent.id });
}

async function handleContact(req, res, admin) {
  const clientId = req.body?.clientId;
  if (!clientId) {
    res.status(400).json({ error: "Missing client." });
    return;
  }
  const { data: client } = await admin.from("profiles").select("id, full_name, email, phone").eq("id", clientId).maybeSingle();
  if (!client) {
    res.status(404).json({ error: "Client not found." });
    return;
  }
  let request = null;
  if (req.body?.requestId) {
    const { data } = await admin.from("requests").select("*").eq("id", req.body.requestId).maybeSingle();
    request = data || null;
  }
  const kind = req.body?.followup ? (req.body.kind || "manual") : "";
  const text = String(req.body?.text || (kind ? followupCopy(kind, { clientName: client.full_name, request }) : "")).trim();
  if (!text) {
    res.status(400).json({ error: "Write a message first." });
    return;
  }
  const result = await contactClient(admin, {
    client,
    request,
    text,
    subject: req.body?.subject || followupSubject(kind || "manual", request),
    channel: req.body?.channel,
    origin: kind ? "followup" : "admin",
    pauseOnSend: true,
  });
  if (result.skipped) {
    res.status(503).json({ error: result.skipped === "no contact method" ? "This client has no phone number or email address." : "That contact method is not available right now." });
    return;
  }
  if (result.error) {
    res.status(500).json({ error: "We could not send that message. Please try again." });
    return;
  }
  if (kind) {
    await recordFollowup(admin, {
      client_id: client.id,
      request_id: request?.id || null,
      phone_e164: toE164(client.phone) || null,
      email: client.email || null,
      kind,
      channel: result.channel,
      body: text,
    });
  }
  res.status(200).json({ ok: true, channel: result.channel });
}

export default async function handler(req, res) {
  if (cors(req, res, "GET, POST, OPTIONS")) return;
  try {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
    const action = req.body?.action || (req.method === "GET" ? "settings" : "");
    if (req.method === "GET" || action === "settings" || typeof req.body?.autoReplyEnabled === "boolean" || typeof req.body?.followupsEnabled === "boolean" || typeof req.body?.paused === "boolean") {
      if (req.method !== "GET" && req.method !== "POST") {
        res.status(405).json({ error: "Method not allowed" });
        return;
      }
      await handleSettings(req, res, ctx.admin);
      return;
    }
    if (req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }
    if (action === "send" || req.body?.to) {
      await handleSend(req, res, ctx.admin);
      return;
    }
    await handleContact(req, res, ctx.admin);
  } catch (e) {
    console.error("Admin WhatsApp action failed", e);
    res.status(500).json({ error: "We could not complete that WhatsApp action. Please try again." });
  }
}
