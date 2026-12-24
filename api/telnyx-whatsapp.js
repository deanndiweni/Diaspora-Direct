import { serviceClient, emailAdmin, pushToAdmins } from "./_lib/server.js";
import {
  inboundText,
  insertInboundWhatsAppMessage,
  matchParty,
  matchRequest,
  outboundStatus,
  payloadPhone,
  persistWhatsAppMessage,
  toE164,
  verifyTelnyxSignature,
  webhookConfigured,
} from "./_lib/telnyx.js";
import {
  conversationHistory,
  conversationNeedsHandoff,
  loadThread,
  maybeAutoReply,
  pauseThread,
  shouldSendWhatsAppAdminEmail,
  upsertThread,
  whatsappEmailAllMessagesEnabled,
} from "./_lib/whatsapp-enquiry.js";

export const config = {
  api: { bodyParser: false },
};

async function readRawBody(req) {
  if (typeof req.body === "string") return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
  if (req.body && typeof req.body === "object" && !req.readable) {
    return JSON.stringify(req.body);
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function eventPayload(event) {
  return event?.data?.payload || event?.payload || {};
}

export async function handleInbound(admin, event) {
  const payload = eventPayload(event);
  const body = payload.body || {};
  const from = toE164(payloadPhone(payload.from) || body.from);
  const to = toE164(payloadPhone(payload.to));
  const text = inboundText(payload);
  const party = await matchParty(admin, from);
  const request = await matchRequest(admin, { clientId: party.client && party.client.id, text });

  if (body.type === "revoke" && body.revoke?.original_message_id) {
    await admin.from("whatsapp_messages")
      .update({ body: "[Message deleted]", status: "revoked", updated_at: new Date().toISOString() })
      .or(`telnyx_message_id.eq.${body.revoke.original_message_id},wamid.eq.${body.revoke.original_message_id}`);
    return { revoked: true };
  }

  const saved = await insertInboundWhatsAppMessage(admin, {
    telnyx_event_id: event.data?.id || event.id || null,
    telnyx_message_id: payload.id || body.id || null,
    wamid: body.foreign_id || null,
    direction: "inbound",
    origin: "api",
    from_number: from,
    to_number: to,
    body: text || (body.type === "edit" ? "[Edited message]" : "[WhatsApp message]"),
    message_type: body.type || payload.type || "text",
    status: "received",
    client_id: party.client ? party.client.id : null,
    agent_id: party.agent ? party.agent.id : null,
    request_id: request ? request.id : null,
    payload,
  });
  if (saved.duplicate) return saved;

  await upsertThread(admin, from, {
    client_id: party.client ? party.client.id : null,
    agent_id: party.agent ? party.agent.id : null,
    request_id: request ? request.id : null,
    last_inbound_at: new Date().toISOString(),
  });

  const who = party.profile?.full_name || from || "WhatsApp";
  await pushToAdmins(admin, {
    title: `WhatsApp from ${who}`,
    body: String(text || "New WhatsApp message").slice(0, 140),
    data: request ? { requestId: request.id } : {},
  });

  let autoReply = null;
  if (!party.agent || party.client) {
    autoReply = await maybeAutoReply(admin, {
      direction: "inbound",
      from_number: from,
      body: text,
      created_at: saved.created_at || new Date().toISOString(),
      client_id: party.client ? party.client.id : null,
      agent_id: party.agent ? party.agent.id : null,
      request_id: request ? request.id : null,
      client_name: party.client?.full_name || "",
    });
  }

  try {
    await notifyWhatsAppAdminByEmail(admin, {
      phone: from,
      who,
      text,
      handoff: Boolean(autoReply && autoReply.handoff),
    });
  } catch (e) {
    console.error("WhatsApp admin email failed", e);
  }
  return saved;
}

export async function notifyWhatsAppAdminByEmail(admin, { phone, who, text, handoff = false } = {}) {
  const history = await conversationHistory(admin, phone);
  const escalation = Boolean(handoff) || conversationNeedsHandoff({ text, history });
  const allMessages = whatsappEmailAllMessagesEnabled();
  const thread = await loadThread(admin, phone);
  if (!shouldSendWhatsAppAdminEmail({
    allMessages,
    escalation,
    lastEmailAt: thread?.last_admin_email_at || null,
    lastEscalationEmailAt: thread?.last_escalation_email_at || null,
  })) {
    return { skipped: escalation || allMessages ? "cooldown" : "not needed" };
  }

  const subject = escalation ? `WhatsApp handover: ${who}` : `WhatsApp from ${who}`;
  const body = escalation
    ? `${who} asked for a manager or needs a handover on WhatsApp.\n\n${text || "[no text]"}\n\nReply from WhatsApp or the admin screen in the app.`
    : `${who} wrote on WhatsApp:\n\n${text || "[no text]"}\n\nReply from WhatsApp or the admin screen in the app.`;
  const result = await emailAdmin(subject, body);
  if (result?.sent) {
    const now = new Date().toISOString();
    await upsertThread(admin, phone, {
      last_admin_email_at: now,
      ...(escalation ? { last_escalation_email_at: now } : {}),
    });
  }
  return { ...result, escalation };
}

async function handleEcho(admin, event) {
  const payload = eventPayload(event);
  const body = payload.body || {};
  const to = toE164(payloadPhone(payload.to) || body.from);
  const from = toE164(payloadPhone(payload.from));
  const text = inboundText(payload);
  const party = await matchParty(admin, to);
  const request = await matchRequest(admin, { clientId: party.client && party.client.id, text });
  const saved = await persistWhatsAppMessage(admin, {
    telnyx_event_id: event.data?.id || event.id || null,
    telnyx_message_id: payload.id || body.id || null,
    wamid: body.foreign_id || null,
    direction: "outbound",
    origin: "whatsapp_business_app",
    from_number: from,
    to_number: to,
    body: text || "[WhatsApp Business app message]",
    message_type: body.type || "text",
    status: "sent",
    client_id: party.client ? party.client.id : null,
    agent_id: party.agent ? party.agent.id : null,
    request_id: request ? request.id : null,
    payload,
  });
  if (to) await pauseThread(admin, to, "whatsapp_business_app");
  return saved;
}

async function handleStatus(admin, event, statusFallback) {
  const payload = eventPayload(event);
  const status = outboundStatus(payload) || statusFallback;
  const error = Array.isArray(payload.errors) && payload.errors[0]
    ? (payload.errors[0].detail || payload.errors[0].title || payload.errors[0].code)
    : null;
  if (!payload.id) return { ignored: true };
  return persistWhatsAppMessage(admin, {
    telnyx_event_id: event.data?.id || event.id || null,
    telnyx_message_id: payload.id,
    direction: "outbound",
    origin: "api",
    from_number: toE164(payloadPhone(payload.from)),
    to_number: toE164(payloadPhone(payload.to)),
    body: inboundText(payload) || payload.text || null,
    message_type: payload.body?.type || payload.type || "text",
    status,
    error,
    payload,
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  if (!webhookConfigured()) {
    res.status(503).json({ error: "WhatsApp webhook verification is not configured." });
    return;
  }

  let rawBody = "";
  try {
    rawBody = await readRawBody(req);
  } catch (e) {
    console.error("Telnyx webhook body read failed", e);
    res.status(400).json({ error: "Could not read webhook body." });
    return;
  }

  const verified = verifyTelnyxSignature({ rawBody, headers: req.headers });
  if (!verified.ok) {
    res.status(verified.status).json({ error: verified.error });
    return;
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    res.status(400).json({ error: "Webhook body must be JSON." });
    return;
  }

  const admin = serviceClient();
  if (!admin) {
    res.status(503).json({ error: "WhatsApp storage is temporarily unavailable." });
    return;
  }

  try {
    const type = event?.data?.event_type || event?.event_type || "";
    let result = null;
    if (type === "message.received") result = await handleInbound(admin, event);
    else if (type === "message.echo") await handleEcho(admin, event);
    else if (type === "message.sent") await handleStatus(admin, event, "sent");
    else if (type === "message.finalized") await handleStatus(admin, event, "delivered");
    else if (type === "message.read") await handleStatus(admin, event, "read");
    else if (type === "whatsapp.account.update") {
      console.log("WhatsApp account update", event?.data?.payload?.event || event?.data?.payload);
    }
    if (result && result.duplicate) {
      res.status(200).json({ ok: true, duplicate: true });
      return;
    }
    res.status(200).json({ received: true });
  } catch (e) {
    console.error("Telnyx WhatsApp webhook failed", e);
    res.status(500).json({ error: "Webhook handling failed." });
  }
}
