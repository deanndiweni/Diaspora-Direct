// Automatic WhatsApp enquiry replies for Diaspora Direct.
// Replies stay off unless TELNYX_WHATSAPP_AUTO_REPLY_ENABLED=true and the
// admin toggle is on. A thread pauses as soon as a human replies, including
// from the WhatsApp Business app, so the bot never talks over Dean.
import {
  persistWhatsAppMessage,
  sendWhatsAppText,
  toE164,
  phonesMatch,
  whatsappConfigured,
  whatsappFromNumber,
} from "./telnyx.js";

export const ENQUIRY_FACTS = {
  business: "Diaspora Direct is a UK run Zimbabwe errand and family welfare service.",
  website: "diaspora-direct.com",
  app: "app.diaspora-direct.com",
  fee: "The standard fee is £45 plus any costs.",
  coverage: "We cover all over Zimbabwe, with proof delivered within 24 hours.",
  payment: "You can pay by Wise link, PayPal, bank transfer, or card.",
  handover: "Dean can take custom quotes and sensitive requests, including funeral enquiries and urgent or complex cases.",
};

const SENSITIVE = /\b(funeral|burial|died|death|passed away|hospital|emergency|urgent|ambulance|lawyer|legal|court)\b/i;
const PRICE = /\b(price|cost|fee|how much|charge|quote)\b/i;
const PAY = /\b(pay|payment|paypal|wise|card|bank transfer|transfer)\b/i;
const COVER = /\b(cover|coverage|where|harare|bulawayo|zimbabwe|city|town)\b/i;
const BOOK = /\b(book|booking|app|sign up|get started)\b/i;
const HUMAN = /\b(dean|human|person|someone|call me|speak to)\b/i;

export function autoReplyEnvEnabled() {
  return process.env.TELNYX_WHATSAPP_AUTO_REPLY_ENABLED === "true";
}

export function sanitizeWhatsAppCopy(text) {
  return String(text || "")
    .replace(/[\u2010-\u2015\u2212]/g, " ")
    .replace(/\s+-\s+/g, ", ")
    .replace(/--+/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function extractEnquiryDetails(text, previous = {}) {
  const raw = String(text || "").trim();
  const next = {
    need: previous.need || "",
    city: previous.city || "",
    timeline: previous.timeline || "",
  };
  const cityMatch = raw.match(/\b(harare|bulawayo|mutare|gweru|kwekwe|masvingo|chitungwiza|victoria falls|hwange|kadoma|marondera|norton|ruwa|bindura|chegutu|zvishavane|beitbridge|kariba)\b/i);
  if (cityMatch) next.city = cityMatch[1].replace(/\b\w/g, (c) => c.toUpperCase());
  const timeMatch = raw.match(/\b(today|tomorrow|this week|next week|asap|as soon as possible|same day|next day|within \d+ days?)\b/i);
  if (timeMatch) next.timeline = timeMatch[1];
  if (raw && !PRICE.test(raw) && !PAY.test(raw) && raw.length > 8 && !next.need) {
    next.need = raw.slice(0, 240);
  } else if (raw && raw.length > 12 && !PRICE.test(raw) && !PAY.test(raw)) {
    next.need = raw.slice(0, 240);
  }
  return next;
}

export function fallbackEnquiryReply({ text, history = [], details = {}, clientName = "" }) {
  const first = String(clientName || "").trim().split(/\s+/)[0];
  const hi = first ? `Hi ${first}` : "Hello";
  const incoming = String(text || "").trim();
  const facts = `${ENQUIRY_FACTS.fee} ${ENQUIRY_FACTS.coverage} ${ENQUIRY_FACTS.payment}`;

  if (SENSITIVE.test(incoming) || HUMAN.test(incoming)) {
    return {
      reply: sanitizeWhatsAppCopy(
        `${hi}, thank you for telling us. I am handing this to Dean now so he can help you personally. Please share anything else that would help, and he will reply here shortly.`
      ),
      handoff: true,
      details,
    };
  }

  if (PRICE.test(incoming)) {
    return {
      reply: sanitizeWhatsAppCopy(
        `${hi}, ${ENQUIRY_FACTS.fee} We confirm the final cost before any work begins. If you tell me what you need done, the city or town in Zimbabwe, and your timeline, I can help you book or pass a custom quote to Dean.`
      ),
      handoff: false,
      details,
    };
  }

  if (PAY.test(incoming)) {
    return {
      reply: sanitizeWhatsAppCopy(
        `${hi}, ${ENQUIRY_FACTS.payment} You can also book in the Diaspora Direct app at ${ENQUIRY_FACTS.app}. If you already have a payment reference, send it here and we will match it.`
      ),
      handoff: false,
      details,
    };
  }

  if (COVER.test(incoming) && !details.need) {
    return {
      reply: sanitizeWhatsAppCopy(
        `${hi}, ${ENQUIRY_FACTS.coverage} ${ENQUIRY_FACTS.business} What do you need done, which city or town is it in, and when do you need it?`
      ),
      handoff: false,
      details,
    };
  }

  const missing = [];
  if (!details.need) missing.push("what you need done");
  if (!details.city) missing.push("the city or town in Zimbabwe");
  if (!details.timeline) missing.push("your timeline");

  if (missing.length) {
    const intro = history.length <= 1
      ? `${hi}, thank you for messaging Diaspora Direct. ${ENQUIRY_FACTS.business} ${facts}`
      : `${hi}, thank you.`;
    return {
      reply: sanitizeWhatsAppCopy(
        `${intro} Please tell me ${missing.join(", ")}. I can then help you book in the app at ${ENQUIRY_FACTS.app}, or pass this to Dean if it needs a custom quote.`
      ),
      handoff: false,
      details,
    };
  }

  if (BOOK.test(incoming) || (details.need && details.city && details.timeline)) {
    return {
      reply: sanitizeWhatsAppCopy(
        `${hi}, thank you. I have noted ${details.need} in ${details.city}, ${details.timeline}. You can book this in the Diaspora Direct app at ${ENQUIRY_FACTS.app}. ${ENQUIRY_FACTS.fee} If this is a custom quote or a sensitive request, I can hand it to Dean instead.`
      ),
      handoff: false,
      details,
    };
  }

  return {
    reply: sanitizeWhatsAppCopy(
      `${hi}, thank you. ${facts} Tell me what you need done, the city or town, and your timeline, and I will help from there.`
    ),
    handoff: false,
    details,
  };
}

function aiConfigured() {
  return Boolean(process.env.WHATSAPP_AI_API_KEY);
}

async function aiEnquiryReply({ text, history, details, clientName }) {
  const base = (process.env.WHATSAPP_AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.WHATSAPP_AI_MODEL || "gpt-4o-mini";
  const system = [
    "You reply as Diaspora Direct on WhatsApp.",
    "Use a warm, clear human tone. Use GBP only. Do not use hyphens or dashes as punctuation.",
    "Never invent prices, timelines, coverage, or policies.",
    `Facts you may use: ${ENQUIRY_FACTS.business} Website ${ENQUIRY_FACTS.website}. App ${ENQUIRY_FACTS.app}.`,
    ENQUIRY_FACTS.fee,
    ENQUIRY_FACTS.coverage,
    ENQUIRY_FACTS.payment,
    ENQUIRY_FACTS.handover,
    "Collect what they need done, the city or town in Zimbabwe, and the timeline.",
    "Offer to take them through booking in the app, or hand over to Dean for custom quotes or sensitive requests such as funeral enquiries or urgent or complex cases.",
    "If you hand over to Dean, say so clearly.",
    "Keep replies short.",
  ].join(" ");
  const messages = [
    { role: "system", content: system },
    ...history.slice(-12).map((m) => ({
      role: m.direction === "inbound" ? "user" : "assistant",
      content: String(m.body || "").slice(0, 500),
    })),
    { role: "user", content: String(text || "").slice(0, 1000) },
  ];
  if (clientName) messages.splice(1, 0, { role: "system", content: `The client's name is ${clientName}.` });
  if (details.need || details.city || details.timeline) {
    messages.splice(1, 0, {
      role: "system",
      content: `Known enquiry details: need=${details.need || "unknown"}; city=${details.city || "unknown"}; timeline=${details.timeline || "unknown"}.`,
    });
  }
  const resp = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_AI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, temperature: 0.3, messages }),
  });
  const json = await resp.json().catch(() => ({}));
  const reply = json?.choices?.[0]?.message?.content;
  if (!resp.ok || !reply) {
    throw new Error(json?.error?.message || `AI reply failed (${resp.status})`);
  }
  const clean = sanitizeWhatsAppCopy(reply);
  return {
    reply: clean,
    handoff: SENSITIVE.test(text) || HUMAN.test(text) || /\bdean\b/i.test(clean),
    details,
  };
}

export async function generateEnquiryReply(args) {
  const details = extractEnquiryDetails(args.text, args.details || {});
  if (aiConfigured()) {
    try {
      const ai = await aiEnquiryReply({ ...args, details });
      if (ai.reply) return { ...ai, details };
    } catch (e) {
      console.error("WhatsApp AI reply failed, using fallback", e);
    }
  }
  return fallbackEnquiryReply({ ...args, details });
}

export async function loadThread(admin, phone) {
  const phoneE164 = toE164(phone) || phone;
  if (!admin || !phoneE164) return null;
  const { data } = await admin.from("whatsapp_threads").select("*").eq("phone_e164", phoneE164).maybeSingle();
  return data || null;
}

export async function upsertThread(admin, phone, patch) {
  const phoneE164 = toE164(phone) || phone;
  if (!admin || !phoneE164) return null;
  const row = { phone_e164: phoneE164, updated_at: new Date().toISOString(), ...patch };
  const { data, error } = await admin.from("whatsapp_threads").upsert(row, { onConflict: "phone_e164" }).select("*").maybeSingle();
  if (error) throw error;
  return data;
}

export async function pauseThread(admin, phone, reason) {
  return upsertThread(admin, phone, {
    auto_reply_paused: true,
    paused_reason: reason,
    paused_at: new Date().toISOString(),
  });
}

export async function resumeThread(admin, phone) {
  return upsertThread(admin, phone, {
    auto_reply_paused: false,
    paused_reason: null,
    paused_at: null,
  });
}

export async function autoReplyAllowed(admin) {
  if (!autoReplyEnvEnabled() || !whatsappConfigured()) return false;
  if (!admin) return false;
  const { data } = await admin.from("whatsapp_settings").select("auto_reply_enabled").eq("id", 1).maybeSingle();
  return Boolean(data && data.auto_reply_enabled);
}

export async function conversationHistory(admin, phone) {
  const { data } = await admin
    .from("whatsapp_messages")
    .select("direction, body, created_at, from_number, to_number")
    .order("created_at", { ascending: false })
    .limit(40);
  return (data || [])
    .filter((m) => phonesMatch(m.from_number, phone) || phonesMatch(m.to_number, phone))
    .reverse();
}

export async function maybeAutoReply(admin, inbound) {
  try {
    if (!inbound || inbound.direction !== "inbound") return { skipped: "not inbound" };
    if (inbound.agent_id && !inbound.client_id) return { skipped: "agent message" };
    if (!(await autoReplyAllowed(admin))) return { skipped: "auto reply off" };

    const phone = inbound.from_number;
    const thread = await loadThread(admin, phone);
    if (thread && thread.auto_reply_paused) return { skipped: "paused" };

    const history = await conversationHistory(admin, phone);
    const generated = await generateEnquiryReply({
      text: inbound.body,
      history,
      details: {
        need: thread?.enquiry_need || "",
        city: thread?.enquiry_city || "",
        timeline: thread?.enquiry_timeline || "",
      },
      clientName: inbound.client_name || "",
    });
    if (!generated.reply) return { skipped: "empty reply" };

    const sent = await sendWhatsAppText({ to: phone, text: generated.reply });
    if (sent.skipped) return sent;

    await persistWhatsAppMessage(admin, {
      telnyx_message_id: sent.id,
      direction: "outbound",
      origin: "auto_reply",
      from_number: whatsappFromNumber(),
      to_number: toE164(phone),
      body: generated.reply,
      message_type: "text",
      status: "queued",
      client_id: inbound.client_id || null,
      request_id: inbound.request_id || null,
    });

    await upsertThread(admin, phone, {
      client_id: inbound.client_id || thread?.client_id || null,
      request_id: inbound.request_id || thread?.request_id || null,
      enquiry_need: generated.details?.need || thread?.enquiry_need || null,
      enquiry_city: generated.details?.city || thread?.enquiry_city || null,
      enquiry_timeline: generated.details?.timeline || thread?.enquiry_timeline || null,
      last_outbound_at: new Date().toISOString(),
      auto_reply_paused: Boolean(generated.handoff),
      paused_reason: generated.handoff ? "handoff" : thread?.paused_reason || null,
      paused_at: generated.handoff ? new Date().toISOString() : thread?.paused_at || null,
    });
    return { sent: true, handoff: Boolean(generated.handoff) };
  } catch (e) {
    console.error("WhatsApp auto reply failed", e);
    return { error: e.message };
  }
}
