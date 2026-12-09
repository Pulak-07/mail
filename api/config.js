/**
 * ============================================================================
 * VERCEL SERVERLESS CONFIG ENDPOINT (/api/config)
 * Uses CommonJS module.exports so it runs on Vercel without package.json
 * ============================================================================
 */
module.exports = function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  return res.status(200).json({
    supabaseUrl: process.env.SUPABASE_URL || 'https://cmbcijdgxpgrpcdqdnly.supabase.co',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || 'sb_publishable_Esyn9Spn0FlArc66d-ukmw_YIjNlKM4',
    appsScriptUrl: process.env.APPS_SCRIPT_URL || 'https://script.google.com/macros/s/AKfycbwcLWoPYrJn4hddAh_CjQRYBgM_bitEYYI96Y0KiYNpDUSZtEEuWzhtDehg9srU6rR4/exec',
    mailDomain: process.env.MAIL_DOMAIN || 'pulakchakma.info.mp'
  });
};
