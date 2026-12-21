import { cors, requireAdmin } from "./_lib/server.js";
import { autoReplyEnvEnabled } from "./_lib/whatsapp-enquiry.js";
import { pauseThread, resumeThread } from "./_lib/whatsapp-enquiry.js";
import { toE164 } from "./_lib/telnyx.js";

export default async function handler(req, res) {
  if (cors(req, res, "GET, POST, OPTIONS")) return;
  try {
    const ctx = await requireAdmin(req, res);
    if (!ctx) return;

    if (req.method === "GET") {
      const { data } = await ctx.admin.from("whatsapp_settings").select("auto_reply_enabled, followups_enabled, updated_at").eq("id", 1).maybeSingle();
      res.status(200).json({
        autoReplyEnabled: Boolean(data && data.auto_reply_enabled),
        followupsEnabled: Boolean(data && data.followups_enabled),
        envEnabled: autoReplyEnvEnabled(),
        followupsEnvEnabled: process.env.TELNYX_WHATSAPP_FOLLOWUPS_ENABLED === "true",
      });
      return;
    }

    if (req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    if (typeof req.body?.autoReplyEnabled === "boolean" || typeof req.body?.followupsEnabled === "boolean") {
      const { data: current } = await ctx.admin.from("whatsapp_settings").select("auto_reply_enabled, followups_enabled").eq("id", 1).maybeSingle();
      const { error } = await ctx.admin.from("whatsapp_settings").upsert({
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
      if (req.body.paused) await pauseThread(ctx.admin, phone, "admin");
      else await resumeThread(ctx.admin, phone);
    }

    const { data } = await ctx.admin.from("whatsapp_settings").select("auto_reply_enabled, followups_enabled").eq("id", 1).maybeSingle();
    res.status(200).json({
      ok: true,
      autoReplyEnabled: Boolean(data && data.auto_reply_enabled),
      followupsEnabled: Boolean(data && data.followups_enabled),
      envEnabled: autoReplyEnvEnabled(),
      followupsEnvEnabled: process.env.TELNYX_WHATSAPP_FOLLOWUPS_ENABLED === "true",
    });
  } catch (e) {
    console.error("WhatsApp settings failed", e);
    res.status(500).json({ error: "We could not update WhatsApp settings. Please try again." });
  }
}
