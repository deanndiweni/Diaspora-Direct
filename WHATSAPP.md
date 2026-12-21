# Telnyx WhatsApp Business

Diaspora Direct uses the WhatsApp Business number `+44 7778 392915` through Telnyx, with WhatsApp Business App coexistence. Incoming messages are stored in Supabase. Order updates can be sent automatically. Enquiry auto replies stay off until you turn them on.

## Environment variables

Add these in Vercel. Never commit real keys.

| Variable | Purpose |
| --- | --- |
| `TELNYX_API_KEY` | Telnyx API key used to send WhatsApp messages |
| `TELNYX_WHATSAPP_NUMBER` | WhatsApp sender in E.164, for example `+447778392915` |
| `TELNYX_WABA_ID` | Meta WhatsApp Business Account ID |
| `TELNYX_PUBLIC_KEY` | Telnyx webhook signing public key, base64, from Mission Control |
| `TELNYX_WHATSAPP_ENABLED` | Set to `true` to allow outbound WhatsApp. Any other value is a safe no op |
| `TELNYX_WHATSAPP_AUTO_REPLY_ENABLED` | Set to `true` to allow enquiry auto replies. Defaults to off |
| `TELNYX_WHATSAPP_TEMPLATE_NAME` | Optional approved utility template for updates outside the 24 hour window |
| `TELNYX_WHATSAPP_TEMPLATE_ID` | Optional Telnyx template UUID, used instead of the name |
| `TELNYX_WHATSAPP_TEMPLATE_LANG` | Template language, default `en_GB` |
| `WHATSAPP_AI_API_KEY` | Optional OpenAI compatible key for enquiry replies |
| `WHATSAPP_AI_MODEL` | Optional model name, default `gpt-4o-mini` |
| `WHATSAPP_AI_BASE_URL` | Optional API base URL, default `https://api.openai.com/v1` |
| `APP_PUBLIC_URL` | Public app URL, `https://app.diaspora-direct.com` |

If the AI key is missing, enquiry replies use the built in fallback. Local and unconfigured environments skip sending.

## Database

Apply `supabase/migrations/20261221_whatsapp_messages.sql` in the Supabase SQL editor. It creates `whatsapp_messages`, `whatsapp_threads` and `whatsapp_settings`, and notifies `/api/request-events` when a request is created.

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

## Suggested utility template

If you want order updates outside the 24 hour session window, submit a utility template such as:

`Hi {{1}}, here is an update on {{2}} ({{3}}). Open the Diaspora Direct app for the details.`

Then set `TELNYX_WHATSAPP_TEMPLATE_NAME` to the approved name.
