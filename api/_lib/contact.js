// Contact a client by WhatsApp when a phone number exists, otherwise by email.
// Every outbound message is stored on the shared communication timeline.
import { sendEmail, emailConfigured } from "./email.js";
import {
  persistWhatsAppMessage,
  sendWhatsAppText,
  sendWhatsAppTemplate,
  lastInboundAt,
  toE164,
  whatsappConfigured,
  whatsappFromNumber,
  orderUpdateCopy,
  SESSION_WINDOW_MS,
} from "./telnyx.js";
import { loadThread, pauseThread, upsertThread } from "./whatsapp-enquiry.js";

const firstName = (name) => (String(name || "").trim().split(/\s+/)[0] || "there");
const money = (n) => "£" + Number(n || 0).toFixed(2);

export function followupsEnvEnabled() {
  return process.env.TELNYX_WHATSAPP_FOLLOWUPS_ENABLED === "true";
}

export function preferredChannel(client, requested) {
  const phone = toE164(client?.phone || "");
  const email = String(client?.email || "").trim();
  if (requested === "email") return email ? "email" : "";
  if (requested === "whatsapp") return phone ? "whatsapp" : (email ? "email" : "");
  if (phone && whatsappConfigured()) return "whatsapp";
  if (email) return "email";
  return "";
}

export function followupCopy(kind, { clientName, request } = {}) {
  const hi = `Hi ${firstName(clientName)}`;
  const title = request?.title || "your request";
  const ref = request?.payment_ref || "your booking";
  const fee = money(request?.fee);
  switch (kind) {
    case "unanswered_enquiry":
      return `${hi}, just checking in. We saw your message and wanted to make sure you have everything you need. Reply whenever you are ready and we will help.`;
    case "unpaid_request":
      return `${hi}, a gentle reminder that "${title}" (${ref}) is still waiting for payment of ${fee}. You can pay in the Diaspora Direct app whenever you are ready.`;
    case "completed_checkin":
      return `${hi}, we hope everything went well with "${title}" (${ref}). If you need anything else in Zimbabwe, we are here to help.`;
    case "manual":
      return `${hi}, just checking in from Diaspora Direct. Is there anything we can help with for your family or home in Zimbabwe?`;
    default:
      return "";
  }
}

export function followupSubject(kind, request) {
  const ref = request?.payment_ref || "your booking";
  switch (kind) {
    case "unanswered_enquiry":
      return "Checking in from Diaspora Direct";
    case "unpaid_request":
      return `Payment reminder: ${ref}`;
    case "completed_checkin":
      return `How did we do: ${ref}`;
    default:
      return "A note from Diaspora Direct";
  }
}

async function logOutbound(admin, row) {
  try {
    await persistWhatsAppMessage(admin, row);
  } catch (e) {
    console.error("Could not log outbound communication", e);
  }
}

export async function sendClientEmail(admin, { to, subject, text, clientId, requestId, origin = "admin" }) {
  const result = await sendEmail({ to, subject, text });
  if (result.sent || result.skipped) {
    await logOutbound(admin, {
      direction: "outbound",
      origin,
      channel: "email",
      email_to: to,
      email_subject: subject,
      from_number: process.env.EMAIL_FROM || "hello@diaspora-direct.com",
      to_number: to,
      body: text,
      message_type: "email",
      status: result.sent ? "sent" : "skipped",
      error: result.skipped || result.error || null,
      client_id: clientId || null,
      request_id: requestId || null,
    });
  }
  return result;
}

export async function contactClient(admin, {
  client,
  request,
  text,
  subject,
  channel,
  origin = "admin",
  pauseOnSend = false,
}) {
  const chosen = preferredChannel(client, channel);
  if (!chosen) return { skipped: "no contact method" };
  const body = String(text || "").trim();
  if (!body) return { skipped: "empty message" };

  if (chosen === "whatsapp") {
    if (!whatsappConfigured()) {
      if (client?.email) {
        return contactClient(admin, { client, request, text: body, subject, channel: "email", origin, pauseOnSend });
      }
      return { skipped: "whatsapp not configured" };
    }
    const inboundAt = await lastInboundAt(admin, client.phone);
    const inSession = inboundAt && Date.now() - new Date(inboundAt).getTime() < SESSION_WINDOW_MS;
    let sent;
    if (inSession || origin === "admin" || origin === "followup") {
      sent = await sendWhatsAppText({ to: client.phone, text: body });
    } else if (process.env.TELNYX_WHATSAPP_TEMPLATE_NAME || process.env.TELNYX_WHATSAPP_TEMPLATE_ID) {
      sent = await sendWhatsAppTemplate({
        to: client.phone,
        name: process.env.TELNYX_WHATSAPP_TEMPLATE_NAME,
        templateId: process.env.TELNYX_WHATSAPP_TEMPLATE_ID,
        components: [{
          type: "body",
          parameters: [
            { type: "text", text: firstName(client.full_name) },
            { type: "text", text: String(request?.title || "your request").slice(0, 60) },
            { type: "text", text: String(request?.payment_ref || "your booking") },
          ],
        }],
      });
    } else if (client?.email) {
      return contactClient(admin, { client, request, text: body, subject, channel: "email", origin, pauseOnSend });
    } else {
      return { skipped: "needs template" };
    }
    if (sent.skipped) return sent;
    await logOutbound(admin, {
      telnyx_message_id: sent.id,
      direction: "outbound",
      origin,
      channel: "whatsapp",
      from_number: whatsappFromNumber(),
      to_number: toE164(client.phone),
      body,
      message_type: "text",
      status: "queued",
      client_id: client.id || null,
      request_id: request?.id || null,
    });
    if (pauseOnSend) await pauseThread(admin, client.phone, origin === "admin" ? "admin" : "followup");
    else await upsertThread(admin, client.phone, { last_outbound_at: new Date().toISOString(), client_id: client.id || null, request_id: request?.id || null });
    return { sent: true, channel: "whatsapp", id: sent.id };
  }

  const emailResult = await sendClientEmail(admin, {
    to: client.email,
    subject: subject || "A note from Diaspora Direct",
    text: body,
    clientId: client.id,
    requestId: request?.id,
    origin,
  });
  if (emailResult.sent) return { sent: true, channel: "email" };
  return emailResult;
}

export async function sendOrderUpdate(admin, request, kind) {
  try {
    if (!request?.client_id) return { skipped: "no client" };
    const { data: client } = await admin.from("profiles").select("id, full_name, email, phone").eq("id", request.client_id).maybeSingle();
    const copy = orderUpdateCopy(kind, request, client?.full_name);
    if (!copy) return { skipped: "no copy" };
    const alreadyEmailed = ["paid", "assigned", "in_progress", "completed", "quoted"].includes(kind);
    if (client?.phone && whatsappConfigured()) {
      return contactClient(admin, {
        client,
        request,
        text: copy,
        subject: followupSubject("manual", request),
        channel: "whatsapp",
        origin: "automated",
      });
    }
    if (!client?.phone && client?.email && !alreadyEmailed) {
      return contactClient(admin, {
        client,
        request,
        text: copy,
        subject: `Update on ${request.payment_ref || "your booking"}`,
        channel: "email",
        origin: "automated",
      });
    }
    if (!client?.phone && client?.email && alreadyEmailed) {
      await logOutbound(admin, {
        direction: "outbound",
        origin: "automated",
        channel: "email",
        email_to: client.email,
        email_subject: `Update on ${request.payment_ref || "your booking"}`,
        to_number: client.email,
        body: copy,
        message_type: "email",
        status: "sent",
        client_id: client.id,
        request_id: request.id,
      });
      return { skipped: "email already sent", channel: "email" };
    }
    return { skipped: "no contact method" };
  } catch (e) {
    console.error("Order update contact failed", kind, request?.id, e);
    return { error: e.message };
  }
}

export async function recordFollowup(admin, row) {
  const { error } = await admin.from("client_followups").insert(row);
  if (error) throw error;
}

export async function recentFollowup(admin, { clientId, requestId, phone, kind, withinMs }) {
  let query = admin.from("client_followups").select("id, created_at, kind").eq("kind", kind).order("created_at", { ascending: false }).limit(1);
  if (requestId) query = query.eq("request_id", requestId);
  else if (clientId) query = query.eq("client_id", clientId);
  else if (phone) query = query.eq("phone_e164", phone);
  const { data } = await query;
  const row = data && data[0];
  if (!row) return null;
  if (withinMs && Date.now() - new Date(row.created_at).getTime() > withinMs) return null;
  return row;
}

export async function followupsAllowed(admin) {
  if (!followupsEnvEnabled()) return false;
  const { data } = await admin.from("whatsapp_settings").select("followups_enabled").eq("id", 1).maybeSingle();
  return Boolean(data && data.followups_enabled);
}

export async function threadPaused(admin, phone) {
  if (!phone) return false;
  const thread = await loadThread(admin, phone);
  return Boolean(thread && thread.auto_reply_paused);
}

export { emailConfigured };
