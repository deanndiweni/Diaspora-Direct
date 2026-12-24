// Outbound email via Resend. Without RESEND_API_KEY, emails are skipped and
// logged so local and preview environments never break.
export function emailRecipients(to) {
  const values = Array.isArray(to) ? to : [to];
  const seen = new Set();
  const recipients = [];
  for (const value of values) {
    for (const part of String(value || "").split(/[,;]/)) {
      const email = part.trim();
      const key = email.toLowerCase();
      if (!email || seen.has(key)) continue;
      seen.add(key);
      recipients.push(email);
    }
  }
  return recipients;
}

export async function sendEmail({ to, subject, text }) {
  const recipients = emailRecipients(to);
  if (!recipients.length) return { skipped: "no recipient" };
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log("Email skipped (RESEND_API_KEY not set):", subject, "->", recipients.join(", "));
    return { skipped: "not configured" };
  }
  const from = process.env.EMAIL_FROM || "Diaspora Direct <hello@diaspora-direct.com>";
  const html = String(text || "")
    .split("\n\n")
    .map((p) => `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#26301F">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  try {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: recipients, subject, text, html, reply_to: process.env.EMAIL_REPLY_TO || undefined }),
    });
    if (!resp.ok) {
      console.error("Email failed", resp.status, await resp.text());
      return { error: resp.status };
    }
    return { sent: true };
  } catch (e) {
    console.error("Email failed", e);
    return { error: e.message };
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY);
}
