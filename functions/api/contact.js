// Cloudflare Pages Function: POST /api/contact
// Emails contact form submissions through Resend (https://resend.com).
//
// Required secrets on the Pages project:
//   RESEND_API_KEY    Resend API key with sending access
//   CONTACT_TO_EMAIL  Inbox that receives the messages
// Optional:
//   CONTACT_FROM      Sender. The default only delivers to the Resend account's
//                     own address; verify a domain in Resend to use another.

const LIMITS = { name: 100, email: 254, subject: 150, message: 5000 };
const EMAIL_PATTERN = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

const json = (status, body) => Response.json(body, { status });

export async function onRequestPost({ request, env }) {
  // Requiring JSON makes browsers preflight cross-site posts, which then fail.
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return json(415, { error: 'Expected JSON.' });
  }

  let data;
  try {
    data = await request.json();
  } catch {
    return json(400, { error: 'Invalid request.' });
  }

  // Honeypot: hidden from people, so only bots fill it in.
  if (data?.contact_extra) {
    return json(400, { error: 'Your message could not be sent.' });
  }

  const fields = {};
  for (const [key, max] of Object.entries(LIMITS)) {
    const value = typeof data?.[key] === 'string' ? data[key].trim() : '';
    if (!value) return json(400, { error: `Please enter your ${key}.` });
    if (value.length > max) {
      return json(400, { error: `Please keep your ${key} under ${max} characters.` });
    }
    fields[key] = key === 'message' ? value : value.replace(/\s+/g, ' ');
  }
  if (!EMAIL_PATTERN.test(fields.email)) {
    return json(400, { error: 'Please enter a valid email address.' });
  }

  if (!env.RESEND_API_KEY || !env.CONTACT_TO_EMAIL) {
    console.error('Contact form: RESEND_API_KEY or CONTACT_TO_EMAIL is not set');
    return json(500, { error: 'Your message could not be sent.' });
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.CONTACT_FROM || 'Website contact form <onboarding@resend.dev>',
        to: [env.CONTACT_TO_EMAIL],
        reply_to: fields.email,
        subject: `[Website] ${fields.subject}`,
        text: `From: ${fields.name} <${fields.email}>\n\n${fields.message}`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error('Contact form: Resend returned', response.status, await response.text());
      return json(502, { error: 'Your message could not be sent.' });
    }
  } catch (error) {
    console.error('Contact form: could not reach Resend', error);
    return json(502, { error: 'Your message could not be sent.' });
  }

  return json(200, { ok: true });
}
