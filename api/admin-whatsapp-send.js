import { cors, requireAdmin } from "./_lib/server.js";
import {
  persistWhatsAppMessage,
  sendWhatsAppText,
  toE164,
  whatsappConfigured,
  whatsappFromNumber,
} from "./_lib/telnyx.js";
import { pauseThread } from "./_lib/whatsapp-enquiry.js";

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  try {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;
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
    await persistWhatsAppMessage(ctx.admin, {
      telnyx_message_id: sent.id,
      direction: "outbound",
      origin: "admin",
      from_number: whatsappFromNumber(),
      to_number: to,
      body: text,
      message_type: "text",
      status: "queued",
      client_id: req.body?.clientId || null,
      request_id: req.body?.requestId || null,
    });
    await pauseThread(ctx.admin, to, "admin");
    res.status(200).json({ ok: true, id: sent.id });
  } catch (e) {
    console.error("Admin WhatsApp send failed", e);
    res.status(500).json({ error: "We could not send that WhatsApp message. Please try again." });
  }
}
