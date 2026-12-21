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

const SENSITIVE = /\b(funeral|burial|died|death|passed away|hospital|emergency|ambulance|lawyer|legal|court)\b/i;
const PRICE = /\b(price|cost|fee|how much|charge|quote)\b/i;
const PAY = /\b(pay|payment|paypal|wise|card|bank transfer|transfer)\b/i;
const COVER = /\b(cover|coverage|where do you|which cities|do you cover)\b/i;
const HUMAN = /\b(dean|human|person|someone|call me|speak to)\b/i;
const PUSHBACK = /\b((i have|i've|i already) (just )?(told|gave|given|said)|just told you|already (told|gave|given|said)|i told you|as i (said|mentioned)|like i said)\b/i;

const CITY_NAMES = [
  "victoria falls",
  "chitungwiza",
  "beitbridge",
  "zvishavane",
  "bulawayo",
  "masvingo",
  "marondera",
  "bindura",
  "chegutu",
  "harare",
  "mutare",
  "gweru",
  "kwekwe",
  "hwange",
  "kadoma",
  "norton",
  "kariba",
  "ruwa",
];

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const WEEKDAY = "(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)";
const DAY = "(?:[12]?\\d|3[01])(?:st|nd|rd|th)?";
const YEAR = "(?:\\s*,?\\s*\\d{4})";
const NAME_STOPWORDS = new Set([
  "a", "an", "the", "in", "at", "on", "for", "from", "to", "here", "just", "sorry",
  "looking", "needing", "trying", "hoping", "writing", "messaging", "calling",
  "interested", "based", "going", "available", "free", "flexible", "urgent",
  "good", "fine", "well", "not", "still", "also", "after", "about", "with",
  "need", "want", "help", "please", "thanks", "thank", "hello", "hi", "hey",
  "zimbabwe", "harare", "bulawayo", "mutare", "today", "tomorrow",
]);

const TIMELINE_PATTERNS = [
  /\b\d{4}-\d{2}-\d{2}\b/,
  /\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/,
  /\b\d{1,2}-\d{1,2}-\d{2,4}\b/,
  new RegExp(`\\b(?:for |on |by )?(?:the )?${DAY}\\s+(?:of\\s+)?${MONTH}(?:${YEAR})?\\b`, "i"),
  new RegExp(`\\b${MONTH}\\s+${DAY}(?:${YEAR})?\\b`, "i"),
  new RegExp(`\\b(?:on|for|by)\\s+(?:the\\s+)?${DAY}\\b`, "i"),
  new RegExp(`\\bthe\\s+${DAY}\\b`, "i"),
  new RegExp(`\\b(?:in|by|for|during|this|next|early|mid|late)\\s+${MONTH}(?:${YEAR})?\\b`, "i"),
  new RegExp(`\\b${MONTH}\\s+\\d{4}\\b`, "i"),
  /\b(?:today|tonight|tomorrow|this morning|this afternoon|this evening|this week|next week|this month|next month|this weekend|next weekend|asap|as soon as possible|same day|next day|no rush|no hurry|flexible|urgent(?:ly)?)\b/i,
  /\bin\s+(?:a|an|\d+)\s+(?:days?|weeks?|months?)\b/i,
  /\bwithin\s+\d+\s+(?:days?|weeks?|months?)\b/i,
  new RegExp(`\\b(?:by|on|this|next)\\s+${WEEKDAY}\\b`, "i"),
];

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

function titleCase(value) {
  return String(value || "").replace(/\b\w/g, (c) => c.toUpperCase());
}

function firstName(value) {
  return String(value || "").trim().split(/\s+/)[0] || "";
}

function tidyPhrase(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/^[,.\s]+|[,.\s]+$/g, "")
    .trim();
}

export function extractClientName(text, previous = "") {
  if (previous) return firstName(previous);
  const raw = String(text || "");
  const patterns = [
    /\bmy name is\s+([A-Za-z][A-Za-z'-]{1,30})\b/i,
    /\b(?:i am|i'm|im)\s+([A-Za-z][A-Za-z'-]{1,30})\b/i,
    /\bthis is\s+([A-Za-z][A-Za-z'-]{1,30})\b/i,
    /\bit(?:'s| is)\s+([A-Za-z][A-Za-z'-]{1,30})(?:\s+here)?\b/i,
  ];
  for (const pattern of patterns) {
    const match = raw.match(pattern);
    if (!match) continue;
    const candidate = match[1];
    if (NAME_STOPWORDS.has(candidate.toLowerCase())) continue;
    if (CITY_NAMES.includes(candidate.toLowerCase())) continue;
    return titleCase(candidate);
  }
  return "";
}

export function extractTimeline(text) {
  const raw = String(text || "");
  for (const pattern of TIMELINE_PATTERNS) {
    const match = raw.match(pattern);
    if (!match) continue;
    return tidyPhrase(match[0].replace(/^(?:for|on)\s+/i, ""));
  }
  return "";
}

function extractCity(text) {
  const raw = String(text || "");
  const listed = raw.match(new RegExp(`\\b(${CITY_NAMES.join("|")})\\b`, "i"));
  if (listed) return titleCase(listed[1]);
  const named = raw.match(/\b(?:city|town)(?:\s+is|\s+of)?\s+([A-Za-z][A-Za-z\s]{1,30}?)(?:[.,!?]|$|\s+(?:and|on|for|by|i|how|please))/i);
  if (named) {
    const city = tidyPhrase(named[1]);
    if (city && !/^(zimbabwe|the|a|an)$/i.test(city)) return titleCase(city);
  }
  return "";
}

function looksLikePushback(text) {
  return PUSHBACK.test(String(text || ""));
}

function looksLikeQuestionOnly(text) {
  const raw = String(text || "").trim();
  if (!raw) return true;
  if (PRICE.test(raw) || PAY.test(raw) || COVER.test(raw)) return true;
  if (/^(hi|hello|hey|thanks|thank you|ok|okay)[\s,!.]*$/i.test(raw)) return true;
  return false;
}

function extractNeed(text, previousNeed) {
  const raw = String(text || "").trim();
  if (!raw) return previousNeed || "";
  if (previousNeed) return previousNeed;
  if (looksLikePushback(raw)) return "";

  let cleaned = raw
    .replace(/^(?:hi|hello|hey)[,!.\s]*/i, "")
    .replace(/\bmy name is\s+[A-Za-z][A-Za-z'-]*/gi, "")
    .replace(/\b(?:i am|i'm|im)\s+[A-Z][a-z]+\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const asked = cleaned.match(/\b(?:i need|i want|i would like|looking for|please help(?: me)?(?: with)?|can you(?: please)?|could you(?: please)?|help (?:me )?(?:with|to)|please)\s+(.+)/i);
  let need = asked ? asked[1] : "";
  if (!need && cleaned.length > 8 && !looksLikeQuestionOnly(cleaned)) {
    const remainder = cleaned
      .replace(new RegExp(`\\b(?:in|at)\\s+(?:${CITY_NAMES.join("|")})\\b`, "ig"), " ")
      .replace(extractTimeline(cleaned) || /$^/, " ")
      .replace(/\b(?:it is|it's|timeline is|city is|town is|for|on|by|the|and|please)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (remainder.length > 8) need = cleaned;
  }
  if (!need) return "";

  need = need
    .replace(/\bto for\b/gi, "for")
    .replace(new RegExp(`\\b(?:in|at)\\s+(?:${CITY_NAMES.join("|")})\\b.*$`, "i"), "")
    .replace(/\b(?:for|by|on)\s+(?:the\s+)?(?:\d|today|tomorrow|this|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec).*$/i, "")
    .replace(/\b(?:today|tomorrow|this week|next week|asap)\b.*$/i, "")
    .replace(/[?.!,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);

  if (!need || /^(it|this|that)(\s+for)?$/i.test(need)) return "";
  return need;
}

export function extractEnquiryDetails(text, previous = {}) {
  const raw = String(text || "").trim();
  const next = {
    need: previous.need || "",
    city: previous.city || "",
    timeline: previous.timeline || "",
    name: previous.name || "",
  };
  const city = extractCity(raw);
  if (city) next.city = city;
  const timeline = extractTimeline(raw);
  if (timeline) next.timeline = timeline;
  const name = extractClientName(raw, next.name);
  if (name) next.name = name;
  next.need = extractNeed(raw, next.need);
  return next;
}

function detailsFromHistory(history, details) {
  let next = {
    need: details.need || "",
    city: details.city || "",
    timeline: details.timeline || "",
    name: details.name || "",
  };
  for (const message of history || []) {
    if (message?.direction === "inbound") {
      next = extractEnquiryDetails(message.body, next);
    }
  }
  return next;
}

function missingDetails(details) {
  const missing = [];
  if (!details.need) missing.push("what you need done");
  if (!details.city) missing.push("the city or town in Zimbabwe");
  if (!details.timeline) missing.push("your timeline");
  return missing;
}

function joinList(items) {
  if (!items.length) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

function isFirstReply(history) {
  return !(history || []).some((message) => message?.direction === "outbound");
}

function lastOutboundReply(history) {
  for (let i = (history || []).length - 1; i >= 0; i -= 1) {
    if (history[i]?.direction === "outbound") return String(history[i].body || "").trim();
  }
  return "";
}

function alreadySummarised(history) {
  return (history || []).some((message) => (
    message?.direction === "outbound" && /I have noted/i.test(String(message.body || ""))
  ));
}

function resolveClientName({ clientName, text, history, details }) {
  return extractClientName(text, "")
    || firstName(details?.name)
    || firstName(clientName)
    || detailsFromHistory(history, {}).name
    || "";
}

function openReply(body, { firstName: name, firstReply }) {
  const text = String(body || "").trim();
  if (!text) return "";
  if (firstReply) {
    const hi = name ? `Hi ${name}` : "Hello";
    return `${hi}, ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  }
  return text;
}

function summarySentence(details) {
  return `I have noted ${details.need} in ${details.city} for ${details.timeline}.`;
}

function completeClose({ includeFee = true } = {}) {
  const fee = includeFee ? ` ${ENQUIRY_FACTS.fee}` : "";
  return `You can book this in the Diaspora Direct app at ${ENQUIRY_FACTS.app}.${fee} Dean can also send a custom quote if needed.`;
}

function missingPrompt(missing) {
  if (!missing.length) return "";
  return `Please tell me ${joinList(missing)}. I can then help you book in the app at ${ENQUIRY_FACTS.app}, or pass this to Dean if it needs a custom quote.`;
}

function pushbackReply(details, greeting) {
  const known = details.need && details.city && details.timeline
    ? ` ${summarySentence(details)}`
    : "";
  return {
    reply: sanitizeWhatsAppCopy(
      `${greeting}I am sorry about that.${known} I have passed your details to Dean so he can reply to you personally.`
    ),
    handoff: true,
    details,
  };
}

function finishReply(reply, details, history, greeting) {
  const clean = sanitizeWhatsAppCopy(reply);
  const previous = lastOutboundReply(history);
  if (previous && clean === previous) {
    if (details.need && details.city && details.timeline) {
      const variant = sanitizeWhatsAppCopy(
        `${greeting}Whenever you are ready, you can book at ${ENQUIRY_FACTS.app}. Dean can also send a custom quote if you need one.`
      );
      if (variant !== previous) return { reply: variant, handoff: false, details };
    }
    return pushbackReply(details, greeting);
  }
  return { reply: clean, handoff: false, details };
}

export function fallbackEnquiryReply({ text, history = [], details = {}, clientName = "" }) {
  const extracted = extractEnquiryDetails(text, detailsFromHistory(history, details));
  const name = resolveClientName({ clientName, text, history, details: extracted });
  extracted.name = name;
  const firstReply = isFirstReply(history);
  const greeting = firstReply ? "" : (name ? `${name}, ` : "");
  const incoming = String(text || "").trim();
  const missing = missingDetails(extracted);
  const complete = missing.length === 0;
  const facts = `${ENQUIRY_FACTS.fee} ${ENQUIRY_FACTS.coverage} ${ENQUIRY_FACTS.payment}`;

  if (looksLikePushback(incoming)) {
    return pushbackReply(extracted, greeting);
  }

  if (SENSITIVE.test(incoming) || HUMAN.test(incoming)) {
    return {
      reply: sanitizeWhatsAppCopy(openReply(
        "Thank you for telling us. I am handing this to Dean now so he can help you personally. Please share anything else that would help, and he will reply here shortly.",
        { firstName: name, firstReply }
      )),
      handoff: true,
      details: extracted,
    };
  }

  if (PRICE.test(incoming)) {
    const answer = `${ENQUIRY_FACTS.fee} We confirm the final cost before any work begins.`;
    const follow = complete
      ? `${summarySentence(extracted)} ${completeClose({ includeFee: false })}`
      : missingPrompt(missing);
    return finishReply(
      openReply(`${answer} ${follow}`, { firstName: name, firstReply }),
      extracted,
      history,
      greeting
    );
  }

  if (PAY.test(incoming)) {
    const answer = `${ENQUIRY_FACTS.payment} You can also book in the Diaspora Direct app at ${ENQUIRY_FACTS.app}. If you already have a payment reference, send it here and we will match it.`;
    const follow = complete
      ? `${summarySentence(extracted)} Dean can also send a custom quote if needed.`
      : missingPrompt(missing);
    return finishReply(
      openReply(`${answer} ${follow}`, { firstName: name, firstReply }),
      extracted,
      history,
      greeting
    );
  }

  if (COVER.test(incoming)) {
    const answer = `${ENQUIRY_FACTS.coverage} ${ENQUIRY_FACTS.business}`;
    const follow = complete
      ? `${summarySentence(extracted)} ${completeClose()}`
      : missingPrompt(missing);
    return finishReply(
      openReply(`${answer} ${follow}`, { firstName: name, firstReply }),
      extracted,
      history,
      greeting
    );
  }

  if (missing.length) {
    const intro = firstReply
      ? `Thank you for messaging Diaspora Direct. ${ENQUIRY_FACTS.business} ${facts}`
      : (name ? `Thank you ${name}.` : "Thank you.");
    return finishReply(
      openReply(`${intro} ${missingPrompt(missing)}`, { firstName: name, firstReply }),
      extracted,
      history,
      greeting
    );
  }

  if (complete && alreadySummarised(history) && !PRICE.test(incoming) && !PAY.test(incoming) && !COVER.test(incoming)) {
    return finishReply(
      openReply(
        `Thank you. I still have ${extracted.need} in ${extracted.city} for ${extracted.timeline}. You can book at ${ENQUIRY_FACTS.app}, and Dean can send a custom quote if needed.`,
        { firstName: name, firstReply }
      ),
      extracted,
      history,
      greeting
    );
  }

  return finishReply(
    openReply(
      `Thank you. ${summarySentence(extracted)} ${completeClose()}`,
      { firstName: name, firstReply }
    ),
    extracted,
    history,
    greeting
  );
}

function aiConfigured() {
  return Boolean(process.env.WHATSAPP_AI_API_KEY);
}

async function aiEnquiryReply({ text, history, details, clientName }) {
  const base = (process.env.WHATSAPP_AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.WHATSAPP_AI_MODEL || "gpt-4o-mini";
  const firstReply = isFirstReply(history);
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
    "Never ask again for a detail the client has already given.",
    "If they ask about price, payment, or coverage, answer the question and only mention details that are still missing.",
    "If need, city, and timeline are all known, summarise those details, share the booking link, and say Dean can send a custom quote if needed.",
    firstReply ? "This is the first reply, so you may open with Hello or Hi and their first name." : "This is not the first reply, so do not open with Hello.",
    "If the client says they already told you the details, or seems frustrated, apologise, say you have passed this to Dean to reply personally, and stop.",
    "Never send the same reply twice in a row.",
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
    handoff: SENSITIVE.test(text) || HUMAN.test(text) || looksLikePushback(text) || /\bdean\b/i.test(clean),
    details,
  };
}

export async function generateEnquiryReply(args) {
  const history = args.history || [];
  const details = extractEnquiryDetails(args.text, detailsFromHistory(history, args.details || {}));
  const clientName = resolveClientName({ ...args, history, details });
  details.name = clientName;
  const enriched = { ...args, history, details, clientName };
  if (looksLikePushback(args.text)) {
    return fallbackEnquiryReply(enriched);
  }
  if (aiConfigured()) {
    try {
      const ai = await aiEnquiryReply(enriched);
      if (ai.reply) {
        const previous = lastOutboundReply(history);
        if (previous && ai.reply === previous) return fallbackEnquiryReply(enriched);
        return { ...ai, details };
      }
    } catch (e) {
      console.error("WhatsApp AI reply failed, using fallback", e);
    }
  }
  return fallbackEnquiryReply(enriched);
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
