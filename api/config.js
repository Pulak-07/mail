/**
 * ============================================================================
 * VERCEL SERVERLESS CONFIG ENDPOINT (/api/config.js)
 * Safely serves your Vercel Environment Variables to the frontend at runtime.
 *
 * REQUIRED VERCEL ENVIRONMENT VARIABLES (Settings -> Environment Variables):
 *   - SUPABASE_URL       : Your Supabase Project URL
 *   - SUPABASE_ANON_KEY  : Your Supabase Publishable / Anon Key
 *   - APPS_SCRIPT_URL    : Your deployed Google Apps Script Web App URL
 *   - MAIL_DOMAINS       : Comma-separated verified domains
 *                          (e.g. pulakchakma.info.mp,pulakchakma.dev.cv,sec-a-bnsck27.info.mp)
 * ============================================================================
 */

module.exports = function handler(req, res) {
  // Prevent caching so updated Vercel environment secrets take effect immediately
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Content-Type', 'application/json');

  const singleDomain = (process.env.MAIL_DOMAIN || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');

  const multiDomainsRaw = (
    process.env.MAIL_DOMAINS ||
    'pulakchakma.info.mp,pulakchakma.dev.cv,sec-a-bnsck27.info.mp'
  ).trim();

  // Merge single MAIL_DOMAIN and comma-separated MAIL_DOMAINS into a deduplicated array
  const mailDomains = Array.from(
    new Set(
      [singleDomain, ...multiDomainsRaw.split(',')]
        .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
        .filter(Boolean)
    )
  );

  return res.status(200).json({
    supabaseUrl: (process.env.SUPABASE_URL || 'https://cmbcijdgxpgrpcdqdnly.supabase.co').trim(),
    supabaseAnonKey: (process.env.SUPABASE_ANON_KEY || 'sb_publishable_Esyn9Spn0FlArc66d-ukmw_YIjNlKM4').trim(),
    appsScriptUrl: (process.env.APPS_SCRIPT_URL || 'https://script.google.com/macros/s/AKfycbyF2jveAWmTwLgTMbX7dJia0H75miMBSj5oNt09_phaFAzZteI0CJva4gQKenLyGYCM/exec').trim(),
    mailDomain: mailDomains[0] || 'pulakchakma.info.mp', 'pulakchakma.dev.cv', 'sec-a-bnsck27.info.mp',
    mailDomains: mailDomains
  });
};
