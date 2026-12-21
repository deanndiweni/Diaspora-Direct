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
