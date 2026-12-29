# Telnyx WhatsApp Business

Diaspora Direct uses the WhatsApp Business number `+44 7778 392915` through Telnyx, with WhatsApp Business App coexistence. Incoming messages are stored in Supabase. Order updates can be sent automatically. Enquiry auto replies stay off until you turn them on.

## Environment variables

Add these in Vercel. Never commit real keys.

| Variable | Purpose |
| --- | --- |
| `TELNYX_API_KEY` | Telnyx API key used to send WhatsApp messages |
| `TELNYX_WHATSAPP_NUMBER` | WhatsApp sender in E.164, for example `+447778392915` |
| `TELNYX_MESSAGING_PROFILE_ID` | Telnyx messaging profile UUID. Required for WhatsApp Business App coexistence numbers that Telnyx does not own. Outbound sends include this as `messaging_profile_id` when it is set |
| `TELNYX_WABA_ID` | Meta WhatsApp Business Account ID |
| `TELNYX_PUBLIC_KEY` | Telnyx webhook signing public key, base64, from Mission Control |
| `TELNYX_WHATSAPP_ENABLED` | Set to `true` to allow outbound WhatsApp. Any other value is a safe no op |
| `TELNYX_WHATSAPP_AUTO_REPLY_ENABLED` | Set to `true` to allow enquiry auto replies. Defaults to off |
| `TELNYX_WHATSAPP_EMAIL_ALL_MESSAGES` | Set to `true` to email the admin inbox for routine inbound WhatsApp messages. Defaults to off. Escalation and handover emails still send, at most once per conversation during the cooldown |
| `TELNYX_WHATSAPP_FOLLOWUPS_ENABLED` | Set to `true` to allow automated follow ups. Defaults to off |
| `CRON_SECRET` | Shared secret for `/api/admin-whatsapp?action=followups` |
| `RESEND_API_KEY` | Existing email sending. Follow ups and contact fall back to email when a client has no phone |
| `EMAIL_FROM` | From address, default `Diaspora Direct <hello@diaspora-direct.com>` |
| `TELNYX_WHATSAPP_TEMPLATE_NAME` | Optional approved utility template for updates outside the 24 hour window |
| `TELNYX_WHATSAPP_TEMPLATE_ID` | Optional Telnyx template UUID, used instead of the name |
| `TELNYX_WHATSAPP_TEMPLATE_LANG` | Template language, default `en_GB` |
| `WHATSAPP_AI_API_KEY` | Optional OpenAI compatible key for Grok enquiry replies |
| `WHATSAPP_AI_MODEL` | Optional model name, default `gpt-4o-mini` |
| `WHATSAPP_AI_BASE_URL` | Optional API base URL, default `https://api.openai.com/v1` |
| `APP_PUBLIC_URL` | Public app URL, `https://app.diaspora-direct.com` |

If the AI key is missing, enquiry replies use the built in fallback. Local and unconfigured environments skip sending.

Admins see stored WhatsApp messages on the Admin tab at `https://app.diaspora-direct.com`, in the WhatsApp card at the top of that screen. New enquiries with no linked client or request appear there too. Open a conversation from that card to read and reply. Linked client messages also appear on the client and request screens.

## Database

Apply `supabase/migrations/20261221_whatsapp_messages.sql`, then `supabase/migrations/20261221_whatsapp_followups.sql`, then `supabase/migrations/20261224_whatsapp_admin_email.sql` in the Supabase SQL editor. The first creates WhatsApp storage and the auto reply toggle. The second adds email rows to the timeline, the follow ups toggle, and follow up history. The third stores admin email timestamps so handover alerts are not repeated.

## Telnyx webhook

Paste this URL into the WhatsApp messaging profile webhook:

`https://app.diaspora-direct.com/api/telnyx-whatsapp`

Subscribe to:

- `message.received`
- `message.sent`
- `message.finalized`
- `message.read`
- `message.echo` (WhatsApp Business App coexistence)
- `whatsapp.account.update`

The endpoint verifies `telnyx-signature-ed25519` and `telnyx-timestamp` with `TELNYX_PUBLIC_KEY`.

## Auto replies and coexistence

Enquiry auto replies send only when all of these are true:

1. `TELNYX_WHATSAPP_ENABLED=true`
2. `TELNYX_WHATSAPP_AUTO_REPLY_ENABLED=true`
3. The admin WhatsApp toggle in the app is on
4. The conversation is not paused

A conversation pauses when Dean replies from the WhatsApp Business app, when an admin replies in the app, or when an enquiry is handed to Dean. Resume it from the request or client admin screen.

Incoming WhatsApp messages are stored in Supabase and still trigger admin push notifications. The only email path for an inbound WhatsApp message is `ADMIN_NOTIFY_EMAIL` through `/api/telnyx-whatsapp`. That send is skipped for routine messages unless `TELNYX_WHATSAPP_EMAIL_ALL_MESSAGES=true`, so every inbox that receives those alerts, including forwarded copies, stays quiet. When a conversation escalates or asks for manager Dean, the webhook emails `ADMIN_NOTIFY_EMAIL` at most once per conversation during a 6 hour cooldown.

The enquiry bot warmly acknowledges the sender, says someone from the Diaspora Direct team will respond shortly on first contact, and can continue a simple dialogue. It remembers the client's name, what they need, the city or town, and the timeline, including dates such as 15 January 2027. It only greets someone by a first name when that name is clearly theirs, so acknowledgements such as Okay are never used as a name. It answers price, payment, coverage, and booking questions only when asked, quotes £45 plus any costs in GBP only if asked, and does not push booking or payment. Diaspora Direct is a paid service for families abroad supporting their own relatives, so the bot never offers or implies funding, sponsorship, donations, loans, free help, jobs, or partnerships. For those requests it thanks the sender, explains that the team will read the message, and does not ask probing follow up questions. A first question or single objection gets a calm helpful reply. After repeated challenges, or if the client explicitly asks for a manager, the bot offers a handover to Dean and pauses auto replies. Personal and internal details stay private, including surnames, addresses, staff numbers, and company history.

## Contact and follow ups

Admins can contact a client from the client or request screen by WhatsApp or email. If the client has no phone number, email is selected automatically.

Admin WhatsApp send, settings, and client contact all go through `/api/admin-whatsapp`. Automated follow ups run from `GET` or `POST /api/admin-whatsapp?action=followups` and need `Authorization: Bearer CRON_SECRET`. Vercel Cron is set to call this once a day. Follow ups send only when `TELNYX_WHATSAPP_FOLLOWUPS_ENABLED=true` and the admin follow ups toggle is on. They cover unanswered enquiries, unpaid requests, and completed errands, and they skip paused conversations and recent duplicates.

## Suggested utility template

If you want order updates outside the 24 hour session window, submit a utility template such as:

`Hi {{1}}, here is an update on {{2}} ({{3}}). Open the Diaspora Direct app for the details.`

Then set `TELNYX_WHATSAPP_TEMPLATE_NAME` to the approved name.
