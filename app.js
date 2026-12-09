/**
 * ============================================================================
 * GOOGLE APPS SCRIPT MULTI-DOMAIN BACKEND RELAY (Code.gs)
 * SETUP IN APPS SCRIPT -> PROJECT SETTINGS -> SCRIPT PROPERTIES:
 *   - SUPABASE_URL           : https://xxxx.supabase.co
 *   - SUPABASE_SERVICE_KEY   : eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
 *   - MAIL_DOMAINS           : domain1.com,domain2.com (comma-separated)
 *   - RESEND_API_KEY         : Default Resend API key (re_xxxxxxxxx)
 *   - RESEND_KEY_DOMAIN2_COM : (Optional) Dedicated Resend key for domain2.com
 * ============================================================================
 */

function getConfig() {
  const props = PropertiesService.getScriptProperties();
  const singleDomain = (props.getProperty('MAIL_DOMAIN') || '').trim().toLowerCase().replace(/^@+/, '');
  const rawDomains = props.getProperty('MAIL_DOMAINS') || 'pulakchakma.info.mp,pulakchakma.dev.cv,sec-a-bnsck27.info.mp';

  const combined = [singleDomain].concat(rawDomains.split(','));
  const domainsList = [];
  combined.forEach(function (item) {
    const clean = item.trim().toLowerCase().replace(/^@+/, '');
    if (clean && domainsList.indexOf(clean) === -1) {
      domainsList.push(clean);
    }
  });

  return {
    RESEND_API_KEY: props.getProperty('RESEND_API_KEY') || 'https://cmbcijdgxpgrpcdqdnly.supabase.co',
    SUPABASE_URL: (props.getProperty('SUPABASE_URL') || 'sb_publishable_Esyn9Spn0FlArc66d-ukmw_YIjNlKM4').replace(/\/$/, ''),
    SUPABASE_KEY: props.getProperty('SUPABASE_SERVICE_KEY') || 'https://script.google.com/macros/s/AKfycbyF2jveAWmTwLgTMbX7dJia0H75miMBSj5oNt09_phaFAzZteI0CJva4gQKenLyGYCM/exec',
    MAIL_DOMAINS: domainsList,
    MAIL_DOMAIN: domainsList[0] || 'pulakchakma.info.mp,pulakchakam.dev.cv, sec-a-bnsck27.info.mp',
    APP_NAME: (props.getProperty('APP_NAME') || 'REDONE').trim(),
    APP_LOGO_URL: (props.getProperty('APP_LOGO_URL') || 'https://chatgpt.com/s/m_6b1979da0e408191ab98067bb7af04e2').trim(),
    APP_FAVICON_URL: (props.getProperty('APP_FAVICON_URL') || 'https://chatgpt.com/s/m_6b1979f9fff48191916983ebc3412d18').trim()
  };
}

/**
 * Helper: Execute REST API calls against Supabase
 */
function supabaseFetch(endpoint, method, payload) {
  const cfg = getConfig();
  const url = `${cfg.SUPABASE_URL}/rest/v1/${endpoint}`;
  const options = {
    method: method || 'GET',
    contentType: 'application/json',
    headers: {
      'apikey': cfg.SUPABASE_KEY,
      'Authorization': 'Bearer ' + cfg.SUPABASE_KEY,
      'Prefer': 'return=representation'
    },
    muteHttpExceptions: true
  };

  if (payload) {
    options.payload = JSON.stringify(payload);
  }

  const response = UrlFetchApp.fetch(url, options);
  const text = response.getContentText();
  return text ? JSON.parse(text) : null;
}

/**
 * Helper: Format JSON output
 */
function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Helper: Resolve exact Resend API Key from Apps Script Properties for sender's domain
 * Checks RESEND_KEY_<DOMAIN_UPPER_UNDERSCORED> first, then falls back to RESEND_API_KEY
 */
function resolveResendKeyForSender(senderEmail) {
  const props = PropertiesService.getScriptProperties();
  const cfg = getConfig();
  const parts = String(senderEmail || '').toLowerCase().trim().split('@');

  if (parts.length === 2) {
    const domain = parts[1];
    const secretPropName = 'RESEND_KEY_' + domain.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    const domainSpecificKey = props.getProperty(secretPropName);
    if (domainSpecificKey && domainSpecificKey.trim() !== '') {
      return domainSpecificKey.trim();
    }
  }

  return cfg.RESEND_API_KEY;
}

/**
 * GET Handler: Fetch Messages, Employees, or Configured Script Domains
 */
function doGet(e) {
  try {
    const cfg = getConfig();
    const action = (e && e.parameter && e.parameter.action) ? e.parameter.action : '';

    if (action === 'getMessages') {
      const messages = supabaseFetch('messages?select=*&order=created_at.desc&limit=200', 'GET');
      return jsonResponse({ status: 'success', data: messages || [] });
    }

    if (action === 'getEmployees') {
      const employees = supabaseFetch('mail_accounts?select=id,employee_name,email_address,role,department,is_active,created_at&order=created_at.asc', 'GET');
      return jsonResponse({ status: 'success', data: employees || [] });
    }

    if (action === 'getDomains') {
      const props = PropertiesService.getScriptProperties();
      const domainObjects = cfg.MAIL_DOMAINS.map(function (d) {
        const secretPropName = 'RESEND_KEY_' + d.toUpperCase().replace(/[^A-Z0-9]/g, '_');
        const hasDedicatedKey = Boolean(props.getProperty(secretPropName));
        return {
          domain_name: d,
          key_source: hasDedicatedKey ? secretPropName : 'RESEND_API_KEY (Default)'
        };
      });
      return jsonResponse({ status: 'success', data: domainObjects });
    }

    if (action === 'getBranding') {
      return jsonResponse({
        status: 'success',
        branding: {
          appName: cfg.APP_NAME,
          logoUrl: cfg.APP_LOGO_URL,
          faviconUrl: cfg.APP_FAVICON_URL
        }
      });
    }

    return jsonResponse({
      status: 'online',
      service: 'REDONE Mail Multi-Domain Relay',
      domains: cfg.MAIL_DOMAINS,
      branding: {
        appName: cfg.APP_NAME,
        logoUrl: cfg.APP_LOGO_URL,
        faviconUrl: cfg.APP_FAVICON_URL
      }
    });
  } catch (err) {
    return jsonResponse({ status: 'error', message: err.toString() });
  }
}

/**
 * POST Handler: Send Mail (Secret-Routed Resend API), Webhooks, and HR Management
 */
function doPost(e) {
  try {
    const cfg = getConfig();
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(rawBody);

    // 1. RESEND INBOUND WEBHOOK HANDLER
    if (body.type === 'email.received' && body.data) {
      const mail = body.data;
      const recipientAddr = Array.isArray(mail.to) ? mail.to[0] : mail.to;

      const saved = supabaseFetch('messages', 'POST', {
        resend_id: mail.email_id || '',
        direction: 'inbound',
        sender: mail.from || 'unknown@sender.com',
        recipient: recipientAddr || '',
        subject: mail.subject || '(No Subject)',
        body_html: mail.html || mail.text || '<p>(Empty message)</p>',
        status: 'received'
      });

      return jsonResponse({ status: 'webhook_saved', record: saved });
    }

    // 2. SEND OUTBOUND EMAIL VIA DOMAIN-MATCHED RESEND SECRET
    if (body.action === 'sendMail') {
      const resendKey = resolveResendKeyForSender(body.from);
      if (!resendKey) {
        return jsonResponse({ status: 'error', message: 'No Resend API key secret found in Apps Script for: ' + body.from });
      }

      const fromAddress = body.fromName
        ? `${body.fromName} <${body.from}>`
        : body.from;

      const resendRes = UrlFetchApp.fetch('https://api.resend.com/emails', {
        method: 'post',
        contentType: 'application/json',
        headers: {
          'Authorization': 'Bearer ' + resendKey
        },
        payload: JSON.stringify({
          from: fromAddress,
          to: [body.to],
          subject: body.subject,
          html: body.html
        }),
        muteHttpExceptions: true
      });

      const resendJson = JSON.parse(resendRes.getContentText());
      if (resendRes.getResponseCode() >= 400) {
        return jsonResponse({
          status: 'error',
          message: resendJson.message || 'Resend API rejected email'
        });
      }

      const logged = supabaseFetch('messages', 'POST', {
        resend_id: resendJson.id || '',
        direction: 'outbound',
        sender: body.from,
        recipient: body.to,
        subject: body.subject,
        body_html: body.html,
        status: 'sent'
      });

      return jsonResponse({ status: 'success', resend_id: resendJson.id, message: logged });
    }

    // 3. HR SYSTEM: ADD NEW EMPLOYEE MAILBOX ON CONFIGURED SECRET DOMAIN
    if (body.action === 'addEmployee') {
      if (!verifyHrPermission(body.actorId)) {
        return jsonResponse({ status: 'error', message: 'Access Denied: Only HR can add new employee IDs.' });
      }

      const cleanPrefix = String(body.prefix || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
      const selectedDomain = String(body.domain || cfg.MAIL_DOMAIN).trim().toLowerCase().replace(/^@+/, '');
      const fullEmail = `${cleanPrefix}@${selectedDomain}`;

      const inserted = supabaseFetch('mail_accounts', 'POST', {
        employee_name: body.employee_name.trim(),
        email_address: fullEmail,
        role: body.role || 'employee',
        department: body.department || 'General',
        access_pin: body.access_pin.trim(),
        is_active: true
      });

      if (inserted && inserted.code) {
        return jsonResponse({ status: 'error', message: inserted.message || 'Email already exists' });
      }

      return jsonResponse({ status: 'success', employee: inserted ? inserted[0] : null });
    }

    // 4. HR SYSTEM: TERMINATE / REACTIVATE EMPLOYEE
    if (body.action === 'toggleTerminateEmployee') {
      if (!verifyHrPermission(body.actorId)) {
        return jsonResponse({ status: 'error', message: 'Access Denied: Only HR can terminate or reactivate users.' });
      }

      const id = encodeURIComponent(body.id);
      const updated = supabaseFetch(`mail_accounts?id=eq.${id}`, 'PATCH', {
        is_active: Boolean(body.is_active)
      });

      return jsonResponse({ status: 'success', employee: updated ? updated[0] : null });
    }

    // 5. HR SYSTEM: PERMANENTLY DELETE EMPLOYEE
    if (body.action === 'removeEmployee') {
      if (!verifyHrPermission(body.actorId)) {
        return jsonResponse({ status: 'error', message: 'Access Denied: Only HR can permanently delete users.' });
      }

      const id = encodeURIComponent(body.id);
      supabaseFetch(`mail_accounts?id=eq.${id}`, 'DELETE');
      return jsonResponse({ status: 'success', deleted_id: body.id });
    }

    return jsonResponse({ status: 'error', message: 'Unknown POST action' });

  } catch (err) {
    return jsonResponse({ status: 'error', message: err.toString() });
  }
}

/**
 * Helper: Verify that the requesting user holds the 'hr' role and is active
 */
function verifyHrPermission(actorId) {
  if (!actorId) return false;
  const safeId = encodeURIComponent(actorId);
  const actors = supabaseFetch(`mail_accounts?id=eq.${safeId}&is_active=eq.true`, 'GET');
  return actors && actors.length > 0 && actors[0].role === 'hr';
}
