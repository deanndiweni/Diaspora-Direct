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
  business: "Diaspora Direct is a paid UK errand and family welfare service. Families abroad pay us to run errands for their own relatives in Zimbabwe, including paying school fees on their behalf. We are not a charity, sponsor, donor, lender, or grant maker.",
  website: "diaspora-direct.com",
  app: "app.diaspora-direct.com",
  bookingUrl: "https://app.diaspora-direct.com",
  fee: "The standard fee is £45 plus any costs, including errand or item costs such as groceries, bills, pharmacy, deliveries, family welfare checks, and other errands.",
  coverage: "We cover all over Zimbabwe, including Harare, Bulawayo, Mutare, Gweru, Masvingo, and beyond, with photo or video proof delivered within 24 hours.",
  payment: "You can pay by Wise link, PayPal, bank transfer, or card.",
  booking: "You can book in the Diaspora Direct app at https://app.diaspora-direct.com, also on the App Store and Google Play.",
  handover: "Our manager Dean can take it from here and reply in this chat.",
  privacy: "We keep personal and internal details private.",
  teamShortly: "Someone from the Diaspora Direct team will respond shortly.",
  paidService: "Diaspora Direct is a paid service that helps families abroad support their own relatives in Zimbabwe, so we cannot fund, sponsor, or donate to requests ourselves.",
  teamWillRead: "The team will read your message.",
};

const SENSITIVE = /\b(funeral|burial|died|death|passed away|hospital|emergency|ambulance|lawyer|legal|court)\b/i;
const PRICE = /\b(price|cost|fee|how much|charge|quote)\b/i;
const PAY = /\b(pay|payment|paypal|wise|card|bank transfer|transfer)\b/i;
const COVER = /\b(cover|coverage|where do you|which cities|do you cover)\b/i;
const BOOK = /\b(book|booking|app store|google play|sign up|signup)\b/i;
const PUSHBACK = /\b((i have|i've|i already) (just )?(told|gave|given|said)|just told you|already (told|gave|given|said)|i told you|as i (said|mentioned)|like i said)\b/i;
const CHALLENGE = /\b(too expensive|too much|too costly|cheaper|discount|rip off|ripoff|not worth|waste of money|not sure|not convinced|don't trust|do not trust|scam|think about it|maybe later|not interested|no thanks|why should i|this is ridiculous|not helpful|you keep asking|stop asking|i don't want to book|i do not want to book|won't pay|will not pay|can't afford|cannot afford|still not happy|that is not good enough|that's not good enough)\b/i;
const MANAGER_REQUEST = /\b((speak|talk|chat) (to|with) (a |the )?(manager|supervisor)|((want|need|insist on) (a |the )?manager)|put me through|transfer me to (a |the )?manager|speak to dean|talk to dean|speak with dean)\b/i;
const CONFIDENTIAL = /\b(surname|last name|family name|dean'?s (full )?name|what is dean called|who is dean really|home address|street address|personal address|office address|your address|what(?:'s| is) your address|where do you live|where does dean live|dean'?s address|how long (have you|has (diaspora|the company|this company))|how long .{0,60}(operat|in business|been going|existed)|how old is (diaspora|the company)|when (were you|was (diaspora|the company)) (founded|started|established)|founding date|company age|years in business|how many (staff|employees|people work)|team size|revenue|turnover|annual profit)\b/i;
const DEAN_SURNAME_LEAK = /\bDean\s+[A-Z][a-z]{1,30}\b/;
const CONFIDENTIAL_LEAK = /\b(founded in|operating since|since 19\d{2}|since 20\d{2}|for \d+ years|years in business|team of \d+|\d+\s+[A-Za-z]+\s+(street|road|avenue|lane|close|drive))\b/i;
const ESCALATION_THRESHOLD = 2;
export const AI_REPLY_TIMEOUT_MS = 11000;
export const WHATSAPP_ALL_MESSAGES_EMAIL_COOLDOWN_MS = 30 * 60 * 1000;
export const WHATSAPP_ESCALATION_EMAIL_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const PAYMENT_OR_FEE_MENTION = /£\s*45|\b(wise|paypal|bank transfer|card)\b/i;
const AID_OR_FUNDING = /\b(donat(?:e|es|ed|ing|ion|ions)|donor|sponsor(?:s|ed|ing|ship)?|charit(?:y|ies|able)|grant(?:s)?|bursar(?:y|ies)|scholarship(?:s)?|orphan(?:s|age|ages)?|fundrais(?:e|es|ed|ing)|fee assistance|school support fund|hardship fund)\b/i;
const JOB_OR_PARTNERSHIP = /\b((?:need|looking for|request(?:ing)?|asking for|apply(?:ing)? for) (?:a |an )?(?:job|work|employment|vacancy|internship)|(?:are you|do you) hiring|job (?:opening|vacancy|application|opportunity)|work for (?:you|diaspora direct)|(?:can|could) i work (?:for|with) you|partnership|partner with|collaborat(?:e|ion))\b/i;
const LOAN_OR_FREE = /\b((?:can you|could you|please) (?:lend|loan)|(?:need|want) a loan|lend us|borrow money|for free|free of charge|free service)\b/i;
const FUNDING_ASK = /\b((?:can|could|will|would) you (?:please )?(?:fund|sponsor|donate)|(?:please )?(?:fund|sponsor) (?:us|our|the)|help us (?:pay|with|fund)|support (?:our|the) (?:school|children|orphans|pupils|students)|fee assistance)\b/i;
const SCHOOL_FEES = /\bschool fees?\b/i;
const FAMILY_RELATIVE = /\b(?:my|our) (?:own )?(?:mum|mom|mother|dad|father|son|daughter|niece|nephew|brother|sister|aunt|uncle|cousin|grandmother|grandma|grandfather|grandpa|gran|relative|relatives|family|child|children|kids|wife|husband|parents?)\b/i;
const GROUP_OR_SCHOOL_ASK = /\b(orphans?|committee|pupils?|students?|our school|the school|school children|school kids|\d+\s+(?:children|kids|orphans|pupils|students)|children across|kids across)\b/i;
const FUNDING_PROMISE = /\b(we (?:do|can|could|will|would) (?:help with school fees|fund|sponsor|donate)|how many (?:children|kids|orphans|pupils|students)|how much (?:do you need|would you need|are you hoping|is needed)|happy to (?:help|support|fund|sponsor) (?:with )?(?:the )?(?:fees|funding|school)|we offer (?:sponsorship|donations|funding|grants)|we (?:fund|sponsor|donate to))\b/i;
const AID_PROBING = /\b(how many (?:children|kids|orphans|pupils|students)|how much (?:do you need|would you need|are you hoping|is needed)|which school|what(?:'s| is) the (?:total|amount)|roughly how many)\b/i;
const FIRST_PERSON_ECHO = /\b(?:i need|i want|i would like|i am looking|i'm looking|my niece|my nephew|my mum|my mom|my mother|my dad|my father|my son|my daughter|my brother|my sister|my aunt|my uncle|my cousin|my grandmother|my grandma|my grandfather|my grandpa|my gran|my relative|my family|my child|my children|my kids|my wife|my husband|noted you to|have you to)\b/i;
const NEED_TOPICS = [
  [/\bschool fees?\b/i, "school fees"],
  [/\bgrocer(?:y|ies)\b/i, "groceries"],
  [/\bwelfare(?: check| visit)?\b/i, "a welfare check"],
  [/\b(?:zesa|bills?)\b/i, "bills"],
  [/\bpharmac(?:y|ies)\b/i, "pharmacy"],
  [/\bdeliver(?:y|ies)\b/i, "a delivery"],
  [/\b(?:property|home|stand) check\b/i, "a property check"],
  [/\bdocuments?\b/i, "documents"],
  [/\bshopping\b/i, "shopping"],
];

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
  "ok", "okay", "okayy", "alright", "allright", "sure", "yes", "yeah", "yep",
  "yup", "no", "nah", "nope", "cool", "great", "right", "noted", "received",
  "understood", "perfect", "lovely", "brilliant", "cheers", "morning",
  "afternoon", "evening", "there",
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

export function whatsappEmailAllMessagesEnabled() {
  return process.env.TELNYX_WHATSAPP_EMAIL_ALL_MESSAGES === "true";
}

export function looksLikeSensitiveHandoff(text) {
  return SENSITIVE.test(String(text || ""));
}

export function conversationNeedsHandoff({ text, history = [] } = {}) {
  return looksLikeSensitiveHandoff(text) || shouldOfferManager({ text, history });
}

function emailCooldownElapsed(lastEmailAt, cooldownMs, now) {
  if (!lastEmailAt) return true;
  const last = new Date(lastEmailAt).getTime();
  if (!Number.isFinite(last)) return true;
  return now - last >= cooldownMs;
}

export function shouldSendWhatsAppAdminEmail({
  allMessages = false,
  escalation = false,
  lastEmailAt = null,
  lastEscalationEmailAt = null,
  now = Date.now(),
} = {}) {
  if (escalation) {
    return emailCooldownElapsed(lastEscalationEmailAt, WHATSAPP_ESCALATION_EMAIL_COOLDOWN_MS, now);
  }
  if (!allMessages) return false;
  return emailCooldownElapsed(lastEmailAt, WHATSAPP_ALL_MESSAGES_EMAIL_COOLDOWN_MS, now);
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

export function usableGreetingName(value) {
  const raw = firstName(value).replace(/[^A-Za-z'-]/g, "");
  if (!raw || raw.length < 2) return "";
  const lower = raw.toLowerCase();
  if (NAME_STOPWORDS.has(lower)) return "";
  if (CITY_NAMES.includes(lower)) return "";
  if (!/^[A-Za-z][A-Za-z'-]{1,30}$/.test(raw)) return "";
  return titleCase(raw);
}

function tidyPhrase(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/^[,.\s]+|[,.\s]+$/g, "")
    .trim();
}

export function extractClientName(text, previous = "") {
  if (previous) return usableGreetingName(previous);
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
    const name = usableGreetingName(match[1]);
    if (name) return name;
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

export function looksLikeFamilyPaidErrand(text) {
  const raw = String(text || "");
  return FAMILY_RELATIVE.test(raw) && !AID_OR_FUNDING.test(raw) && !FUNDING_ASK.test(raw);
}

export function looksLikeAidOrFundingRequest(text) {
  const raw = String(text || "");
  if (!raw) return false;
  if (AID_OR_FUNDING.test(raw) || JOB_OR_PARTNERSHIP.test(raw) || LOAN_OR_FREE.test(raw) || FUNDING_ASK.test(raw)) {
    return true;
  }
  if (SCHOOL_FEES.test(raw) && !looksLikeFamilyPaidErrand(raw) && GROUP_OR_SCHOOL_ASK.test(raw)) {
    return true;
  }
  if (
    SCHOOL_FEES.test(raw)
    && !looksLikeFamilyPaidErrand(raw)
    && /\b(help|support|assist|need|request)\b/i.test(raw)
    && /\b(we|us|our|children|kids|orphans?)\b/i.test(raw)
  ) {
    return true;
  }
  return false;
}

export function conversationLooksLikeAidRequest(history = [], text = "") {
  if (looksLikeFamilyPaidErrand(text) && !looksLikeAidOrFundingRequest(text)) return false;
  if (looksLikeAidOrFundingRequest(text)) return true;
  return inboundBodies(history, "").some((body) => looksLikeAidOrFundingRequest(body));
}

function looksLikeFundingLeak(reply, { aidRequest = false } = {}) {
  const text = String(reply || "");
  if (FUNDING_PROMISE.test(text)) return true;
  if (aidRequest && (AID_PROBING.test(text) || /\bwe (?:can|could|do) help\b/i.test(text))) return true;
  return false;
}

function greetingUsesUnsafeName(reply, allowedName = "") {
  const match = String(reply || "").trim().match(/^(?:hi|hello|hey)\s+([A-Za-z][A-Za-z'-]{1,30})\b/i);
  if (!match) return false;
  const used = usableGreetingName(match[1]);
  if (!used) return true;
  if (allowedName && used.toLowerCase() !== String(allowedName).toLowerCase()) return false;
  return false;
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

export function asksAboutPriceOrQuote(text) {
  const raw = String(text || "");
  return PRICE.test(raw) || /\bquote\b/i.test(raw);
}

export function asksAboutPayment(text) {
  return PAY.test(String(text || ""));
}

export function asksAboutBooking(text) {
  return BOOK.test(String(text || ""));
}

export function asksAboutPriceQuoteOrPayment(text) {
  return asksAboutPriceOrQuote(text) || asksAboutPayment(text);
}

export function historyMentionsPaymentOrFee(history = []) {
  return (history || []).some((message) => (
    message?.direction === "outbound" && PAYMENT_OR_FEE_MENTION.test(String(message.body || ""))
  ));
}

export function shouldRepeatPaymentFacts({ text } = {}) {
  return asksAboutPriceQuoteOrPayment(text);
}

export function stripRepeatedPaymentFacts(reply, { text } = {}) {
  let clean = sanitizeWhatsAppCopy(reply);
  if (!clean) return clean;
  if (!asksAboutPayment(text)) {
    clean = clean
      .replace(ENQUIRY_FACTS.payment, "")
      .replace(/You can pay by Wise link, PayPal, bank transfer, or card\.?/gi, "");
  }
  if (!asksAboutPriceOrQuote(text)) {
    clean = clean
      .replace(ENQUIRY_FACTS.fee, "")
      .replace(/The standard fee is £45 plus any costs[^.]*\./gi, "");
  }
  if (!asksAboutBooking(text)) {
    clean = clean
      .replace(ENQUIRY_FACTS.booking, "")
      .replace(/You can book[^.]*\./gi, "")
      .replace(/https?:\/\/app\.diaspora-direct\.com\/?/gi, "");
  }
  return sanitizeWhatsAppCopy(clean);
}

function looksLikeQuestionOnly(text) {
  const raw = String(text || "").trim();
  if (!raw) return true;
  if (PRICE.test(raw) || PAY.test(raw) || COVER.test(raw) || BOOK.test(raw)) return true;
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
  if (!details.need) missing.push("what you need help with");
  if (!details.city) missing.push("which city or town in Zimbabwe");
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
    message?.direction === "outbound" && /I have noted|the team can pick this up/i.test(String(message.body || ""))
  ));
}

function alreadySaidTeamWillRespond(history) {
  return (history || []).some((message) => (
    message?.direction === "outbound" && /will respond shortly/i.test(String(message.body || ""))
  ));
}

function resolveClientName({ clientName, text, history, details }) {
  return usableGreetingName(extractClientName(text, ""))
    || usableGreetingName(details?.name)
    || usableGreetingName(clientName)
    || usableGreetingName(detailsFromHistory(history, {}).name)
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

export function looksLikeFirstPersonEcho(reply) {
  return FIRST_PERSON_ECHO.test(String(reply || ""));
}

function safeNeedTopic(need) {
  const raw = String(need || "");
  for (const [pattern, label] of NEED_TOPICS) {
    if (pattern.test(raw)) return label;
  }
  return "";
}

function requestPhrase(details) {
  const topic = safeNeedTopic(details?.need);
  if (topic) return `your request about ${topic}`;
  if (details?.need) return "your request";
  return "";
}

function summarySentence(details) {
  const request = requestPhrase(details);
  if (request && details.city && details.timeline) {
    return `I have noted ${request} in ${details.city} for ${details.timeline}.`;
  }
  if (request && details.city) {
    return `I have noted ${request} in ${details.city}.`;
  }
  if (request) return `I have noted ${request}.`;
  if (details.city) return `I have noted ${details.city}.`;
  return "";
}

function stillNotedSentence(details) {
  const request = requestPhrase(details) || "your request";
  if (details.city && details.timeline) {
    return `I still have ${request} in ${details.city} for ${details.timeline}.`;
  }
  if (details.city) return `I still have ${request} in ${details.city}.`;
  return `I still have ${request}.`;
}

function genericNotedReply() {
  return "Thanks, I have noted your request and the team will pick it up with you here.";
}

function missingPrompt(missing) {
  if (!missing.length) return "";
  return `If you like, you can tell me ${joinList(missing)}.`;
}

function acknowledgementLead(history, firstReply) {
  if (!firstReply || alreadySaidTeamWillRespond(history)) return "";
  return `Thank you for messaging Diaspora Direct. ${ENQUIRY_FACTS.teamShortly}`;
}

function askedFacts(text) {
  return [
    asksAboutPriceOrQuote(text) ? `${ENQUIRY_FACTS.fee} We confirm the final cost before any work begins.` : "",
    asksAboutPayment(text) ? ENQUIRY_FACTS.payment : "",
    COVER.test(String(text || "")) ? ENQUIRY_FACTS.coverage : "",
    asksAboutBooking(text) ? ENQUIRY_FACTS.booking : "",
  ].filter(Boolean).join(" ");
}

function confidentialDeflection({ name, firstReply, greeting, history }) {
  const lead = acknowledgementLead(history, firstReply);
  const body = [lead, ENQUIRY_FACTS.privacy, ENQUIRY_FACTS.business, "How can we help with something in Zimbabwe?"].filter(Boolean).join(" ");
  return {
    reply: sanitizeWhatsAppCopy(firstReply
      ? openReply(body, { firstName: name, firstReply })
      : `${greeting}${body}`),
    handoff: false,
    details: null,
  };
}

function aidRequestKind(text) {
  const raw = String(text || "");
  if (JOB_OR_PARTNERSHIP.test(raw)) return "job";
  if (LOAN_OR_FREE.test(raw)) return "loan";
  return "funding";
}

function aidRequestExplanation(kind) {
  if (kind === "job") {
    return "Diaspora Direct is a paid service that helps families abroad support their own relatives in Zimbabwe, so we cannot offer jobs, partnerships, or other commitments through this chat.";
  }
  if (kind === "loan") {
    return "Diaspora Direct is a paid service that helps families abroad support their own relatives in Zimbabwe, so we cannot lend money, offer free services, or fund requests ourselves.";
  }
  return ENQUIRY_FACTS.paidService;
}

export function aidRequestReply({ text = "", history = [], name = "", firstReply = true } = {}) {
  const lead = acknowledgementLead(history, firstReply);
  const greeting = firstReply ? "" : (name ? `${name}, ` : "");
  const thanks = lead || (name && !firstReply ? "" : "Thank you for writing to Diaspora Direct.");
  const body = [thanks, aidRequestExplanation(aidRequestKind(text)), ENQUIRY_FACTS.teamWillRead]
    .filter(Boolean)
    .join(" ");
  return {
    reply: sanitizeWhatsAppCopy(firstReply
      ? openReply(body, { firstName: name, firstReply })
      : `${greeting}${body}`),
    handoff: false,
    details: null,
  };
}

function managerOfferReply(details, greeting, { firstName: name, firstReply }) {
  const known = summarySentence(details);
  const body = `I understand.${known ? ` ${known}` : ""} I can pass you to our manager Dean, who will reply here shortly.`;
  return {
    reply: sanitizeWhatsAppCopy(firstReply
      ? openReply(body, { firstName: name, firstReply })
      : `${greeting}${body}`),
    handoff: true,
    details,
  };
}

function objectionReply(details, greeting, { firstName: name, firstReply }, { apologise = false } = {}) {
  const known = summarySentence(details);
  const sorry = apologise ? "I am sorry about that." : "I understand.";
  const body = `${sorry}${known ? ` ${known}` : ""} I am here if you would like to share a little more, and the team can continue with you in this chat.`.replace(/\s+/g, " ").trim();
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
  const firstReply = isFirstReply(history);
  const name = usableGreetingName(details.name) || "";
  if (looksLikeConfidentialQuestion(text) || hasConfidentialLeak(clean)) {
    const greeting = firstReply ? "" : (name ? `${name}, ` : "");
    const safe = confidentialDeflection({
      name,
      firstReply,
      greeting,
      history,
    });
    return { reply: safe.reply, rewritten: true, handoff: false };
  }
  const aidRequest = conversationLooksLikeAidRequest(history, text);
  if (aidRequest || looksLikeFundingLeak(clean, { aidRequest })) {
    const safe = aidRequestReply({ text, history, name, firstReply });
    if (clean === safe.reply) {
      return { reply: clean, rewritten: false, handoff: false };
    }
    return { reply: safe.reply, rewritten: true, handoff: false };
  }
  if (greetingUsesUnsafeName(clean, name)) {
    const rewritten = sanitizeWhatsAppCopy(clean.replace(/^(?:hi|hello|hey)\s+[A-Za-z][A-Za-z'-]{1,30}\b[,!]?\s*/i, "Hello, "));
    return { reply: rewritten, rewritten: true, handoff: false };
  }
  if (looksLikeFirstPersonEcho(clean)) {
    const safe = fallbackEnquiryReply({
      text,
      history,
      details,
      clientName: name,
    });
    const rewritten = looksLikeFirstPersonEcho(safe.reply)
      ? sanitizeWhatsAppCopy(genericNotedReply())
      : safe.reply;
    return { reply: rewritten, rewritten: true, handoff: false };
  }
  if (!allowDean && /\bdean\b/i.test(clean)) {
    return { reply: "", rewritten: true, handoff: false };
  }
  return { reply: clean, rewritten: false, handoff: allowDean && /\bdean\b/i.test(clean) };
}

function finishReply(reply, details, history, greeting) {
  let clean = sanitizeWhatsAppCopy(reply);
  if (looksLikeFirstPersonEcho(clean)) {
    clean = sanitizeWhatsAppCopy(
      [summarySentence(details) || genericNotedReply(), "The team can pick this up with you here."].filter(Boolean).join(" ")
    );
  }
  const previous = lastOutboundReply(history);
  if (previous && clean === previous) {
    const variant = sanitizeWhatsAppCopy(
      `${greeting}I am still here if you would like to share a little more about what you need.`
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
  const replyContext = { firstName: name, firstReply };
  const lead = acknowledgementLead(history, firstReply);
  const facts = askedFacts(incoming);

  if (looksLikeConfidentialQuestion(incoming)) {
    const safe = confidentialDeflection({ name, firstReply, greeting, history });
    return { ...safe, details: extracted };
  }

  if (conversationLooksLikeAidRequest(history, incoming)) {
    const safe = aidRequestReply({ text: incoming, history, name, firstReply });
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
    return managerOfferReply(extracted, greeting, replyContext);
  }

  if (looksLikeChallenge(incoming)) {
    return objectionReply(extracted, greeting, replyContext, {
      apologise: looksLikePushback(incoming),
    });
  }

  if (PRICE.test(incoming) || PAY.test(incoming) || COVER.test(incoming) || BOOK.test(incoming)) {
    const payNote = PAY.test(incoming) ? " If you already have a payment reference, send it here and we will match it." : "";
    const follow = complete
      ? `${summarySentence(extracted)} The team can pick this up with you here.`
      : missingPrompt(missing);
    return finishReply(
      openReply([lead, facts + payNote, follow].filter(Boolean).join(" "), replyContext),
      extracted,
      history,
      greeting
    );
  }

  if (missing.length) {
    const intro = lead || (name ? `Thank you ${name}.` : "Thank you.");
    return finishReply(
      openReply(`${intro} ${missingPrompt(missing)}`, replyContext),
      extracted,
      history,
      greeting
    );
  }

  if (complete && alreadySummarised(history)) {
    return finishReply(
      openReply(
        `Thank you. ${stillNotedSentence(extracted)} The team can continue from here whenever you are ready.`,
        replyContext
      ),
      extracted,
      history,
      greeting
    );
  }

  return finishReply(
    openReply(
      [lead || "Thank you.", summarySentence(extracted), "The team can pick this up with you here."].filter(Boolean).join(" "),
      replyContext
    ),
    extracted,
    history,
    greeting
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
  askedAboutPrice = false,
  askedAboutPayment = false,
  askedAboutBooking = false,
} = {}) {
  return [
    "You reply as Diaspora Direct on WhatsApp, using Grok.",
    "Use a warm, clear human tone. Use warm UK English. Use GBP only. Do not use hyphens or dashes as punctuation.",
    "Never invent prices, timelines, coverage, availability, or policies.",
    "Never quote prices beyond the published £45 plus any costs. Never confirm timelines or availability as guaranteed.",
    "Do not sell, push for a booking or payment, or try to close the enquiry.",
    "Warmly acknowledge the sender and keep a simple, helpful, natural dialogue.",
    firstReply
      ? "This is the first reply, so you may open with Hello or Hi. Mention that someone from the Diaspora Direct team will respond shortly."
      : "This is not the first reply, so do not open with Hello. Do not repeat that someone will respond shortly.",
    "Only greet someone by a first name when it is clearly their name. Never greet them as Okay, Ok, or any other acknowledgement.",
    `Facts you may use: ${ENQUIRY_FACTS.business} Website ${ENQUIRY_FACTS.website}. App ${ENQUIRY_FACTS.bookingUrl}.`,
    "Paying school fees is only a paid errand when a family abroad asks us to pay for their own relative. Never imply that Diaspora Direct funds, sponsors, or donates school fees.",
    "Never promise, imply, or offer funding, sponsorship, donations, loans, free services, discounts, jobs, partnerships, or any commitment on Diaspora Direct's behalf.",
    "Never say we can help with that in reply to a request for money, aid, sponsorship, charity, fee assistance, or a job.",
    "If they ask for a donation, sponsorship, charity help, fee assistance, school fees for a school or group, a job, or a partnership, thank them kindly, explain briefly that Diaspora Direct is a paid service that helps families abroad support their own relatives, so it cannot fund requests itself, and say the team will read their message. Do not ask how many children, how much is needed, or other probing questions that suggest support is coming.",
    ENQUIRY_FACTS.coverage,
    askedAboutPrice
      ? `${ENQUIRY_FACTS.fee} Quote clearly in GBP only because they asked about pricing.`
      : "Do not mention the £45 fee, a quote, or pricing unless they ask about price, cost, fee, or a quote.",
    askedAboutPayment
      ? `${ENQUIRY_FACTS.payment} Share payment methods only because they asked how to pay.`
      : "Do not mention Wise, PayPal, bank transfer, card, payment links, or payment methods unless they ask how to pay.",
    askedAboutBooking
      ? ENQUIRY_FACTS.booking
      : "Do not share the booking link or invite them to book unless they ask how to book.",
    "You may gather helpful context such as what they need and where in Zimbabwe, in a relaxed conversational way, unless the message is a request for funding, aid, charity, or a job.",
    "Never ask again for a detail the client has already given.",
    "If they ask about price, payment, coverage, or booking, answer the question helpfully without pushing the next sale step.",
    "If they have shared what they need or where in Zimbabwe, acknowledge it naturally.",
    "Never repeat the client's first person wording. Do not echo phrases such as I need, my niece, or you to. Paraphrase as your request, for example your request about school fees in Harare. If you cannot paraphrase safely, say you have noted their request.",
    "Never send the same reply twice in a row.",
    "Do not escalate on a first question or mild hesitation. Answer calmly and keep the conversation going.",
    `The client has raised ${challengeCount} challenge${challengeCount === 1 ? "" : "s"} or objection${challengeCount === 1 ? "" : "s"} in this conversation.`,
    allowEscalation
      ? "The client has challenged more than once or explicitly asked for a manager. You may politely offer to pass them to our manager Dean. Use the first name Dean only."
      : "Do not mention Dean, a manager, or a handover yet.",
    "If you offer Dean, say so clearly and stop the sales conversation.",
    "Never reveal confidential, private, or internal information. Never share staff personal numbers. Never output any surname. Never share a personal, home, street, or office address. Never say how long Diaspora Direct has been operating, the company age, founding date, revenue, team size, or other internal business details.",
    "If asked about those topics, say we keep personal and internal details private, then redirect warmly to how Diaspora Direct can help in Zimbabwe.",
    "For funeral enquiries or other sensitive cases, hand over to Dean.",
    "Keep replies short.",
    clientName ? `The client's first name is ${clientName}. You may greet them with that name.` : "No clear client first name is known, so do not invent or guess a name.",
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
  const system = buildEnquirySystemPrompt({
    firstReply,
    details,
    clientName,
    challengeCount,
    allowEscalation,
    askedAboutPrice: asksAboutPriceOrQuote(text),
    askedAboutPayment: asksAboutPayment(text),
    askedAboutBooking: asksAboutBooking(text),
  });
  const messages = [
    { role: "system", content: system },
    ...history.slice(-12).map((m) => ({
      role: m.direction === "inbound" ? "user" : "assistant",
      content: String(m.body || "").slice(0, 500),
    })),
    { role: "user", content: String(text || "").slice(0, 1000) },
  ];
  if (clientName) messages.splice(1, 0, { role: "system", content: `The client's first name is ${clientName}. Only use this name if it is clearly their name.` });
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
  if (!clean || guarded.rewritten) {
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
    || conversationLooksLikeAidRequest(history, args.text)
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
