import { cors, requireAdmin } from "./_lib/server.js";
import { contactClient, followupCopy, followupSubject, recordFollowup } from "./_lib/contact.js";
import { toE164 } from "./_lib/telnyx.js";

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  try {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;

    const clientId = req.body?.clientId;
    if (!clientId) {
      res.status(400).json({ error: "Missing client." });
      return;
    }
    const { data: client } = await ctx.admin.from("profiles").select("id, full_name, email, phone").eq("id", clientId).maybeSingle();
    if (!client) {
      res.status(404).json({ error: "Client not found." });
      return;
    }

    let request = null;
    if (req.body?.requestId) {
      const { data } = await ctx.admin.from("requests").select("*").eq("id", req.body.requestId).maybeSingle();
      request = data || null;
    }

    const kind = req.body?.followup ? (req.body.kind || "manual") : "";
    const text = String(req.body?.text || (kind ? followupCopy(kind, { clientName: client.full_name, request }) : "")).trim();
    if (!text) {
      res.status(400).json({ error: "Write a message first." });
      return;
    }

    const result = await contactClient(ctx.admin, {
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
      await recordFollowup(ctx.admin, {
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
  } catch (e) {
    console.error("Admin contact client failed", e);
    res.status(500).json({ error: "We could not contact this client. Please try again." });
  }
}
