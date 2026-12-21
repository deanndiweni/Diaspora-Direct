import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  orderUpdateCopy,
  phonesMatch,
  toE164,
  verifyTelnyxSignature,
  whatsappConfigured,
  paymentRefFromText,
  sendWhatsAppText,
  sendWhatsAppTemplate,
  messagingProfileId,
} from "../api/_lib/telnyx.js";
import {
  autoReplyEnvEnabled,
  fallbackEnquiryReply,
  sanitizeWhatsAppCopy,
  extractEnquiryDetails,
  extractTimeline,
  extractClientName,
  generateEnquiryReply,
  buildEnquirySystemPrompt,
  looksLikeConfidentialQuestion,
  conversationChallengeCount,
  applyEnquiryGuardrails,
} from "../api/_lib/whatsapp-enquiry.js";
import {
  followupCopy,
  followupsEnvEnabled,
  preferredChannel,
} from "../api/_lib/contact.js";
import { emailConfigured } from "../api/_lib/email.js";
import { cronAuthorized, isFollowupCronRequest, requestAction } from "../api/_lib/followups.js";
import { readdirSync } from "node:fs";

const originalEnv = { ...process.env };

beforeEach(() => {
  process.env = { ...originalEnv };
  delete process.env.TELNYX_WHATSAPP_ENABLED;
  delete process.env.TELNYX_API_KEY;
  delete process.env.TELNYX_WHATSAPP_NUMBER;
  delete process.env.TELNYX_MESSAGING_PROFILE_ID;
  delete process.env.TELNYX_WHATSAPP_AUTO_REPLY_ENABLED;
  delete process.env.TELNYX_WHATSAPP_FOLLOWUPS_ENABLED;
  delete process.env.RESEND_API_KEY;
  delete process.env.WHATSAPP_AI_API_KEY;
});

afterEach(() => {
  process.env = { ...originalEnv };
});

function sign(rawBody, privateKey, timestamp) {
  const signature = crypto.sign(null, Buffer.from(`${timestamp}|${rawBody}`), privateKey);
  return signature.toString("base64");
}

describe("Telnyx WhatsApp helpers", () => {
  it("does not send unless WhatsApp is explicitly enabled and configured", () => {
    assert.equal(whatsappConfigured(), false);
    process.env.TELNYX_API_KEY = "test-key";
    process.env.TELNYX_WHATSAPP_NUMBER = "+447778392915";
    assert.equal(whatsappConfigured(), false);
    process.env.TELNYX_WHATSAPP_ENABLED = "true";
    assert.equal(whatsappConfigured(), true);
  });

  it("keeps automatic enquiry replies off by default", () => {
    assert.equal(autoReplyEnvEnabled(), false);
    process.env.TELNYX_WHATSAPP_AUTO_REPLY_ENABLED = "true";
    assert.equal(autoReplyEnvEnabled(), true);
  });

  it("normalises UK numbers and matches stored local numbers", () => {
    assert.equal(toE164("07778392915"), "+447778392915");
    assert.equal(phonesMatch("+44 7778 392915", "07778392915"), true);
    assert.equal(phonesMatch("+447700900123", "+447700900999"), false);
  });

  it("reads a Diaspora Direct payment reference from a message", () => {
    assert.equal(paymentRefFromText("Photos for job dd-a1b2c3 please"), "DD-A1B2C3");
  });

  it("writes warm GBP order updates without dash punctuation", () => {
    const text = orderUpdateCopy("paid", { title: "Welfare visit", payment_ref: "DD-A1B2C3", fee: 45 }, "Sarah Jones");
    assert.match(text, /£45\.00/);
    assert.match(text, /Sarah/);
    assert.equal(/[–—]| - /.test(text), false);
  });

  it("includes a trimmed messaging profile id on coexistence WhatsApp sends", async () => {
    process.env.TELNYX_WHATSAPP_ENABLED = "true";
    process.env.TELNYX_API_KEY = "test-key";
    process.env.TELNYX_WHATSAPP_NUMBER = "+447778392915";
    process.env.TELNYX_MESSAGING_PROFILE_ID = "  profile-abc  ";
    assert.equal(messagingProfileId(), "profile-abc");

    const calls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      calls.push({ url, body: JSON.parse(opts.body) });
      return { ok: true, json: async () => ({ data: { id: "msg-1" } }) };
    };
    try {
      await sendWhatsAppText({ to: "+447426097793", text: "Hello" });
      await sendWhatsAppTemplate({ to: "+447426097793", name: "order_update" });
    } finally {
      globalThis.fetch = originalFetch;
    }

    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://api.telnyx.com/v2/messages/whatsapp");
    assert.equal(calls[0].body.messaging_profile_id, "profile-abc");
    assert.equal(calls[0].body.from, "+447778392915");
    assert.equal(calls[1].body.messaging_profile_id, "profile-abc");
    assert.equal(calls[1].body.whatsapp_message.type, "template");
  });

  it("omits messaging_profile_id when the profile env var is empty", async () => {
    process.env.TELNYX_WHATSAPP_ENABLED = "true";
    process.env.TELNYX_API_KEY = "test-key";
    process.env.TELNYX_WHATSAPP_NUMBER = "+447778392915";
    process.env.TELNYX_MESSAGING_PROFILE_ID = "   ";
    assert.equal(messagingProfileId(), "");

    const calls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      calls.push(JSON.parse(opts.body));
      return { ok: true, json: async () => ({ data: { id: "msg-2" } }) };
    };
    try {
      await sendWhatsAppText({ to: "+447426097793", text: "Hello" });
    } finally {
      globalThis.fetch = originalFetch;
    }

    assert.equal(Object.prototype.hasOwnProperty.call(calls[0], "messaging_profile_id"), false);
  });

  it("verifies a valid Telnyx Ed25519 signature and rejects a bad one", () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    const rawPub = publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("base64");
    const rawBody = JSON.stringify({ data: { event_type: "message.received" } });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const headers = {
      "telnyx-signature-ed25519": sign(rawBody, privateKey, timestamp),
      "telnyx-timestamp": timestamp,
    };
    assert.equal(verifyTelnyxSignature({ rawBody, headers, publicKey: rawPub }).ok, true);
    assert.equal(verifyTelnyxSignature({ rawBody: rawBody + " ", headers, publicKey: rawPub }).ok, false);
    assert.equal(verifyTelnyxSignature({ rawBody, headers, publicKey: "" }).status, 503);
  });
});

describe("WhatsApp enquiry replies", () => {
  it("grounds fallback replies in the verified Diaspora Direct facts", () => {
    const price = fallbackEnquiryReply({ text: "How much do you charge?", history: [], details: {} });
    assert.match(price.reply, /£45/);
    assert.match(price.reply, /plus any costs/);
    const cover = fallbackEnquiryReply({ text: "Where do you cover?", history: [], details: {} });
    assert.match(cover.reply, /all over Zimbabwe/);
    assert.match(cover.reply, /24 hours/);
    const pay = fallbackEnquiryReply({ text: "How can I pay?", history: [], details: {} });
    assert.match(pay.reply, /Wise link/);
    assert.match(pay.reply, /PayPal/);
    assert.match(pay.reply, /bank transfer/);
    assert.match(pay.reply, /card/);
  });

  it("hands funeral and urgent enquiries to Dean", () => {
    const funeral = fallbackEnquiryReply({ text: "I need help with a funeral in Harare", history: [], details: {} });
    assert.equal(funeral.handoff, true);
    assert.match(funeral.reply, /Dean/);
  });

  it("collects the missing errand details", () => {
    const details = extractEnquiryDetails("Please check on my mum in Bulawayo tomorrow");
    assert.equal(details.city, "Bulawayo");
    assert.equal(details.timeline, "tomorrow");
    const reply = fallbackEnquiryReply({ text: "Hello", history: [{ direction: "inbound" }], details: {} });
    assert.match(reply.reply, /what you need done/);
    assert.match(reply.reply, /city or town/);
    assert.match(reply.reply, /timeline/);
  });

  it("strips dash punctuation from generated copy", () => {
    assert.equal(sanitizeWhatsAppCopy("Hello — we can help - today"), "Hello we can help, today");
  });

  it("extracts real dates, months, and relative timelines", () => {
    const samples = [
      ["15th Jan 2027", /15th Jan 2027/i],
      ["15 January 2027", /15 January 2027/i],
      ["Jan 15", /Jan 15/i],
      ["January 15th 2027", /January 15th 2027/i],
      ["15/01/2027", /15\/01\/2027/],
      ["15-01-2027", /15-01-2027/],
      ["2027-01-15", /2027-01-15/],
      ["in January", /January/i],
      ["by March", /March/i],
      ["this December", /December/i],
      ["today", /today/i],
      ["tomorrow", /tomorrow/i],
      ["this week", /this week/i],
      ["next week", /next week/i],
      ["next month", /next month/i],
      ["in 2 days", /in 2 days/i],
      ["by Friday", /Friday/i],
      ["ASAP", /ASAP/i],
      ["urgent", /urgent/i],
      ["no rush", /no rush/i],
      ["flexible", /flexible/i],
      ["for the 15th Jan 2027", /15th Jan 2027/i],
      ["timeline is 15 January 2027", /15 January 2027/i],
      ["on the 15th", /15th/i],
    ];
    for (const [text, pattern] of samples) {
      assert.match(extractTimeline(text), pattern, text);
      assert.match(extractEnquiryDetails(text).timeline, pattern, text);
    }
  });

  it("reads a first name from a WhatsApp introduction", () => {
    assert.equal(extractClientName("Hi my name is Brian. I need an errand to for groceries"), "Brian");
    assert.equal(extractClientName("I'm Brian"), "Brian");
    assert.equal(extractClientName("I am in Mutare"), "");
  });

  it("replays the Brian grocery transcript without looping or re-asking", async () => {
    const turns = [];
    let details = {};
    const history = [];
    const messages = [
      "Hi my name is Brian. I need an errand to for groceries",
      "It is in Mutare. I need it for the 15th Jan 2027. How much is it",
      "Hi, I have just told you the city is Mutare and timeline is 15 January 2027",
      "I have told you the timeline",
    ];

    for (const text of messages) {
      history.push({ direction: "inbound", body: text });
      const result = await generateEnquiryReply({
        text,
        history: [...history],
        details,
        clientName: details.name || "",
      });
      details = result.details;
      turns.push(result);
      history.push({ direction: "outbound", body: result.reply });
      if (result.handoff) break;
    }

    assert.equal(turns.length, 4);
    assert.match(turns[0].reply, /Hi Brian/);
    assert.match(turns[0].reply, /city or town in Zimbabwe and your timeline/);
    assert.equal(/what you need done/.test(turns[0].reply), false);
    assert.equal(turns[0].details.need.includes("grocer"), true);
    assert.equal(/^Hello\b/.test(turns[1].reply), false);
    assert.match(turns[1].reply, /£45/);
    assert.match(turns[1].reply, /plus any costs/);
    assert.match(turns[1].reply, /Mutare/);
    assert.match(turns[1].reply, /15th Jan 2027/);
    assert.match(turns[1].reply, /app\.diaspora-direct\.com/);
    assert.equal(/please tell me/i.test(turns[1].reply), false);
    assert.equal(turns[1].details.city, "Mutare");
    assert.match(turns[1].details.timeline, /15th Jan 2027/);
    assert.equal(turns[1].details.need.includes("grocer"), true);
    assert.equal(turns[2].handoff, false);
    assert.match(turns[2].reply, /sorry/i);
    assert.match(turns[2].reply, /Mutare/);
    assert.equal(/\bDean\b/.test(turns[2].reply), false);
    assert.equal(/please tell me/i.test(turns[2].reply), false);
    assert.equal(turns[3].handoff, true);
    assert.match(turns[3].reply, /Dean/);
    assert.equal(turns[0].reply === turns[1].reply, false);
    assert.equal(turns[1].reply === turns[2].reply, false);
    for (const turn of turns) {
      assert.equal(/[–—]| - /.test(turn.reply), false);
      assert.equal(/Hello, The/.test(turn.reply), false);
    }
  });

  it("keeps closing after a first reminder that details were already given", async () => {
    const history = [
      { direction: "inbound", body: "Hi my name is Brian. I need an errand to for groceries" },
      { direction: "outbound", body: "Hi Brian, thank you. Please tell me the city or town in Zimbabwe and your timeline." },
      { direction: "inbound", body: "I have told you the timeline" },
    ];
    const result = await generateEnquiryReply({
      text: "I have told you the timeline",
      history,
      details: { need: "an errand for groceries", city: "Mutare", timeline: "15 January 2027", name: "Brian" },
      clientName: "Brian",
    });
    assert.equal(result.handoff, false);
    assert.match(result.reply, /sorry/i);
    assert.match(result.reply, /Mutare/);
    assert.match(result.reply, /15 January 2027/);
    assert.equal(/\bDean\b/.test(result.reply), false);
    assert.equal(/^Hello\b/.test(result.reply), false);
  });

  it("does not re-ask after the booking summary has already been sent", async () => {
    const history = [
      { direction: "inbound", body: "I need groceries" },
      { direction: "outbound", body: "Hi, thank you. Please tell me the city or town in Zimbabwe and your timeline." },
      { direction: "inbound", body: "Mutare on 15 January 2027" },
      { direction: "outbound", body: "Thank you. I have noted groceries in Mutare for 15 January 2027. You can book this in the Diaspora Direct app at app.diaspora-direct.com." },
      { direction: "inbound", body: "Thanks" },
    ];
    const result = await generateEnquiryReply({
      text: "Thanks",
      history,
      details: { need: "groceries", city: "Mutare", timeline: "15 January 2027" },
    });
    assert.equal(result.handoff, false);
    assert.equal(/please tell me/i.test(result.reply), false);
    assert.match(result.reply, /app\.diaspora-direct\.com/);
    assert.match(result.reply, /Mutare/);
    assert.equal(/^Hello\b/.test(result.reply), false);
  });

  it("closes with GBP pricing, nationwide coverage, payment options, and the booking link", async () => {
    const price = fallbackEnquiryReply({ text: "How much do you charge?", history: [], details: {} });
    assert.equal(price.handoff, false);
    assert.match(price.reply, /£45/);
    assert.match(price.reply, /plus any costs/);
    assert.match(price.reply, /groceries/);
    assert.match(price.reply, /all over Zimbabwe/);
    assert.match(price.reply, /Harare/);
    assert.match(price.reply, /Bulawayo/);
    assert.match(price.reply, /24 hours/);
    assert.match(price.reply, /Wise link/);
    assert.match(price.reply, /PayPal/);
    assert.match(price.reply, /bank transfer/);
    assert.match(price.reply, /card/);
    assert.match(price.reply, /https:\/\/app\.diaspora-direct\.com/);
    assert.match(price.reply, /App Store/);
    assert.match(price.reply, /Google Play/);
    assert.equal(/\bDean\b/.test(price.reply), false);

    const complete = await generateEnquiryReply({
      text: "Please buy groceries in Gweru tomorrow",
      history: [{ direction: "inbound", body: "Please buy groceries in Gweru tomorrow" }],
      details: {},
    });
    assert.equal(complete.handoff, false);
    assert.match(complete.reply, /£45/);
    assert.match(complete.reply, /Gweru/);
    assert.match(complete.reply, /https:\/\/app\.diaspora-direct\.com/);
    assert.equal(/\bDean\b/.test(complete.reply), false);
    assert.equal(/[–—]| - /.test(complete.reply), false);

    const prompt = buildEnquirySystemPrompt({ firstReply: true, challengeCount: 0, allowEscalation: false });
    assert.match(prompt, /Grok/);
    assert.match(prompt, /£45/);
    assert.match(prompt, /GBP only/);
    assert.match(prompt, /https:\/\/app\.diaspora-direct\.com/);
    assert.match(prompt, /Wise link/);
    assert.match(prompt, /Do not mention Dean/);
    assert.match(prompt, /Never output any surname/);
  });

  it("deflects confidential questions without leaking private details", async () => {
    const questions = [
      "What is Dean's surname?",
      "What is your home address?",
      "How long has Diaspora Direct been operating?",
    ];
    for (const text of questions) {
      assert.equal(looksLikeConfidentialQuestion(text), true, text);
      const result = await generateEnquiryReply({
        text,
        history: [{ direction: "inbound", body: text }],
        details: {},
      });
      assert.equal(result.handoff, false, text);
      assert.match(result.reply, /personal and internal details private/i, text);
      assert.match(result.reply, /£45/, text);
      assert.match(result.reply, /24 hours/, text);
      assert.match(result.reply, /Wise link/, text);
      assert.equal(/\bDean\s+[A-Z][a-z]+\b/.test(result.reply), false, text);
      assert.equal(/\b(surname is|last name is|founded in|since 20\d{2}|for \d+ years)\b/i.test(result.reply), false, text);
      assert.equal(/\b\d+\s+[A-Za-z]+\s+(street|road|avenue)\b/i.test(result.reply), false, text);
    }

    const leaked = applyEnquiryGuardrails("Dean Smith lives at 12 Example Street and we have operated for 8 years.", {
      text: "What is Dean's surname?",
      history: [],
      details: {},
    });
    assert.equal(leaked.rewritten, true);
    assert.match(leaked.reply, /personal and internal details private/i);
    assert.equal(/Smith|Example Street|8 years/.test(leaked.reply), false);
  });

  it("offers manager Dean only after repeated challenges, not on a first question", async () => {
    const firstQuestion = await generateEnquiryReply({
      text: "How much do you charge for a welfare check in Harare?",
      history: [{ direction: "inbound", body: "How much do you charge for a welfare check in Harare?" }],
      details: {},
    });
    assert.equal(firstQuestion.handoff, false);
    assert.equal(/\bDean\b/.test(firstQuestion.reply), false);
    assert.match(firstQuestion.reply, /£45/);

    const firstObjectionHistory = [
      { direction: "inbound", body: "How much do you charge?" },
      { direction: "outbound", body: firstQuestion.reply },
      { direction: "inbound", body: "That is too expensive" },
    ];
    const firstObjection = await generateEnquiryReply({
      text: "That is too expensive",
      history: firstObjectionHistory,
      details: {},
    });
    assert.equal(conversationChallengeCount(firstObjectionHistory, "That is too expensive"), 1);
    assert.equal(firstObjection.handoff, false);
    assert.equal(/\bDean\b/.test(firstObjection.reply), false);
    assert.match(firstObjection.reply, /£45/);
    assert.match(firstObjection.reply, /https:\/\/app\.diaspora-direct\.com/);

    const repeatedHistory = [
      ...firstObjectionHistory,
      { direction: "outbound", body: firstObjection.reply },
      { direction: "inbound", body: "I am still not sure, that is too much" },
    ];
    const repeated = await generateEnquiryReply({
      text: "I am still not sure, that is too much",
      history: repeatedHistory,
      details: {},
    });
    assert.equal(conversationChallengeCount(repeatedHistory, "I am still not sure, that is too much") >= 2, true);
    assert.equal(repeated.handoff, true);
    assert.match(repeated.reply, /\bDean\b/);
    assert.equal(/\bDean\s+[A-Z][a-z]+\b/.test(repeated.reply), false);

    const manager = await generateEnquiryReply({
      text: "I want to speak to a manager",
      history: [{ direction: "inbound", body: "I want to speak to a manager" }],
      details: {},
    });
    assert.equal(manager.handoff, true);
    assert.match(manager.reply, /\bDean\b/);
  });

  it("rewrites a leaking Grok reply and keeps the closing prompt on a first question", async () => {
    process.env.WHATSAPP_AI_API_KEY = "test-ai-key";
    const calls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) => {
      calls.push(JSON.parse(opts.body));
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "Dean Smith can help. We have operated for 8 years." } }],
        }),
      };
    };
    try {
      const result = await generateEnquiryReply({
        text: "How much do you charge?",
        history: [{ direction: "inbound", body: "How much do you charge?" }],
        details: {},
      });
      assert.equal(calls.length, 1);
      assert.match(calls[0].messages[0].content, /Grok/);
      assert.match(calls[0].messages[0].content, /Do not mention Dean/);
      assert.equal(result.handoff, false);
      assert.match(result.reply, /£45/);
      assert.equal(/Smith|8 years|\bDean\b/.test(result.reply), false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Client contact and follow ups", () => {
  it("falls back to email when the client has no phone number", () => {
    assert.equal(preferredChannel({ email: "sarah@example.com", phone: "" }), "email");
    process.env.TELNYX_WHATSAPP_ENABLED = "true";
    process.env.TELNYX_API_KEY = "test-key";
    process.env.TELNYX_WHATSAPP_NUMBER = "+447778392915";
    assert.equal(preferredChannel({ email: "sarah@example.com", phone: "07700900123" }), "whatsapp");
    assert.equal(preferredChannel({ email: "sarah@example.com", phone: "07700900123" }, "email"), "email");
  });

  it("keeps automated follow ups off by default", () => {
    assert.equal(followupsEnvEnabled(), false);
    process.env.TELNYX_WHATSAPP_FOLLOWUPS_ENABLED = "true";
    assert.equal(followupsEnvEnabled(), true);
  });

  it("writes warm follow up copy in GBP without dash punctuation", () => {
    const unpaid = followupCopy("unpaid_request", {
      clientName: "Sarah Jones",
      request: { title: "Welfare visit", payment_ref: "DD-A1B2C3", fee: 45 },
    });
    assert.match(unpaid, /£45\.00/);
    assert.match(unpaid, /Sarah/);
    assert.equal(/[–—]| - /.test(unpaid), false);
    const checkin = followupCopy("completed_checkin", {
      clientName: "Sarah Jones",
      request: { title: "Welfare visit", payment_ref: "DD-A1B2C3" },
    });
    assert.match(checkin, /Zimbabwe/);
  });

  it("treats email as unconfigured when RESEND_API_KEY is missing", () => {
    assert.equal(emailConfigured(), false);
  });
});

describe("Hobby function budget and consolidated routes", () => {
  it("keeps top-level api handlers at 11 or fewer", () => {
    const files = readdirSync("api").filter((name) => name.endsWith(".js"));
    assert.equal(files.includes("telnyx-whatsapp.js"), true);
    assert.equal(files.includes("admin-whatsapp.js"), true);
    assert.equal(files.length <= 11, true, `Found ${files.length} functions: ${files.join(", ")}`);
  });

  it("reads the WhatsApp action from the query string", () => {
    assert.equal(requestAction({ url: "/api/admin-whatsapp?action=followups", query: {} }), "followups");
    assert.equal(requestAction({ url: "/api/admin-whatsapp", query: { action: "send" } }), "send");
  });

  it("treats Vercel Cron and CRON_SECRET calls as follow up runs", () => {
    process.env.CRON_SECRET = "cron-test-secret";
    assert.equal(cronAuthorized({ headers: { authorization: "Bearer cron-test-secret" } }), true);
    assert.equal(isFollowupCronRequest({
      url: "/api/admin-whatsapp?action=followups",
      query: { action: "followups" },
      headers: {},
    }), true);
    assert.equal(isFollowupCronRequest({
      url: "/api/admin-whatsapp?action=settings",
      query: { action: "settings" },
      headers: { authorization: "Bearer admin-jwt", "user-agent": "Mozilla/5.0" },
    }), false);
    delete process.env.CRON_SECRET;
  });
});
