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
  bookingUrl: "https://app.diaspora-direct.com",
  fee: "The standard fee is £45 plus any costs, including errand or item costs such as groceries, bills, pharmacy, deliveries, family welfare checks, and other errands.",
  coverage: "We cover all over Zimbabwe, including Harare, Bulawayo, Mutare, Gweru, Masvingo, and beyond, with photo or video proof delivered within 24 hours.",
  payment: "You can pay by Wise link, PayPal, bank transfer, or card.",
  booking: "You can book at https://app.diaspora-direct.com, also on the App Store and Google Play, or confirm the exact errand, city, and date so we can send a quote and payment link right away.",
  handover: "Our manager Dean can take it from here and reply in this chat.",
  privacy: "We keep personal and internal details private.",
};

const SENSITIVE = /\b(funeral|burial|died|death|passed away|hospital|emergency|ambulance|lawyer|legal|court)\b/i;
const PRICE = /\b(price|cost|fee|how much|charge|quote)\b/i;
const PAY = /\b(pay|payment|paypal|wise|card|bank transfer|transfer)\b/i;
const COVER = /\b(cover|coverage|where do you|which cities|do you cover)\b/i;
const PUSHBACK = /\b((i have|i've|i already) (just )?(told|gave|given|said)|just told you|already (told|gave|given|said)|i told you|as i (said|mentioned)|like i said)\b/i;
const CHALLENGE = /\b(too expensive|too much|too costly|cheaper|discount|rip off|ripoff|not worth|waste of money|not sure|not convinced|don't trust|do not trust|scam|think about it|maybe later|not interested|no thanks|why should i|this is ridiculous|not helpful|you keep asking|stop asking|i don't want to book|i do not want to book|won't pay|will not pay|can't afford|cannot afford|still not happy|that is not good enough|that's not good enough)\b/i;
const MANAGER_REQUEST = /\b((speak|talk|chat) (to|with) (a |the )?(manager|supervisor)|((want|need|insist on) (a |the )?manager)|put me through|transfer me to (a |the )?manager|speak to dean|talk to dean|speak with dean)\b/i;
const CONFIDENTIAL = /\b(surname|last name|family name|dean'?s (full )?name|what is dean called|who is dean really|home address|street address|personal address|office address|your address|what(?:'s| is) your address|where do you live|where does dean live|dean'?s address|how long (have you|has (diaspora|the company|this company))|how long .{0,60}(operat|in business|been going|existed)|how old is (diaspora|the company)|when (were you|was (diaspora|the company)) (founded|started|established)|founding date|company age|years in business|how many (staff|employees|people work)|team size|revenue|turnover|annual profit)\b/i;
const DEAN_SURNAME_LEAK = /\bDean\s+[A-Z][a-z]{1,30}\b/;
const CONFIDENTIAL_LEAK = /\b(founded in|operating since|since 19\d{2}|since 20\d{2}|for \d+ years|years in business|team of \d+|\d+\s+[A-Za-z]+\s+(street|road|avenue|lane|close|drive))\b/i;
const ESCALATION_THRESHOLD = 2;
export const AI_REPLY_TIMEOUT_MS = 11000;
const PAYMENT_OR_FEE_MENTION = /£\s*45|\b(wise|paypal|bank transfer|card)\b/i;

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

export function looksLikeConfidentialQuestion(text) {
  return CONFIDENTIAL.test(String(text || ""));
}

export function looksLikeManagerRequest(text) {
  const raw = String(text || "");
  if (looksLikeConfidentialQuestion(raw)) return false;
  return MANAGER_REQUEST.test(raw);
}

export function looksLikeChallenge(text) {
  const raw = String(text || "");
  if (!raw || looksLikeConfidentialQuestion(raw) || looksLikeManagerRequest(raw)) return false;
  return looksLikePushback(raw) || CHALLENGE.test(raw);
}

function inboundBodies(history, text) {
  const bodies = (history || [])
    .filter((message) => message?.direction === "inbound")
    .map((message) => String(message.body || "").trim())
    .filter(Boolean);
  const current = String(text || "").trim();
  if (current && bodies[bodies.length - 1] !== current) bodies.push(current);
  return bodies;
}

export function conversationChallengeCount(history = [], text = "") {
  return inboundBodies(history, text).filter((body) => looksLikeChallenge(body)).length;
}

export function shouldOfferManager({ text, history = [] } = {}) {
  if (looksLikeManagerRequest(text)) return true;
  return conversationChallengeCount(history, text) >= ESCALATION_THRESHOLD;
}

export function asksAboutPriceQuoteOrPayment(text) {
  const raw = String(text || "");
  return PRICE.test(raw) || PAY.test(raw) || /\bquote\b/i.test(raw);
}

export function historyMentionsPaymentOrFee(history = []) {
  return (history || []).some((message) => (
    message?.direction === "outbound" && PAYMENT_OR_FEE_MENTION.test(String(message.body || ""))
  ));
}

export function shouldRepeatPaymentFacts({ text, history = [] } = {}) {
  if (asksAboutPriceQuoteOrPayment(text)) return true;
  return !historyMentionsPaymentOrFee(history);
}

function paymentCloseOptions({ text, history = [] } = {}) {
  const repeat = shouldRepeatPaymentFacts({ text, history });
  return { includeFee: repeat, includeCoverage: true, includePayment: repeat };
}

export function stripRepeatedPaymentFacts(reply, { text, history = [] } = {}) {
  const clean = sanitizeWhatsAppCopy(reply);
  if (!clean || shouldRepeatPaymentFacts({ text, history })) return clean;
  return sanitizeWhatsAppCopy(
    clean
      .replace(ENQUIRY_FACTS.payment, "")
      .replace(ENQUIRY_FACTS.fee, "")
      .replace(/You can pay by Wise link, PayPal, bank transfer, or card\.?/gi, "")
      .replace(/The standard fee is £45 plus any costs[^.]*\./gi, "")
  );
}

function looksLikeQuestionOnly(text) {
  const raw = String(text || "").trim();
  if (!raw) return true;
  if (PRICE.test(raw) || PAY.test(raw) || COVER.test(raw)) return true;
  if (looksLikeConfidentialQuestion(raw) || looksLikeChallenge(raw) || looksLikeManagerRequest(raw)) return true;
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

function closingFacts({ includeFee = true, includeCoverage = true, includePayment = true } = {}) {
  return [
    includeFee ? ENQUIRY_FACTS.fee : "",
    includeCoverage ? ENQUIRY_FACTS.coverage : "",
    includePayment ? ENQUIRY_FACTS.payment : "",
    ENQUIRY_FACTS.booking,
  ].filter(Boolean).join(" ");
}

function completeClose(options = {}) {
  return closingFacts(options);
}

function missingPrompt(missing) {
  if (!missing.length) return "";
  return `Please tell me ${joinList(missing)}. ${ENQUIRY_FACTS.booking}`;
}

function confidentialDeflection({ name, firstReply, greeting, closeOptions }) {
  const body = `${ENQUIRY_FACTS.privacy} ${ENQUIRY_FACTS.business} ${closingFacts(closeOptions)}`;
  return {
    reply: sanitizeWhatsAppCopy(firstReply
      ? openReply(body, { firstName: name, firstReply })
      : `${greeting}${body}`),
    handoff: false,
    details: null,
  };
}

function managerOfferReply(details, greeting, { firstName: name, firstReply }, closeOptions = {}) {
  const known = details.need && details.city && details.timeline
    ? ` ${summarySentence(details)}`
    : "";
  const fee = closeOptions.includeFee === false ? "" : ` ${ENQUIRY_FACTS.fee}`;
  const body = `I understand.${known} I can pass you to our manager Dean, who will reply here shortly. If you would still like to book,${fee} ${ENQUIRY_FACTS.booking}`;
  return {
    reply: sanitizeWhatsAppCopy(firstReply
      ? openReply(body, { firstName: name, firstReply })
      : `${greeting}${body}`),
    handoff: true,
    details,
  };
}

function objectionClose(details, greeting, { firstName: name, firstReply }, { apologise = false, closeOptions } = {}) {
  const known = details.need && details.city && details.timeline
    ? ` ${summarySentence(details)}`
    : "";
  const missing = missingDetails(details);
  const ask = missing.length ? ` ${missingPrompt(missing)}` : "";
  const sorry = apologise ? "I am sorry about that." : "I understand.";
  const body = `${sorry}${known} ${closingFacts(closeOptions)}${ask}`.replace(/\s+/g, " ").trim();
  return {
    reply: sanitizeWhatsAppCopy(firstReply
      ? openReply(body, { firstName: name, firstReply })
      : `${greeting}${body}`),
    handoff: false,
    details,
  };
}

function hasConfidentialLeak(reply) {
  const text = String(reply || "");
  return DEAN_SURNAME_LEAK.test(text) || CONFIDENTIAL_LEAK.test(text);
}

export function applyEnquiryGuardrails(reply, { text, history = [], details = {}, allowDean = false } = {}) {
  const clean = sanitizeWhatsAppCopy(reply);
  if (looksLikeConfidentialQuestion(text) || hasConfidentialLeak(clean)) {
    const firstReply = isFirstReply(history);
    const name = details.name || "";
    const greeting = firstReply ? "" : (name ? `${name}, ` : "");
    const safe = confidentialDeflection({
      name,
      firstReply,
      greeting,
      closeOptions: paymentCloseOptions({ text, history }),
    });
    return { reply: safe.reply, rewritten: true, handoff: false };
  }
  if (!allowDean && /\bdean\b/i.test(clean)) {
    return { reply: "", rewritten: true, handoff: false };
  }
  return { reply: clean, rewritten: false, handoff: allowDean && /\bdean\b/i.test(clean) };
}

function finishReply(reply, details, history, greeting, closeOptions) {
  const clean = sanitizeWhatsAppCopy(reply);
  const previous = lastOutboundReply(history);
  if (previous && clean === previous) {
    if (details.need && details.city && details.timeline) {
      const variant = sanitizeWhatsAppCopy(
        `${greeting}Whenever you are ready, ${ENQUIRY_FACTS.booking}`
      );
      if (variant !== previous) return { reply: variant, handoff: false, details };
    }
    const variant = sanitizeWhatsAppCopy(
      `${greeting}I am here to help you book. ${closingFacts(closeOptions)}`
    );
    if (variant !== previous) return { reply: variant, handoff: false, details };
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
  const closeOptions = paymentCloseOptions({ text: incoming, history });
  const facts = closingFacts(closeOptions);
  const replyContext = { firstName: name, firstReply };

  if (looksLikeConfidentialQuestion(incoming)) {
    const safe = confidentialDeflection({ name, firstReply, greeting, closeOptions });
    return { ...safe, details: extracted };
  }

  if (SENSITIVE.test(incoming)) {
    return {
      reply: sanitizeWhatsAppCopy(openReply(
        "Thank you for telling us. I am handing this to Dean now so he can help you personally. Please share anything else that would help, and he will reply here shortly.",
        replyContext
      )),
      handoff: true,
      details: extracted,
    };
  }

  if (shouldOfferManager({ text: incoming, history })) {
    return managerOfferReply(extracted, greeting, replyContext, closeOptions);
  }

  if (looksLikeChallenge(incoming)) {
    return objectionClose(extracted, greeting, replyContext, {
      apologise: looksLikePushback(incoming),
      closeOptions,
    });
  }

  if (PRICE.test(incoming)) {
    const answer = `${ENQUIRY_FACTS.fee} We confirm the final cost before any work begins. ${ENQUIRY_FACTS.coverage} ${ENQUIRY_FACTS.payment}`;
    const follow = complete
      ? `${summarySentence(extracted)} ${completeClose({ includeFee: false, includeCoverage: false, includePayment: false })}`
      : missingPrompt(missing);
    return finishReply(
      openReply(`${answer} ${follow}`, replyContext),
      extracted,
      history,
      greeting,
      closeOptions
    );
  }

  if (PAY.test(incoming)) {
    const answer = `${ENQUIRY_FACTS.payment} ${ENQUIRY_FACTS.fee} If you already have a payment reference, send it here and we will match it.`;
    const follow = complete
      ? `${summarySentence(extracted)} ${ENQUIRY_FACTS.booking}`
      : missingPrompt(missing);
    return finishReply(
      openReply(`${answer} ${follow}`, replyContext),
      extracted,
      history,
      greeting,
      closeOptions
    );
  }

  if (COVER.test(incoming)) {
    const paymentBits = closeOptions.includePayment
      ? ` ${ENQUIRY_FACTS.fee} ${ENQUIRY_FACTS.payment}`
      : "";
    const answer = `${ENQUIRY_FACTS.coverage} ${ENQUIRY_FACTS.business}${paymentBits}`;
    const follow = complete
      ? `${summarySentence(extracted)} ${completeClose({ includeFee: false, includeCoverage: false, includePayment: false })}`
      : missingPrompt(missing);
    return finishReply(
      openReply(`${answer} ${follow}`, replyContext),
      extracted,
      history,
      greeting,
      closeOptions
    );
  }

  if (missing.length) {
    const intro = firstReply
      ? `Thank you for messaging Diaspora Direct. ${ENQUIRY_FACTS.business} ${facts}`
      : (name ? `Thank you ${name}.` : "Thank you.");
    return finishReply(
      openReply(`${intro} ${missingPrompt(missing)}`, replyContext),
      extracted,
      history,
      greeting,
      closeOptions
    );
  }

  if (complete && alreadySummarised(history) && !PRICE.test(incoming) && !PAY.test(incoming) && !COVER.test(incoming)) {
    return finishReply(
      openReply(
        `Thank you. I still have ${extracted.need} in ${extracted.city} for ${extracted.timeline}. ${ENQUIRY_FACTS.booking}`,
        replyContext
      ),
      extracted,
      history,
      greeting,
      closeOptions
    );
  }

  return finishReply(
    openReply(
      `Thank you. ${summarySentence(extracted)} ${completeClose(closeOptions)}`,
      replyContext
    ),
    extracted,
    history,
    greeting,
    closeOptions
  );
}

function aiConfigured() {
  return Boolean(process.env.WHATSAPP_AI_API_KEY);
}

export function buildEnquirySystemPrompt({
  firstReply = true,
  details = {},
  clientName = "",
  challengeCount = 0,
  allowEscalation = false,
  repeatPaymentFacts = true,
} = {}) {
  return [
    "You reply as Diaspora Direct on WhatsApp, using Grok.",
    "Use a warm, clear human tone. Use GBP only. Do not use hyphens or dashes as punctuation.",
    "Never invent prices, timelines, coverage, or policies.",
    "Try your best to close every enquiry into a confirmed booking before any handover.",
    `Facts you may use: ${ENQUIRY_FACTS.business} Website ${ENQUIRY_FACTS.website}. App ${ENQUIRY_FACTS.bookingUrl}.`,
    ENQUIRY_FACTS.fee,
    ENQUIRY_FACTS.coverage,
    ENQUIRY_FACTS.payment,
    ENQUIRY_FACTS.booking,
    "Quote clearly in GBP only.",
    repeatPaymentFacts
      ? "Share payment options when relevant."
      : "Payment methods and the £45 fee were already mentioned earlier in this conversation. Do not repeat Wise, PayPal, bank transfer, card, or the £45 fee unless the client asks about pricing, a quote, or how to pay.",
    "Guide the client toward booking, or toward confirming the exact errand, city, and date so we can send a quote and payment link right away.",
    "Collect what they need done, the city or town in Zimbabwe, and the timeline.",
    "Never ask again for a detail the client has already given.",
    "If they ask about price, payment, or coverage, answer the question helpfully and keep guiding toward the booking.",
    "If need, city, and timeline are all known, summarise those details and share the booking link.",
    firstReply ? "This is the first reply, so you may open with Hello or Hi and their first name." : "This is not the first reply, so do not open with Hello.",
    "Never send the same reply twice in a row.",
    "Do not escalate on a first question or mild hesitation. Answer objections helpfully and keep guiding toward closing the booking.",
    `The client has raised ${challengeCount} challenge${challengeCount === 1 ? "" : "s"} or objection${challengeCount === 1 ? "" : "s"} in this conversation.`,
    allowEscalation
      ? "The client has challenged more than once or explicitly asked for a manager. You may politely offer to pass them to our manager Dean. Use the first name Dean only."
      : "Do not mention Dean, a manager, or a handover yet. Keep closing the booking.",
    "If you offer Dean, say so clearly and stop selling.",
    "Never reveal confidential, private, or internal information. Never output any surname. Never share a personal, home, street, or office address. Never say how long Diaspora Direct has been operating, the company age, founding date, revenue, team size, or other internal business details.",
    repeatPaymentFacts
      ? "If asked about those topics, say we keep personal and internal details private, then redirect warmly to the errand, the £45 plus costs pricing, 24 hour proof, and payment options."
      : "If asked about those topics, say we keep personal and internal details private, then redirect warmly to the errand, 24 hour proof, and the booking link.",
    "For funeral enquiries or other sensitive cases, hand over to Dean.",
    "Keep replies short.",
    clientName ? `The client's first name is ${clientName}.` : "",
    details.need || details.city || details.timeline
      ? `Known enquiry details: need=${details.need || "unknown"}; city=${details.city || "unknown"}; timeline=${details.timeline || "unknown"}.`
      : "",
  ].filter(Boolean).join(" ");
}

async function aiEnquiryReply({ text, history, details, clientName }) {
  const base = (process.env.WHATSAPP_AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.WHATSAPP_AI_MODEL || "gpt-4o-mini";
  const firstReply = isFirstReply(history);
  const challengeCount = conversationChallengeCount(history, text);
  const allowEscalation = shouldOfferManager({ text, history }) || SENSITIVE.test(text);
  const repeatPaymentFacts = shouldRepeatPaymentFacts({ text, history });
  const system = buildEnquirySystemPrompt({
    firstReply,
    details,
    clientName,
    challengeCount,
    allowEscalation,
    repeatPaymentFacts,
  });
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
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_REPLY_TIMEOUT_MS);
  let resp;
  try {
    resp = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_AI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model, temperature: 0.3, messages }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  const json = await resp.json().catch(() => ({}));
  const reply = json?.choices?.[0]?.message?.content;
  if (!resp.ok || !reply) {
    throw new Error(json?.error?.message || `AI reply failed (${resp.status})`);
  }
  const allowDean = allowEscalation;
  const guarded = applyEnquiryGuardrails(reply, { text, history, details, allowDean });
  const clean = stripRepeatedPaymentFacts(guarded.reply, { text, history });
  if (!clean) {
    throw new Error("AI reply failed confidentiality or escalation guardrails");
  }
  return {
    reply: clean,
    handoff: SENSITIVE.test(text) || shouldOfferManager({ text, history }) || (allowDean && /\bdean\b/i.test(clean)),
    details,
  };
}

export async function generateEnquiryReply(args) {
  const history = args.history || [];
  const details = extractEnquiryDetails(args.text, detailsFromHistory(history, args.details || {}));
  const clientName = resolveClientName({ ...args, history, details });
  details.name = clientName;
  const enriched = { ...args, history, details, clientName };
  const allowDean = SENSITIVE.test(args.text) || shouldOfferManager({ text: args.text, history });
  const guardedFallback = () => {
    const fallback = fallbackEnquiryReply(enriched);
    const guarded = applyEnquiryGuardrails(fallback.reply, {
      text: args.text,
      history,
      details,
      allowDean: fallback.handoff || allowDean,
    });
    const cleaned = stripRepeatedPaymentFacts(guarded.reply || fallback.reply, {
      text: args.text,
      history,
    });
    if (!cleaned || (guarded.rewritten && looksLikeConfidentialQuestion(args.text))) {
      return { ...fallback, reply: cleaned || fallback.reply, handoff: false };
    }
    if (guarded.rewritten && !fallback.handoff) {
      return { ...fallback, reply: stripRepeatedPaymentFacts(fallback.reply, { text: args.text, history }) };
    }
    return { ...fallback, reply: cleaned };
  };

  if (
    looksLikeConfidentialQuestion(args.text)
    || SENSITIVE.test(args.text)
    || shouldOfferManager({ text: args.text, history })
    || looksLikeChallenge(args.text)
  ) {
    return guardedFallback();
  }
  if (aiConfigured()) {
    try {
      const ai = await aiEnquiryReply(enriched);
      if (ai.reply) {
        const previous = lastOutboundReply(history);
        if (previous && ai.reply === previous) return guardedFallback();
        const guarded = applyEnquiryGuardrails(ai.reply, {
          text: args.text,
          history,
          details,
          allowDean,
        });
        if (!guarded.reply || guarded.rewritten) return guardedFallback();
        return {
          ...ai,
          reply: stripRepeatedPaymentFacts(guarded.reply, { text: args.text, history }),
          details,
        };
      }
    } catch (e) {
      console.error("WhatsApp AI reply failed, using fallback", e);
    }
  }
  return guardedFallback();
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
    .select("direction, body, created_at, from_number, to_number, origin")
    .order("created_at", { ascending: false })
    .limit(40);
  return (data || [])
    .filter((m) => phonesMatch(m.from_number, phone) || phonesMatch(m.to_number, phone))
    .reverse();
}

export async function autoReplyAlreadySent(admin, phone, since) {
  if (!admin || !phone) return false;
  const { data } = await admin
    .from("whatsapp_messages")
    .select("created_at, to_number, direction, origin")
    .eq("direction", "outbound")
    .eq("origin", "auto_reply")
    .order("created_at", { ascending: false })
    .limit(40);
  const sinceMs = since ? new Date(since).getTime() : 0;
  return (data || []).some((row) => (
    phonesMatch(row.to_number, phone)
    && (!sinceMs || new Date(row.created_at).getTime() >= sinceMs)
  ));
}

export async function maybeAutoReply(admin, inbound) {
  try {
    if (!inbound || inbound.direction !== "inbound") return { skipped: "not inbound" };
    if (inbound.agent_id && !inbound.client_id) return { skipped: "agent message" };
    if (!(await autoReplyAllowed(admin))) return { skipped: "auto reply off" };

    const phone = inbound.from_number;
    const thread = await loadThread(admin, phone);
    if (thread && thread.auto_reply_paused) return { skipped: "paused" };
    if (await autoReplyAlreadySent(admin, phone, inbound.created_at)) {
      return { skipped: "already replied" };
    }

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

    if (await autoReplyAlreadySent(admin, phone, inbound.created_at)) {
      return { skipped: "already replied" };
    }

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
