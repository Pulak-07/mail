/**
 * ============================================================================
 * VERCEL SERVERLESS CONFIG ENDPOINT (/api/config)
 * Reads environment variables securely set in Vercel Project Settings -> Secrets
 * Never hardcode API keys or URLs in frontend JavaScript files.
 * ============================================================================
 * Required Vercel Environment Variables:
 *   - SUPABASE_URL
 *   - SUPABASE_ANON_KEY
 *   - APPS_SCRIPT_URL
 *   - MAIL_DOMAIN
 */

export default function handler(req, res) {
  // Prevent caching of environment config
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
}
