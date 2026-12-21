// Telnyx WhatsApp Business helpers. Sending stays off unless
// TELNYX_WHATSAPP_ENABLED=true and the API key plus WhatsApp number are set,
// so local and unconfigured environments never send a message.
import crypto from "node:crypto";

export const TELNYX_WHATSAPP_URL = "https://api.telnyx.com/v2/messages/whatsapp";
export const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;
const TIMESTAMP_TOLERANCE_SEC = 5 * 60;
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export function whatsappConfigured() {
  return Boolean(
    process.env.TELNYX_WHATSAPP_ENABLED === "true" &&
    process.env.TELNYX_API_KEY &&
    process.env.TELNYX_WHATSAPP_NUMBER
  );
}

export function webhookConfigured() {
  return Boolean(process.env.TELNYX_PUBLIC_KEY);
}

export function whatsappFromNumber() {
  return toE164(process.env.TELNYX_WHATSAPP_NUMBER || "") || process.env.TELNYX_WHATSAPP_NUMBER || "";
}

// WhatsApp Business App coexistence numbers are not owned by Telnyx, so
// Telnyx cannot resolve the messaging profile from `from` alone. Without
// messaging_profile_id those sends fail with 400 / 10004 Invalid source number.
export function messagingProfileId() {
  return String(process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
}

function withMessagingProfile(body) {
  const profileId = messagingProfileId();
  if (profileId) body.messaging_profile_id = profileId;
  return body;
}

export function appPublicUrl() {
  return (process.env.APP_PUBLIC_URL || "https://app.diaspora-direct.com").replace(/\/$/, "");
}

export function webhookUrl() {
  return `${appPublicUrl()}/api/telnyx-whatsapp`;
}

function headerValue(headers, name) {
  if (!headers) return "";
  const want = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (String(key).toLowerCase() === want) {
      return Array.isArray(value) ? String(value[0] || "") : String(value || "");
    }
  }
  return "";
}

function publicKeyObject(raw) {
  const value = String(raw || "").trim();
  if (!value) return null;
  if (value.includes("BEGIN")) {
    return crypto.createPublicKey(value);
  }
  const decoded = Buffer.from(value, "base64");
  if (decoded.length === 32) {
    return crypto.createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, decoded]),
      format: "der",
      type: "spki",
    });
  }
  try {
    return crypto.createPublicKey({ key: decoded, format: "der", type: "spki" });
  } catch {
    return crypto.createPublicKey(value);
  }
}

// Verifies Telnyx Ed25519 webhook signatures. signed payload is
// `{timestamp}|{rawBody}`. Rejects missing keys, bad signatures and stale timestamps.
export function verifyTelnyxSignature({ rawBody, headers, publicKey = process.env.TELNYX_PUBLIC_KEY, now = Date.now() }) {
  if (!publicKey) {
    return { ok: false, status: 503, error: "WhatsApp webhook verification is not configured." };
  }
  const signature = headerValue(headers, "telnyx-signature-ed25519");
  const timestamp = headerValue(headers, "telnyx-timestamp");
  if (!signature || !timestamp) {
    return { ok: false, status: 401, error: "Missing Telnyx signature headers." };
  }
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) {
    return { ok: false, status: 401, error: "Invalid Telnyx timestamp." };
  }
  if (Math.abs(Math.floor(now / 1000) - ts) > TIMESTAMP_TOLERANCE_SEC) {
    return { ok: false, status: 401, error: "Telnyx webhook timestamp is outside the allowed window." };
  }
  try {
    const key = publicKeyObject(publicKey);
    const signed = Buffer.from(`${timestamp}|${rawBody}`, "utf8");
    const sig = Buffer.from(signature, "base64");
    const valid = Boolean(key) && crypto.verify(null, signed, key, sig);
    if (!valid) return { ok: false, status: 401, error: "Invalid Telnyx signature." };
    return { ok: true };
  } catch (e) {
    console.error("Telnyx signature verification failed", e);
    return { ok: false, status: 401, error: "Invalid Telnyx signature." };
  }
}

export function digitsOnly(value) {
  return String(value || "").replace(/\D/g, "");
}

// Best-effort E.164. UK mobiles stored as 07... become +44. Other numbers
// keep a leading + when present, otherwise we prefix + if there are enough digits.
export function toE164(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.startsWith("+") && digitsOnly(raw).length >= 8) return `+${digitsOnly(raw)}`;
  let digits = digitsOnly(raw);
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length === 11) digits = `44${digits.slice(1)}`;
  if (digits.length >= 8) return `+${digits}`;
  return "";
}

export function phonesMatch(a, b) {
  const da = digitsOnly(toE164(a) || a);
  const db = digitsOnly(toE164(b) || b);
  if (!da || !db) return false;
  if (da === db) return true;
  const tail = (d) => d.slice(-9);
  return da.length >= 9 && db.length >= 9 && tail(da) === tail(db);
}

export function paymentRefFromText(text) {
  const match = String(text || "").toUpperCase().match(/\bDD-[A-Z0-9]{6}\b/);
  return match ? match[0] : "";
}

const firstName = (name) => (String(name || "").trim().split(/\s+/)[0] || "there");
const money = (n) => "£" + Number(n || 0).toFixed(2);

// Customer-facing WhatsApp copy: warm, GBP, no hyphens or dashes as punctuation.
export function orderUpdateCopy(kind, request, clientName) {
  const hi = `Hi ${firstName(clientName)}`;
  const title = request?.title || "your request";
  const ref = request?.payment_ref || "your booking";
  const fee = money(request?.fee);
  switch (kind) {
    case "quote_requested":
      return `${hi}, thank you. We have your request for "${title}" (${ref}). We will send your price shortly.`;
    case "awaiting_transfer":
      return `${hi}, thank you for booking "${title}" (${ref}). Please send ${fee} by bank transfer using ${ref} as the reference. We will confirm as soon as it arrives.`;
    case "quoted":
      return `${hi}, your price for "${title}" is ${fee}. Open the Diaspora Direct app to accept and pay when you are ready.`;
    case "paid":
      return `${hi}, thank you. We have received ${fee} for "${title}" (${ref}). Our team in Zimbabwe has your request and we will keep you updated here.`;
    case "assigned":
      return `${hi}, good news. A vetted Diaspora Direct agent is now on "${title}" (${ref}).`;
    case "in_progress":
      return `${hi}, your agent has started work on "${title}" (${ref}). Updates and photos will follow from our team.`;
    case "completed":
      return `${hi}, "${title}" (${ref}) is now complete. Thank you for trusting Diaspora Direct with it.`;
    case "cancelled":
      return `${hi}, "${title}" (${ref}) has been cancelled. Message us here if you still need help.`;
    case "refunded":
      return `${hi}, a refund for "${title}" (${ref}) has been recorded. Message us here if you have any questions.`;
    default:
      return "";
  }
}

export function payloadPhone(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return payloadPhone(value[0]);
  return value.phone_number || value.phone || "";
}

export function inboundText(payload) {
  const body = payload?.body || {};
  if (body.type === "text") return body.text?.body || "";
  if (body.type === "edit") return body.edit?.message?.text?.body || body.edit?.message?.image?.caption || "";
  if (body.type === "image") return body.image?.caption || "[Photo]";
  if (body.type === "video") return body.video?.caption || "[Video]";
  if (body.type === "document") return body.document?.caption || body.document?.filename || "[Document]";
  if (body.type === "audio") return "[Voice note]";
  if (body.type === "sticker") return "[Sticker]";
  if (body.type === "location") return "[Location]";
  if (body.type === "contacts") return "[Contact]";
  if (body.type === "interactive") {
    return body.interactive?.button_reply?.title || body.interactive?.list_reply?.title || "[Reply]";
  }
  if (body.type === "revoke") return "";
  return payload?.text || body.text?.body || "";
}

export function outboundStatus(payload) {
  if (Array.isArray(payload?.to)) return payload.to[0]?.status || "";
  return payload?.status || "";
}

async function telnyxPost(body) {
  const resp = await fetch(TELNYX_WHATSAPP_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.TELNYX_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const detail = json?.errors?.[0]?.detail || json?.errors?.[0]?.title || JSON.stringify(json).slice(0, 240);
    const error = new Error(`Telnyx WhatsApp send failed (${resp.status}): ${detail}`);
    error.status = resp.status;
    error.body = json;
    throw error;
  }
  return json;
}

export async function sendWhatsAppText({ to, text }) {
  if (!whatsappConfigured()) {
    console.log("WhatsApp skipped (not configured):", String(text || "").slice(0, 80));
    return { skipped: "not configured" };
  }
  const dest = toE164(to);
  if (!dest || !text) return { skipped: "missing recipient or text" };
  const json = await telnyxPost(withMessagingProfile({
    from: whatsappFromNumber(),
    to: dest,
    webhook_url: webhookUrl(),
    whatsapp_message: {
      type: "text",
      text: { body: String(text).slice(0, 4096), preview_url: false },
    },
  }));
  return { sent: true, id: json?.data?.id || null, data: json?.data || null };
}

export async function sendWhatsAppTemplate({ to, name, language, components, templateId }) {
  if (!whatsappConfigured()) {
    console.log("WhatsApp template skipped (not configured):", name || templateId);
    return { skipped: "not configured" };
  }
  const dest = toE164(to);
  const templateName = name || process.env.TELNYX_WHATSAPP_TEMPLATE_NAME;
  if (!dest || (!templateName && !templateId)) return { skipped: "missing recipient or template" };
  const template = templateId
    ? { template_id: templateId, components: components || [] }
    : {
        name: templateName,
        language: {
          policy: "deterministic",
          code: language || process.env.TELNYX_WHATSAPP_TEMPLATE_LANG || "en_GB",
        },
        components: components || [],
      };
  const json = await telnyxPost(withMessagingProfile({
    from: whatsappFromNumber(),
    to: dest,
    webhook_url: webhookUrl(),
    whatsapp_message: { type: "template", template },
  }));
  return { sent: true, id: json?.data?.id || null, data: json?.data || null };
}

export async function matchParty(admin, phone) {
  if (!admin || !phone) return { client: null, agent: null };
  const { data: profiles } = await admin.from("profiles").select("id, full_name, email, phone, role").not("phone", "is", null);
  const matches = (profiles || []).filter((p) => phonesMatch(p.phone, phone));
  const client = matches.find((p) => p.role === "client") || matches.find((p) => p.role === "admin") || null;
  const agentProfile = matches.find((p) => p.role === "agent") || null;
  let agent = null;
  if (agentProfile) {
    const { data } = await admin.from("agents").select("id, profile_id").eq("profile_id", agentProfile.id).maybeSingle();
    agent = data || null;
  }
  return { client, agent, profile: client || agentProfile || matches[0] || null };
}

export async function matchRequest(admin, { clientId, text }) {
  if (!admin) return null;
  const ref = paymentRefFromText(text);
  if (ref) {
    const { data } = await admin.from("requests").select("id, client_id, payment_ref, title, status").eq("payment_ref", ref).maybeSingle();
    if (data) return data;
  }
  if (!clientId) return null;
  const { data: rows } = await admin
    .from("requests")
    .select("id, client_id, payment_ref, title, status, created_at")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(8);
  const open = (rows || []).find((r) => !["completed", "cancelled", "refunded"].includes(r.status));
  return open || (rows && rows[0]) || null;
}

export async function lastInboundAt(admin, phone) {
  if (!admin || !phone) return null;
  const e164 = toE164(phone) || phone;
  const { data } = await admin
    .from("whatsapp_messages")
    .select("created_at, from_number")
    .eq("direction", "inbound")
    .order("created_at", { ascending: false })
    .limit(40);
  const hit = (data || []).find((row) => phonesMatch(row.from_number, e164));
  return hit ? hit.created_at : null;
}

function isUniqueViolation(error) {
  return String(error && error.code) === "23505";
}

async function findWhatsAppMessageBy(admin, column, value) {
  if (!admin || !value) return null;
  const { data, error } = await admin
    .from("whatsapp_messages")
    .select("id, created_at, direction, origin, telnyx_event_id, telnyx_message_id, wamid")
    .eq(column, value)
    .limit(1);
  if (error) throw error;
  return (data && data[0]) || null;
}

export async function findExistingWhatsAppMessage(admin, ids = {}) {
  const checks = [
    ["telnyx_event_id", ids.telnyx_event_id],
    ["telnyx_message_id", ids.telnyx_message_id],
    ["wamid", ids.wamid],
  ];
  for (const [column, value] of checks) {
    const existing = await findWhatsAppMessageBy(admin, column, value);
    if (existing) return existing;
  }
  return null;
}

export async function persistWhatsAppMessage(admin, row) {
  if (!admin) return { skipped: "no database" };
  const record = {
    channel: "whatsapp",
    ...row,
    updated_at: new Date().toISOString(),
  };
  if (record.telnyx_message_id) {
    const existing = await findWhatsAppMessageBy(admin, "telnyx_message_id", record.telnyx_message_id);
    if (existing) {
      if (record.direction === "inbound") {
        return { duplicate: true, id: existing.id, created_at: existing.created_at };
      }
      const patch = { updated_at: record.updated_at };
      if (record.status) patch.status = record.status;
      if (record.error) patch.error = record.error;
      if (record.body) patch.body = record.body;
      if (record.payload) patch.payload = record.payload;
      if (record.wamid) patch.wamid = record.wamid;
      const { error } = await admin.from("whatsapp_messages").update(patch).eq("id", existing.id);
      if (error) throw error;
      return { updated: true, id: existing.id };
    }
  }
  if (record.telnyx_event_id) {
    const existingEvent = await findWhatsAppMessageBy(admin, "telnyx_event_id", record.telnyx_event_id);
    if (existingEvent) return { duplicate: true, id: existingEvent.id, created_at: existingEvent.created_at };
  }
  const { data, error } = await admin.from("whatsapp_messages").insert(record).select("id, created_at").maybeSingle();
  if (error) {
    if (isUniqueViolation(error)) return { duplicate: true };
    throw error;
  }
  return { inserted: true, id: data && data.id, created_at: data && data.created_at };
}

// Inbound webhook retries must never update an existing row and continue.
// A plain insert plus unique indexes on telnyx_event_id and telnyx_message_id
// makes the first writer win. wamid has no unique index, so it is checked
// explicitly before insert.
export async function insertInboundWhatsAppMessage(admin, row) {
  if (!admin) return { skipped: "no database" };
  const existing = await findExistingWhatsAppMessage(admin, {
    telnyx_event_id: row.telnyx_event_id,
    telnyx_message_id: row.telnyx_message_id,
    wamid: row.wamid,
  });
  if (existing) {
    return { duplicate: true, id: existing.id, created_at: existing.created_at };
  }
  const record = {
    channel: "whatsapp",
    ...row,
    direction: "inbound",
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await admin
    .from("whatsapp_messages")
    .insert(record)
    .select("id, created_at")
    .maybeSingle();
  if (error) {
    if (isUniqueViolation(error)) return { duplicate: true };
    throw error;
  }
  return { inserted: true, id: data && data.id, created_at: data && data.created_at };
}

export async function sendOrderWhatsApp(admin, request, kind) {
  try {
    if (!request?.client_id) return { skipped: "no client" };
    const text = orderUpdateCopy(kind, request, null);
    if (!text && kind !== "paid") return { skipped: "no copy" };
    const { data: client } = await admin.from("profiles").select("full_name, phone").eq("id", request.client_id).maybeSingle();
    const copy = orderUpdateCopy(kind, request, client?.full_name);
    if (!copy) return { skipped: "no copy" };
    if (!client?.phone) {
      console.log("WhatsApp skipped (client has no phone):", kind, request.payment_ref || request.id);
      return { skipped: "no phone" };
    }
    if (!whatsappConfigured()) {
      console.log("WhatsApp skipped (not configured):", kind, request.payment_ref || request.id);
      return { skipped: "not configured" };
    }

    const inboundAt = await lastInboundAt(admin, client.phone);
    const inSession = inboundAt && Date.now() - new Date(inboundAt).getTime() < SESSION_WINDOW_MS;
    let result;
    if (inSession) {
      result = await sendWhatsAppText({ to: client.phone, text: copy });
    } else if (process.env.TELNYX_WHATSAPP_TEMPLATE_NAME || process.env.TELNYX_WHATSAPP_TEMPLATE_ID) {
      result = await sendWhatsAppTemplate({
        to: client.phone,
        name: process.env.TELNYX_WHATSAPP_TEMPLATE_NAME,
        templateId: process.env.TELNYX_WHATSAPP_TEMPLATE_ID,
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: firstName(client.full_name) },
              { type: "text", text: String(request.title || "your request").slice(0, 60) },
              { type: "text", text: String(request.payment_ref || "your booking") },
            ],
          },
        ],
      });
    } else {
      console.log("WhatsApp skipped (outside 24 hour window and no template):", kind, request.payment_ref || request.id);
      return { skipped: "needs template" };
    }

    if (result.skipped) return result;
    await persistWhatsAppMessage(admin, {
      telnyx_message_id: result.id,
      direction: "outbound",
      origin: "automated",
      from_number: whatsappFromNumber(),
      to_number: toE164(client.phone),
      body: inSession ? copy : `[Template] ${copy}`,
      message_type: inSession ? "text" : "template",
      status: "queued",
      client_id: request.client_id,
      request_id: request.id,
    });
    return result;
  } catch (e) {
    console.error("WhatsApp order update failed", kind, request?.id, e);
    return { error: e.message };
  }
}
