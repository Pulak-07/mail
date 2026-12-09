/**
 * ============================================================================
 * VERCEL SERVERLESS INBOUND WEBHOOK (/api/webhook.js)
 * Receives `email.received` webhooks directly from Resend (returns 200 OK,
 * avoiding Google Apps Script's 302 redirect), fetches full email HTML/text
 * from Resend Receiving API, and inserts into Supabase `messages`.
 * ============================================================================
 */

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const payload = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});

    // Acknowledge non-email events cleanly with 200 OK
    if (payload.type !== 'email.received' || !payload.data) {
      return res.status(200).json({ status: 'ignored', type: payload.type || 'unknown' });
    }

    const mail = payload.data;
    const emailId = mail.email_id || mail.id || '';
    const sender = mail.from || 'unknown@sender.com';
    const rawRecipient = Array.isArray(mail.to) ? mail.to[0] : (mail.to || '');
    // Extract clean email address if formatted as "Name <user@domain.com>"
    const recipientMatch = String(rawRecipient).match(/<([^>]+)>/);
    const recipient = (recipientMatch ? recipientMatch[1] : rawRecipient).trim().toLowerCase();
    const subject = mail.subject || '(No Subject)';

    const supabaseUrl = (process.env.SUPABASE_URL || 'https://cmbcijdgxpgrpcdqdnly.supabase.co').trim();
    const supabaseKey = (
      process.env.SUPABASE_SERVICE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      'sb_publishable_Esyn9Spn0FlArc66d-ukmw_YIjNlKM4'
    ).trim();

    // Resolve Resend API key (supports domain-specific RESEND_KEY_<DOMAIN> or default RESEND_API_KEY)
    const domainPart = recipient.split('@')[1] || '';
    const domainEnvKey = 'RESEND_KEY_' + domainPart.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    const resendApiKey = (process.env[domainEnvKey] || process.env.RESEND_API_KEY || '').trim();

    let bodyHtml = mail.html || (mail.text ? mail.text.replace(/\n/g, '<br>') : '');

    // Fetch full inbound email content from Resend Receiving API
    if (!bodyHtml && emailId && resendApiKey) {
    let bodyHtml = mail.html || mail.text || '';

    // Fetch full inbound email body from Resend Receiving API if not included in webhook payload
    if (!bodyHtml && emailId && resendApiKey) {
      const endpoints = [
        `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`,
        `https://api.resend.com/emails/${encodeURIComponent(emailId)}`
      ];

      for (const endpoint of endpoints) {
        try {
          const contentRes = await fetch(endpoint, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${resendApiKey}`
            }
          });
          if (contentRes.ok) {
            const rawJson = await contentRes.json();
            const fullEmail = rawJson.data || rawJson;
            bodyHtml = fullEmail.html || (fullEmail.text ? fullEmail.text.replace(/\n/g, '<br>') : '');
            if (bodyHtml) break;
          }
        } catch (fetchErr) {
          console.warn('Resend fetch attempt failed:', fetchErr.message);
        }
      }
    }

    if (!bodyHtml) {
      bodyHtml = resendApiKey
        ? '<p>(No message body)</p>'
        : '<p>(Message body unavailable — add RESEND_API_KEY in Vercel Environment Variables)</p>';
    }

    // Save inbound message directly into Supabase
    const insertRes = await fetch(`${supabaseUrl}/rest/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Prefer: 'return=representation'
      },
      body: JSON.stringify({
        resend_id: emailId,
        direction: 'inbound',
        sender: sender,
        recipient: recipient,
        subject: subject,
        body_html: bodyHtml,
        status: 'received'
      })
    });

    if (!insertRes.ok) {
      const errText = await insertRes.text();
      return res.status(500).json({ status: 'supabase_error', detail: errText });
    }

    const saved = await insertRes.json();
    return res.status(200).json({ status: 'received', record: saved });
  } catch (err) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
};
