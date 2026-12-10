/**
 * ============================================================================
 * VERCEL SERVERLESS CONFIG ENDPOINT (/api/config.js)
 * Safely serves your environment configuration to the frontend at runtime.
 * ============================================================================
 */

module.exports = function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Content-Type', 'application/json');

  const singleDomainRaw = (process.env.MAIL_DOMAIN || '').trim();
  const multiDomainsRaw = (
    process.env.MAIL_DOMAINS ||
    'pulakchakma.info.mp,pulakchakma.dev.cv,sec-a-bnsck27.info.mp'
  ).trim();

  // Merge and deduplicate individual domains so comma-joined strings never leak
  const mailDomains = Array.from(
    new Set(
      [...singleDomainRaw.split(','), ...multiDomainsRaw.split(',')]
        .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
        .filter(Boolean)
    )
  );

  return res.status(200).json({
    supabaseUrl: (process.env.SUPABASE_URL || 'https://cmbcijdgxpgrpcdqdnly.supabase.co').trim(),
    supabaseAnonKey: (process.env.SUPABASE_ANON_KEY || 'sb_publishable_Esyn9Spn0FlArc66d-ukmw_YIjNlKM4').trim(),
    appsScriptUrl: (
      process.env.APPS_SCRIPT_URL ||
      'https://script.google.com/macros/s/AKfycbwHro046LQtg1u5AhXG_mGhmc55UJDIF81jSzj64jebVnpBDgu36tqU2Z26Qgqi24A1/exec'
    ).trim(),
    mailDomain: mailDomains[0] || 'pulakchakma.info.mp',
    mailDomains: mailDomains
  });
};
