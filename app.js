/**
 * ============================================================================
 * REDONE MAIL CORE FRONTEND CONTROLLER (app.js)
 * - Fetches environment secrets via /api/config with built-in fallbacks
 * - Persists user login session for 1 month (30 days) across page refreshes
 * - Enforces mandatory first-login password change for HR-assigned accounts
 * - Provides global Audit Logging helper (`window.recordAuditLog`)
 * ============================================================================
 */

const SESSION_STORAGE_KEY = 'redone_persistent_session_v1';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 1 Month (30 Days)

function savePersistentSession(user) {
  if (!user) return;
  const payload = {
    user,
    expiresAt: Date.now() + SESSION_MAX_AGE_MS
  };
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
    sessionStorage.setItem('teammail_user', JSON.stringify(user));
  } catch (e) {
    console.warn('Session persistence warning:', e);
  }
}

function loadPersistentSession() {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.user && parsed.expiresAt) {
        if (Date.now() < Number(parsed.expiresAt)) {
          return parsed.user;
        } else {
          // Expired after 1 month -> clear session
          localStorage.removeItem(SESSION_STORAGE_KEY);
          sessionStorage.removeItem('teammail_user');
          return null;
        }
      }
    }
    // Migrate legacy sessionStorage if present
    const legacyRaw = sessionStorage.getItem('teammail_user');
    if (legacyRaw) {
      const legacyUser = JSON.parse(legacyRaw);
      if (legacyUser) {
        savePersistentSession(legacyUser);
        return legacyUser;
      }
    }
  } catch (e) {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    sessionStorage.removeItem('teammail_user');
  }
  return null;
}

function clearPersistentSession() {
  localStorage.removeItem(SESSION_STORAGE_KEY);
  sessionStorage.removeItem('teammail_user');
}

window.AppState = {
  branding: {
    APP_NAME: 'REDONE',
    FAVICON_URL: 'https://mqkumbvzqjolyjmwmgcf.supabase.co/storage/v1/object/public/bnsck/gallery/1796902433427_logo.png',
    LOGO_URL: 'https://mqkumbvzqjolyjmwmgcf.supabase.co/storage/v1/object/public/bnsck/gallery/1796902478185_Futuristic_REDONE_IT_Tech_Logo.png'
  },
  config: {
    supabaseUrl: 'https://cmbcijdgxpgrpcdqdnly.supabase.co',
    supabaseAnonKey: 'sb_publishable_Esyn9Spn0FlArc66d-ukmw_YIjNlKM4',
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbwHro046LQtg1u5AhXG_mGhmc55UJDIF81jSzj64jebVnpBDgu36tqU2Z26Qgqi24A1/exec',
    mailDomain: 'pulakchakma.info.mp',
    mailDomains: ['pulakchakma.info.mp', 'pulakchakma.dev.cv', 'sec-a-bnsck27.info.mp']
  },
  supabase: null,
  realtimeChannel: null,
  pollInterval: null,
  fastSyncTimer: null,
  fastSyncInFlight: false,
  isOfflinePaused: false,
  currentUser: null,
  pendingPasswordUser: null,
  domains: [],
  employees: [],
  messages: [],
  drafts: [],
  chats: [],
  activeChatPartner: null,
  auditLogs: [],
  activeFolder: 'inbound',
  selectedMessage: null
};

/**
 * Global Toast Notification Helper
 */
window.showToast = function (message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.25s ease';
    setTimeout(() => toast.remove(), 260);
  }, 3200);
};

/**
 * Global Audit Log Recorder (Tracks Mail Assignments, Password Resets, & Sent Emails)
 */
window.recordAuditLog = async function (entry = {}) {
  try {
    const payload = {
      event_type: entry.event_type || 'SYSTEM_EVENT',
      actor_email: entry.actor_email || window.AppState.currentUser?.email_address || 'system',
      actor_role: entry.actor_role || window.AppState.currentUser?.role || 'system',
      target_email: entry.target_email || '',
      sender_used: entry.sender_used || '',
      recipient_email: entry.recipient_email || '',
      subject: entry.subject || '',
      details: entry.details || '',
      created_at: new Date().toISOString()
    };

    if (window.AppState.supabase) {
      const { error } = await window.AppState.supabase
        .from('mail_audit_logs')
        .insert([payload]);
      if (error) console.warn('Audit log insert warning:', error.message);
    }

    if (window.AppState.config.appsScriptUrl) {
      fetch(window.AppState.config.appsScriptUrl, {
        method: 'POST',
        body: JSON.stringify({ action: 'recordAuditLog', ...payload })
      }).catch(() => {});
    }
  } catch (err) {
    console.warn('Audit logging skipped:', err);
  }
};

/**
 * Apply Custom Favicon, Logo & Brand Title
 */
function applyBrandingAssets(remoteBranding = {}) {
  const appName = (remoteBranding.appName || window.AppState.branding.APP_NAME || 'REDONE').trim();
  const faviconUrl = (remoteBranding.faviconUrl || window.AppState.branding.FAVICON_URL || '').trim();
  const logoUrl = (remoteBranding.logoUrl || window.AppState.branding.LOGO_URL || '').trim();

  document.title = `${appName} Mail — Workspace`;
  const loginTitle = document.getElementById('login-brand-title');
  const sidebarTitle = document.getElementById('sidebar-brand-title');
  if (loginTitle) loginTitle.textContent = appName;
  if (sidebarTitle) sidebarTitle.textContent = appName;

  if (faviconUrl !== '') {
    const faviconEl = document.getElementById('app-favicon');
    const appleEl = document.getElementById('app-apple-icon');
    if (faviconEl) faviconEl.href = faviconUrl;
    if (appleEl) appleEl.href = faviconUrl;
  }

  if (logoUrl !== '') {
    const loginLogo = document.getElementById('login-brand-logo');
    const sidebarLogo = document.getElementById('sidebar-brand-logo');
    const loginWrap = document.getElementById('login-logo-wrap');
    const sidebarWrap = document.getElementById('sidebar-logo-wrap');
    const loginDefaultSvg = document.getElementById('login-default-svg');
    const sidebarDefaultSvg = document.getElementById('sidebar-default-svg');

    if (loginLogo) {
      loginLogo.src = logoUrl;
      loginLogo.classList.remove('hidden');
      loginWrap?.classList.add('custom-active');
      loginDefaultSvg?.classList.add('hidden');
    }
    if (sidebarLogo) {
      sidebarLogo.src = logoUrl;
      sidebarLogo.classList.remove('hidden');
      sidebarWrap?.classList.add('custom-active');
      sidebarDefaultSvg?.classList.add('hidden');
    }
  }
}

async function syncAppsScriptBranding() {
  const scriptUrl = window.AppState.config.appsScriptUrl;
  if (!scriptUrl) return;

  try {
    const res = await fetch(`${scriptUrl}?action=getBranding`);
    const json = await res.json();
    if (json.status === 'success' && json.branding) {
      applyBrandingAssets(json.branding);
    }
  } catch (err) {
    console.warn('Using default REDONE branding:', err);
  }
}

window.copyToClipboard = function (text, label = 'Copied to clipboard') {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard
      .writeText(text)
      .then(() => window.showToast(label))
      .catch(() => fallbackCopy(text, label));
  } else {
    fallbackCopy(text, label);
  }
};

function fallbackCopy(text, label) {
  const temp = document.createElement('textarea');
  temp.value = text;
  document.body.appendChild(temp);
  temp.select();
  document.execCommand('copy');
  document.body.removeChild(temp);
  window.showToast(label);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Step 1: Load Vercel Environment Variables from /api/config
 */
async function loadVercelEnvironment() {
  const banner = document.getElementById('env-status-banner');
  const fallbackCfg = { ...window.AppState.config };

  try {
    const res = await fetch('/api/config?t=' + Date.now());
    const text = await res.text();
    let cfg = {};
    try {
      cfg = JSON.parse(text);
    } catch (parseErr) {
      throw new Error('Using built-in configuration.');
    }

    const rawDomains = Array.from(
      new Set(
        [
          cfg.mailDomain,
          ...(Array.isArray(cfg.mailDomains) ? cfg.mailDomains : [cfg.mailDomains]),
          ...(fallbackCfg.mailDomains || [])
        ]
          .flatMap((entry) => String(entry || '').split(','))
          .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
          .filter(Boolean)
      )
    );

    window.AppState.config = {
      supabaseUrl: (cfg.supabaseUrl || fallbackCfg.supabaseUrl || '').trim(),
      supabaseAnonKey: (cfg.supabaseAnonKey || fallbackCfg.supabaseAnonKey || '').trim(),
      appsScriptUrl: (cfg.appsScriptUrl || fallbackCfg.appsScriptUrl || '').trim(),
      mailDomain: rawDomains[0] || 'pulakchakma.info.mp',
      mailDomains: rawDomains
    };

    window.AppState.domains = rawDomains.map((d) => ({
      domain_name: d,
      key_source: 'Vercel / Apps Script Secret'
    }));

    const domainText = rawDomains.length > 1
      ? `${rawDomains.length} Active Domains`
      : `@${window.AppState.config.mailDomain}`;
    const activeDomainTag = document.getElementById('active-domain-tag');
    if (activeDomainTag) activeDomainTag.textContent = domainText;

    if (window.supabase && window.AppState.config.supabaseUrl && window.AppState.config.supabaseAnonKey) {
      window.AppState.supabase = window.supabase.createClient(
        window.AppState.config.supabaseUrl,
        window.AppState.config.supabaseAnonKey
      );
    }

    if (banner) {
      banner.textContent = `Connected: ${rawDomains.join(', ')}`;
      banner.className = 'alert-box success';
    }
  } catch (err) {
    if (window.supabase && fallbackCfg.supabaseUrl && fallbackCfg.supabaseAnonKey) {
      window.AppState.supabase = window.supabase.createClient(
        fallbackCfg.supabaseUrl,
        fallbackCfg.supabaseAnonKey
      );
    }
    window.AppState.domains = (fallbackCfg.mailDomains || []).map((d) => ({
      domain_name: d,
      key_source: 'Apps Script Secret'
    }));
  }
}

/**
 * Step 2: Handle Employee & Admin Login via Email & Password
 */
async function handleLogin(e) {
  e.preventDefault();
  const emailInput = document.getElementById('login-email');
  const passwordInput = document.getElementById('login-pin');
  const errBox = document.getElementById('login-error');
  const btn = document.getElementById('login-submit-btn');

  const email = (emailInput?.value || '').trim().toLowerCase();
  const password = (passwordInput?.value || '').trim();

  if (errBox) errBox.classList.add('hidden');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Authenticating...';
  }

  try {
    if (!window.AppState.supabase) {
      throw new Error('Database connection unavailable. Please refresh the page.');
    }

    const { data, error } = await window.AppState.supabase
      .from('mail_accounts')
      .select('id, employee_name, email_address, role, department, password, is_active, must_change_password')
      .ilike('email_address', email)
      .limit(1);

    if (error) {
      throw new Error(error.message);
    }

    if (!data || data.length === 0) {
      throw new Error('Account not found for this email address.');
    }

    const user = data[0];
    if (String(user.password || '').trim() !== password) {
      throw new Error('Incorrect password. Please try again.');
    }

    if (user.is_active === false) {
      throw new Error('Your account has been terminated by HR.');
    }

    if (user.must_change_password === true) {
      window.AppState.pendingPasswordUser = { ...user, oldPassword: password };
      const emailSpan = document.getElementById('force-pw-email');
      if (emailSpan) emailSpan.textContent = user.email_address;
      document.getElementById('force-pw-error')?.classList.add('hidden');
      document.getElementById('force-password-form')?.reset();
      document.getElementById('force-password-modal')?.classList.remove('hidden');
      return;
    }

    delete user.password;
    window.AppState.currentUser = user;
    savePersistentSession(user);
    await enterWorkspace();
  } catch (err) {
    if (errBox) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Continue to Inbox';
    }
  }
}

/**
 * Step 2B: Handle Mandatory First-Login / Post-Reset Password Update
 */
async function handleForcePasswordSubmit(e) {
  e.preventDefault();
  const pending = window.AppState.pendingPasswordUser;
  if (!pending) return;

  const newPw = (document.getElementById('force-new-password')?.value || '').trim();
  const confirmPw = (document.getElementById('force-confirm-password')?.value || '').trim();
  const errBox = document.getElementById('force-pw-error');
  const submitBtn = document.getElementById('force-pw-submit-btn');

  if (errBox) errBox.classList.add('hidden');

  if (newPw.length < 6) {
    if (errBox) {
      errBox.textContent = 'New password must be at least 6 characters long.';
      errBox.classList.remove('hidden');
    }
    return;
  }

  if (newPw === pending.oldPassword) {
    if (errBox) {
      errBox.textContent = 'New password cannot be the same as your HR-assigned default password.';
      errBox.classList.remove('hidden');
    }
    return;
  }

  if (newPw !== confirmPw) {
    if (errBox) {
      errBox.textContent = 'Passwords do not match. Please re-enter.';
      errBox.classList.remove('hidden');
    }
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Updating...';
  }

  try {
    const { error } = await window.AppState.supabase
      .from('mail_accounts')
      .update({
        password: newPw,
        must_change_password: false
      })
      .eq('id', pending.id);

    if (error) throw new Error(error.message);

    const finalizedUser = {
      id: pending.id,
      employee_name: pending.employee_name,
      email_address: pending.email_address,
      role: pending.role,
      department: pending.department,
      is_active: pending.is_active,
      must_change_password: false
    };

    window.AppState.pendingPasswordUser = null;
    window.AppState.currentUser = finalizedUser;
    savePersistentSession(finalizedUser);

    await window.recordAuditLog({
      event_type: 'PASSWORD_CHANGED',
      actor_email: finalizedUser.email_address,
      actor_role: finalizedUser.role,
      target_email: finalizedUser.email_address,
      details: 'User changed default HR-assigned password on first login'
    });

    document.getElementById('force-password-modal')?.classList.add('hidden');
    window.showToast('Password updated! Welcome to REDONE Workspace.');
    await enterWorkspace();
  } catch (err) {
    if (errBox) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Update Password & Enter';
    }
  }
}

/**
 * Step 3: Enter Workspace & Subscribe to Live Realtime Updates
 */
async function enterWorkspace() {
  const user = window.AppState.currentUser;
  if (!user) return;

  document.getElementById('login-view')?.classList.add('hidden');
  document.getElementById('workspace-view')?.classList.remove('hidden');

  const nameEl = document.getElementById('current-user-name');
  const emailEl = document.getElementById('current-user-email');
  const roleEl = document.getElementById('current-user-role');

  if (nameEl) nameEl.textContent = user.employee_name || '';
  if (emailEl) emailEl.textContent = user.email_address || '';
  if (roleEl) roleEl.textContent = user.role || '';

  // Refresh latest role & status from Supabase while keeping existing 30-day expiry window
  if (window.AppState.supabase && user.id) {
    try {
      const { data: freshUser } = await window.AppState.supabase
        .from('mail_accounts')
        .select('id, employee_name, email_address, role, department, is_active')
        .eq('id', user.id)
        .maybeSingle();

      if (freshUser) {
        if (freshUser.is_active === false) {
          clearPersistentSession();
          window.AppState.currentUser = null;
          document.getElementById('workspace-view')?.classList.add('hidden');
          document.getElementById('login-view')?.classList.remove('hidden');
          window.showToast('Your account has been terminated by HR.');
          return;
        }
        Object.assign(user, freshUser);
        window.AppState.currentUser = user;
        try {
          const existingRaw = localStorage.getItem(SESSION_STORAGE_KEY);
          const existingExpiry = existingRaw ? JSON.parse(existingRaw).expiresAt : Date.now() + SESSION_MAX_AGE_MS;
          localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ user, expiresAt: existingExpiry }));
        } catch (e) {}
        if (nameEl) nameEl.textContent = user.employee_name || '';
        if (roleEl) roleEl.textContent = user.role || '';
      }
    } catch (e) {
      console.warn('Session role refresh skipped:', e);
    }
  }

  const userRole = String(user.role || '').trim().toLowerCase();
  const canViewAllTeamMail = userRole === 'hr' || userRole === 'admin';
  const allTeamNavBtn = document.getElementById('nav-all-team-mail');
  if (allTeamNavBtn) {
    allTeamNavBtn.classList.toggle('hidden', !canViewAllTeamMail);
  }
  if (!canViewAllTeamMail && window.AppState.activeFolder === 'all') {
    window.AppState.activeFolder = 'inbound';
  }

  if (typeof window.syncDomains === 'function') await window.syncDomains();
  if (typeof window.syncEmployees === 'function') await window.syncEmployees();
  if (typeof window.syncAuditLogs === 'function') await window.syncAuditLogs();
  if (typeof window.syncDrafts === 'function') await window.syncDrafts();
  if (typeof window.syncTeamChats === 'function') await window.syncTeamChats(true);
  await window.syncMessages();

  startLiveRealtimeStream();
  startSilentFastSync();
}

/**
 * Silent 0.8s Background Sync Loop for Live Chat & Mailbox
 */
function startSilentFastSync() {
  if (window.AppState.fastSyncTimer) {
    clearTimeout(window.AppState.fastSyncTimer);
    window.AppState.fastSyncTimer = null;
  }

  const updateNetIndicator = (online) => {
    const netText = document.getElementById('chat-net-text');
    const liveText = document.getElementById('live-sync-text');
    if (netText) netText.textContent = online ? '0.8s' : 'Paused';
    if (liveText) liveText.textContent = online ? 'Live' : 'Offline';
  };

  window.addEventListener('offline', () => {
    window.AppState.isOfflinePaused = true;
    updateNetIndicator(false);
  });

  window.addEventListener('online', () => {
    window.AppState.isOfflinePaused = false;
    updateNetIndicator(true);
    scheduleNext(100);
  });

  let tickCounter = 0;

  async function runTick() {
    if (!window.AppState.currentUser) return;

    if (!navigator.onLine || window.AppState.isOfflinePaused) {
      updateNetIndicator(false);
      scheduleNext(2500);
      return;
    }

    if (window.AppState.fastSyncInFlight) {
      scheduleNext(800);
      return;
    }

    window.AppState.fastSyncInFlight = true;
    try {
      if (typeof window.syncTeamChats === 'function') {
        await window.syncTeamChats(true);
      }

      tickCounter = (tickCounter + 1) % 4;
      if (tickCounter === 0) {
        await window.syncMessages(true);
      }

      updateNetIndicator(true);
      scheduleNext(800);
    } catch (err) {
      updateNetIndicator(false);
      scheduleNext(3500);
    } finally {
      window.AppState.fastSyncInFlight = false;
    }
  }

  function scheduleNext(delayMs) {
    if (!window.AppState.currentUser) return;
    window.AppState.fastSyncTimer = setTimeout(runTick, delayMs);
  }

  scheduleNext(800);
}

/**
 * Live Dynamic View: Subscribe to Supabase Realtime + Fallback Sync
 */
function startLiveRealtimeStream() {
  const liveText = document.getElementById('live-sync-text');

  if (window.AppState.supabase && !window.AppState.realtimeChannel) {
    window.AppState.realtimeChannel = window.AppState.supabase
      .channel('teammail-live-feed')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        () => {
          window.syncMessages(true);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'team_chats' },
        () => {
          if (typeof window.syncTeamChats === 'function') window.syncTeamChats(true);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mail_accounts' },
        () => {
          if (typeof window.syncEmployees === 'function') window.syncEmployees();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mail_audit_logs' },
        () => {
          if (typeof window.syncAuditLogs === 'function') window.syncAuditLogs();
        }
      )
      .subscribe((status) => {
        if (liveText) {
          liveText.textContent = status === 'SUBSCRIBED' ? 'Live' : 'Syncing';
        }
      });
  }
}

/**
 * Fetch Messages from Supabase AND Apps Script (merged & deduplicated)
 */
window.syncMessages = async function (silent = false) {
  try {
    let supabaseMsgs = [];
    let scriptMsgs = [];

    if (window.AppState.supabase) {
      const { data, error } = await window.AppState.supabase
        .from('messages')
        .select('*')
        .limit(300);

      if (!error && Array.isArray(data)) {
        supabaseMsgs = data;
      } else if (error && !silent) {
        console.warn('Supabase messages query warning:', error.message);
      }
    }

    if (window.AppState.config.appsScriptUrl) {
      try {
        const url = `${window.AppState.config.appsScriptUrl}?action=getMessages`;
        const res = await fetch(url);
        const json = await res.json();
        if (json.status === 'success' && Array.isArray(json.data)) {
          scriptMsgs = json.data;
        }
      } catch (e) {
        if (!silent) console.warn('Apps Script messages fallback warning:', e);
      }
    }

    const mergedMap = new Map();
    [...supabaseMsgs, ...scriptMsgs].forEach((m) => {
      if (!m) return;
      const key = m.id
        ? String(m.id)
        : `${m.direction || ''}|${m.sender || ''}|${m.recipient || ''}|${m.subject || ''}|${m.created_at || ''}`;
      if (!mergedMap.has(key)) {
        mergedMap.set(key, m);
      }
    });

    const combined = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );

    const prevSignature = JSON.stringify(window.AppState.messages.map((m) => m.id));
    const nextSignature = JSON.stringify(combined.map((m) => m.id));
    window.AppState.messages = combined;

    if (!silent || prevSignature !== nextSignature) {
      window.renderMessageList();
    }
  } catch (err) {
    if (!silent) console.error('Sync messages error:', err);
  }
};

/**
 * Render Filtered Message List (Inbound, Outbound, Drafts, or All Team Mail)
 */
window.renderMessageList = function () {
  const container = document.getElementById('message-list-container');
  const user = window.AppState.currentUser;
  if (!container || !user) return;

  const searchInput = document.getElementById('mail-search-input');
  const searchQuery = (searchInput?.value || '').toLowerCase();
  const userRole = String(user.role || '').trim().toLowerCase();
  const canViewAllTeamMail = userRole === 'hr' || userRole === 'admin';
  let folder = window.AppState.activeFolder;
  if (folder === 'all' && !canViewAllTeamMail) {
    folder = 'inbound';
    window.AppState.activeFolder = 'inbound';
  }
  const userEmail = (user.email_address || '').toLowerCase();

  const userInbox = window.AppState.messages.filter(
    (m) => m.direction === 'inbound' && (m.recipient || '').toLowerCase() === userEmail
  );
  const userSent = window.AppState.messages.filter(
    (m) => m.direction === 'outbound' && (m.sender || '').toLowerCase() === userEmail
  );
  const userDrafts = window.AppState.drafts || [];

  const countInbox = document.getElementById('count-inbox');
  const countSent = document.getElementById('count-sent');
  const countDrafts = document.getElementById('count-drafts');
  const countAll = document.getElementById('count-all');

  if (countInbox) countInbox.textContent = userInbox.length;
  if (countSent) countSent.textContent = userSent.length;
  if (countDrafts) countDrafts.textContent = userDrafts.length;
  if (countAll) countAll.textContent = canViewAllTeamMail ? window.AppState.messages.length : 0;

  if (folder === 'drafts') {
    let filteredDrafts = userDrafts;
    if (searchQuery) {
      filteredDrafts = filteredDrafts.filter(
        (d) =>
          (d.recipient_email || '').toLowerCase().includes(searchQuery) ||
          (d.subject || '').toLowerCase().includes(searchQuery) ||
          (d.body_text || '').toLowerCase().includes(searchQuery)
      );
    }

    if (filteredDrafts.length === 0) {
      container.innerHTML = `<div class="empty-state">No saved drafts.</div>`;
      return;
    }

    container.innerHTML = filteredDrafts
      .map((draft) => {
        const timeStr = draft.updated_at
          ? new Date(draft.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : '';
        return `
          <div class="message-item draft-item" data-draft-id="${escapeHtml(draft.id)}">
            <div class="msg-top-row">
              <span class="msg-sender" style="color:var(--warning);">[Draft] To: ${escapeHtml(draft.recipient_email || '(No recipient)')}</span>
              <span>${escapeHtml(timeStr)}</span>
            </div>
            <div class="msg-subject">${escapeHtml(draft.subject || '(No Subject)')}</div>
            <div class="msg-snippet">${escapeHtml((draft.body_text || '').slice(0, 70))}</div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.draft-item').forEach((el) => {
      el.addEventListener('click', () => {
        const draft = window.AppState.drafts.find((d) => String(d.id) === String(el.dataset.draftId));
        if (draft && typeof window.openDraftInCompose === 'function') {
          window.openDraftInCompose(draft);
        }
      });
    });
    return;
  }

  let filtered = [];
  if (folder === 'inbound') filtered = userInbox;
  else if (folder === 'outbound') filtered = userSent;
  else if (folder === 'all' && canViewAllTeamMail) filtered = window.AppState.messages;
  else filtered = userInbox;

  if (searchQuery) {
    filtered = filtered.filter(
      (m) =>
        (m.sender || '').toLowerCase().includes(searchQuery) ||
        (m.recipient || '').toLowerCase().includes(searchQuery) ||
        (m.subject || '').toLowerCase().includes(searchQuery)
    );
  }

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">No messages found in ${escapeHtml(folder)}.</div>`;
    return;
  }

  container.innerHTML = filtered
    .map((msg) => {
      const isSelected = window.AppState.selectedMessage && String(window.AppState.selectedMessage.id) === String(msg.id);
      const party = msg.direction === 'inbound' ? msg.sender : `To: ${msg.recipient}`;
      const timeStr = msg.created_at
        ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : '';
      const plainSnippet = (msg.body_html || '').replace(/<[^>]*>?/gm, '').slice(0, 70);

      return `
        <div class="message-item ${isSelected ? 'selected' : ''}" data-id="${escapeHtml(msg.id)}">
          <div class="msg-top-row">
            <span class="msg-sender">${escapeHtml(party)}</span>
            <span>${escapeHtml(timeStr)}</span>
          </div>
          <div class="msg-subject">${escapeHtml(msg.subject || '(No Subject)')}</div>
          <div class="msg-snippet">${escapeHtml(plainSnippet)}</div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('.message-item').forEach((el) => {
    el.addEventListener('click', () => {
      const msg = window.AppState.messages.find((m) => String(m.id) === String(el.dataset.id));
      if (msg) openMessageReader(msg);
    });
  });
};

/**
 * Display Selected Email in Right Reader Pane
 */
function openMessageReader(msg) {
  window.AppState.selectedMessage = msg;
  window.renderMessageList();

  document.getElementById('reader-empty')?.classList.add('hidden');
  document.getElementById('reader-content')?.classList.remove('hidden');

  const subjectEl = document.getElementById('reader-subject');
  const dirEl = document.getElementById('reader-direction-badge');
  const fromEl = document.getElementById('reader-from');
  const toEl = document.getElementById('reader-to');
  const dateEl = document.getElementById('reader-date');
  const bodyEl = document.getElementById('reader-body');

  if (subjectEl) subjectEl.textContent = msg.subject || '(No Subject)';
  if (dirEl) dirEl.textContent = (msg.direction || '').toUpperCase();
  if (fromEl) fromEl.textContent = msg.sender || '';
  if (toEl) toEl.textContent = msg.recipient || '';
  if (dateEl) dateEl.textContent = msg.created_at ? new Date(msg.created_at).toLocaleString() : '';
  if (bodyEl) bodyEl.innerHTML = msg.body_html || '<p>(No content)</p>';
}

/**
 * Delete currently viewed message from Supabase
 */
async function deleteSelectedMessage() {
  const msg = window.AppState.selectedMessage;
  if (!msg || !window.AppState.supabase) return;

  const { error } = await window.AppState.supabase
    .from('messages')
    .delete()
    .eq('id', msg.id);

  if (error) {
    window.showToast('Failed to delete message');
    return;
  }

  window.AppState.selectedMessage = null;
  document.getElementById('reader-content')?.classList.add('hidden');
  document.getElementById('reader-empty')?.classList.remove('hidden');
  window.showToast('Message deleted');
  await window.syncMessages();
}

/**
 * Initialize Event Listeners on Page Load
 */
document.addEventListener('DOMContentLoaded', async () => {
  applyBrandingAssets();
  await loadVercelEnvironment();
  syncAppsScriptBranding();

  // Restore 1-month persistent session on page refresh
  const savedUser = loadPersistentSession();
  if (savedUser) {
    window.AppState.currentUser = savedUser;
    await enterWorkspace();
  }

  const loginForm = document.getElementById('login-form');
  if (loginForm) loginForm.addEventListener('submit', handleLogin);

  const forcePwForm = document.getElementById('force-password-form');
  if (forcePwForm) forcePwForm.addEventListener('submit', handleForcePasswordSubmit);

  const forcePwCancelBtn = document.getElementById('force-pw-cancel-btn');
  if (forcePwCancelBtn) {
    forcePwCancelBtn.addEventListener('click', () => {
      window.AppState.pendingPasswordUser = null;
      document.getElementById('force-password-modal')?.classList.add('hidden');
    });
  }

  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      clearPersistentSession();
      window.AppState.currentUser = null;
      if (window.AppState.pollInterval) {
        clearInterval(window.AppState.pollInterval);
        window.AppState.pollInterval = null;
      }
      if (window.AppState.fastSyncTimer) {
        clearTimeout(window.AppState.fastSyncTimer);
        window.AppState.fastSyncTimer = null;
      }
      document.getElementById('workspace-view')?.classList.add('hidden');
      document.getElementById('login-view')?.classList.remove('hidden');
    });
  }

  document.querySelectorAll('.nav-link[data-folder]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetFolder = btn.dataset.folder;
      const role = String(window.AppState.currentUser?.role || '').trim().toLowerCase();
      if (targetFolder === 'all' && role !== 'hr' && role !== 'admin') {
        window.showToast('Access restricted to HR & Admin');
        return;
      }

      document.querySelectorAll('.nav-link[data-folder]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      window.AppState.activeFolder = targetFolder;

      const mailListPane = document.getElementById('mail-list-pane');
      const mailReaderPane = document.getElementById('message-reader-column');
      const chatPane = document.getElementById('team-chat-pane');

      if (targetFolder === 'chat') {
        mailListPane?.classList.add('hidden');
        mailReaderPane?.classList.add('hidden');
        chatPane?.classList.remove('hidden');
        if (typeof window.renderChatRoster === 'function') window.renderChatRoster();
        return;
      }

      chatPane?.classList.add('hidden');
      mailListPane?.classList.remove('hidden');
      mailReaderPane?.classList.remove('hidden');

      const titles = { inbound: 'Inbox', outbound: 'Sent', drafts: 'Drafts', all: 'All Team Mail' };
      const folderTitle = document.getElementById('folder-title');
      if (folderTitle) folderTitle.textContent = titles[targetFolder] || 'Mailbox';
      window.renderMessageList();
    });
  });

  // Self-Service Password Change Modal Handlers
  const openChangePwBtn = document.getElementById('open-change-pw-btn');
  const userChangePwModal = document.getElementById('user-change-pw-modal');
  const userChangePwForm = document.getElementById('user-change-pw-form');

  openChangePwBtn?.addEventListener('click', () => {
    userChangePwForm?.reset();
    document.getElementById('user-change-pw-feedback')?.classList.add('hidden');
    userChangePwModal?.classList.remove('hidden');
  });

  document.getElementById('close-user-change-pw-btn')?.addEventListener('click', () => {
    userChangePwModal?.classList.add('hidden');
  });
  document.getElementById('cancel-user-change-pw-btn')?.addEventListener('click', () => {
    userChangePwModal?.classList.add('hidden');
  });

  userChangePwForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = window.AppState.currentUser;
    if (!user || !window.AppState.supabase) return;

    const currentPw = (document.getElementById('user-current-pw')?.value || '').trim();
    const newPw = (document.getElementById('user-new-pw')?.value || '').trim();
    const confirmPw = (document.getElementById('user-confirm-new-pw')?.value || '').trim();
    const feedback = document.getElementById('user-change-pw-feedback');
    const submitBtn = document.getElementById('submit-user-change-pw-btn');

    if (feedback) feedback.classList.add('hidden');

    if (newPw.length < 6) {
      if (feedback) {
        feedback.textContent = 'New password must be at least 6 characters.';
        feedback.className = 'alert-box error';
        feedback.classList.remove('hidden');
      }
      return;
    }

    if (newPw !== confirmPw) {
      if (feedback) {
        feedback.textContent = 'New passwords do not match.';
        feedback.className = 'alert-box error';
        feedback.classList.remove('hidden');
      }
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Updating...';
    }

    try {
      const { data: account, error: fetchErr } = await window.AppState.supabase
        .from('mail_accounts')
        .select('password')
        .eq('id', user.id)
        .single();

      if (fetchErr || !account) throw new Error('Could not verify account.');
      if (String(account.password || '').trim() !== currentPw) {
        throw new Error('Current password is incorrect.');
      }

      const { error: updateErr } = await window.AppState.supabase
        .from('mail_accounts')
        .update({ password: newPw, must_change_password: false })
        .eq('id', user.id);

      if (updateErr) throw new Error(updateErr.message);

      await window.recordAuditLog({
        event_type: 'PASSWORD_CHANGED',
        actor_email: user.email_address,
        actor_role: user.role,
        target_email: user.email_address,
        details: 'User updated their account password from workspace settings'
      });

      userChangePwModal?.classList.add('hidden');
      window.showToast('Password updated successfully!');
    } catch (err) {
      if (feedback) {
        feedback.textContent = err.message;
        feedback.className = 'alert-box error';
        feedback.classList.remove('hidden');
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Update Password';
      }
    }
  });

  const searchInput = document.getElementById('mail-search-input');
  if (searchInput) searchInput.addEventListener('input', window.renderMessageList);

  const refreshBtn = document.getElementById('refresh-mail-btn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      await window.syncMessages();
      window.showToast('Mailbox synced');
    });
  }

  const copyMyEmailBtn = document.getElementById('copy-my-email-btn');
  if (copyMyEmailBtn) {
    copyMyEmailBtn.addEventListener('click', () => {
      if (window.AppState.currentUser) {
        window.copyToClipboard(window.AppState.currentUser.email_address, 'Your email ID copied!');
      }
    });
  }

  const copySenderBtn = document.getElementById('copy-sender-btn');
  if (copySenderBtn) {
    copySenderBtn.addEventListener('click', () => {
      if (window.AppState.selectedMessage) {
        window.copyToClipboard(window.AppState.selectedMessage.sender, 'Sender address copied!');
      }
    });
  }

  const deleteMsgBtn = document.getElementById('delete-msg-btn');
  if (deleteMsgBtn) {
    deleteMsgBtn.addEventListener('click', () => {
      if (deleteMsgBtn.dataset.confirmed !== 'true') {
        deleteMsgBtn.dataset.confirmed = 'true';
        deleteMsgBtn.textContent = 'Confirm Delete?';
        setTimeout(() => {
          deleteMsgBtn.dataset.confirmed = 'false';
          deleteMsgBtn.textContent = 'Delete';
        }, 3000);
        return;
      }
      deleteMsgBtn.dataset.confirmed = 'false';
      deleteMsgBtn.textContent = 'Delete';
      deleteSelectedMessage();
    });
  }
});
