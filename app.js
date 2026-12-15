/**
 * ============================================================================
 * REDONE MAIL CORE FRONTEND CONTROLLER (app.js)
 * - Fetches environment secrets via /api/config with built-in fallbacks
 * - Initializes Supabase Client & Realtime Sync
 * - Enforces mandatory first-login password change for HR-assigned accounts
 * - Provides global Audit Logging helper (`window.recordAuditLog`)
 * ============================================================================
 */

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
  currentUser: null,
  pendingPasswordUser: null,
  domains: [],
  employees: [],
  messages: [],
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
 * Global Audit Log Recorder (tracks mail assignments, password changes, & sent emails)
 */
window.recordAuditLog = async function ({
  event_type,
  actor_email,
  actor_role,
  target_email = '',
  sender_used = '',
  recipient_email = '',
  subject = '',
  details = ''
}) {
  const currentUser = window.AppState.currentUser || {};
  const entry = {
    event_type: event_type || 'SYSTEM_EVENT',
    actor_email: actor_email || currentUser.email_address || 'system',
    actor_role: actor_role || currentUser.role || 'system',
    target_email: target_email || '',
    sender_used: sender_used || '',
    recipient_email: recipient_email || '',
    subject: subject || '',
    details: details || '',
    created_at: new Date().toISOString()
  };

  try {
    if (window.AppState.supabase) {
      const { error } = await window.AppState.supabase
        .from('mail_audit_logs')
        .insert([entry]);

      if (error) {
        console.warn('Supabase audit log insert failed (check schema_update.sql):', error.message);
      }
    }

    // Also keep local session cache updated immediately
    window.AppState.auditLogs = [entry, ...(window.AppState.auditLogs || [])];
    if (typeof window.renderAuditLogsTable === 'function') {
      window.renderAuditLogsTable();
    }
  } catch (err) {
    console.warn('Audit log fallback:', err);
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
 * - Checks `must_change_password` flag for newly assigned or HR-reset accounts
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

    // Check if HR assigned a default password or triggered a reset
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
    sessionStorage.setItem('teammail_user', JSON.stringify(user));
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
    sessionStorage.setItem('teammail_user', JSON.stringify(finalizedUser));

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

  const userRole = String(user.role || '').toLowerCase();
  const canViewAllTeamMail = userRole === 'admin' || userRole === 'hr';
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
  await window.syncMessages();

  startLiveRealtimeStream();
}

/**
 * Live Dynamic View: Subscribe to Supabase Realtime + 15s Background Sync
 */
function startLiveRealtimeStream() {
  const liveText = document.getElementById('live-sync-text');

  if (window.AppState.supabase && !window.AppState.realtimeChannel) {
    window.AppState.realtimeChannel = window.AppState.supabase
      .channel('teammail-live-feed')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        (payload) => {
          window.syncMessages();
          if (payload.eventType === 'INSERT' && payload.new) {
            const msg = payload.new;
            const userEmail = (window.AppState.currentUser?.email_address || '').toLowerCase();
            if (msg.direction === 'inbound' && (msg.recipient || '').toLowerCase() === userEmail) {
              window.showToast(`New mail from ${msg.sender}: ${msg.subject}`);
            }
          }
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

  if (!window.AppState.pollInterval) {
    window.AppState.pollInterval = setInterval(() => {
      if (window.AppState.currentUser) window.syncMessages();
    }, 15000);
  }
}

/**
 * Fetch Messages directly from Supabase
 */
window.syncMessages = async function () {
  try {
    if (window.AppState.supabase) {
      const { data, error } = await window.AppState.supabase
        .from('messages')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);

      if (!error && data) {
        window.AppState.messages = data;
        window.renderMessageList();
        return;
      }
    }

    if (window.AppState.config.appsScriptUrl) {
      const url = `${window.AppState.config.appsScriptUrl}?action=getMessages`;
      const res = await fetch(url);
      const json = await res.json();
      if (json.status === 'success' && Array.isArray(json.data)) {
        window.AppState.messages = json.data;
        window.renderMessageList();
      }
    }
  } catch (err) {
    console.error('Sync messages error:', err);
  }
};

/**
 * Render Filtered Message List for Current Employee
 */
window.renderMessageList = function () {
  const container = document.getElementById('message-list-container');
  const user = window.AppState.currentUser;
  if (!container || !user) return;

  const searchInput = document.getElementById('mail-search-input');
  const searchQuery = (searchInput?.value || '').toLowerCase();
  const userRole = String(user.role || '').toLowerCase();
  const canViewAllTeamMail = userRole === 'admin' || userRole === 'hr';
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

  const countInbox = document.getElementById('count-inbox');
  const countSent = document.getElementById('count-sent');
  const countAll = document.getElementById('count-all');

  if (countInbox) countInbox.textContent = userInbox.length;
  if (countSent) countSent.textContent = userSent.length;
  if (countAll) countAll.textContent = canViewAllTeamMail ? window.AppState.messages.length : 0;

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

  const savedUser = sessionStorage.getItem('teammail_user');
  if (savedUser) {
    try {
      window.AppState.currentUser = JSON.parse(savedUser);
      await enterWorkspace();
    } catch (e) {
      sessionStorage.removeItem('teammail_user');
    }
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
      sessionStorage.removeItem('teammail_user');
      window.AppState.currentUser = null;
      if (window.AppState.pollInterval) {
        clearInterval(window.AppState.pollInterval);
        window.AppState.pollInterval = null;
      }
      document.getElementById('workspace-view')?.classList.add('hidden');
      document.getElementById('login-view')?.classList.remove('hidden');
    });
  }

  document.querySelectorAll('.nav-link[data-folder]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetFolder = btn.dataset.folder;
      const role = String(window.AppState.currentUser?.role || '').toLowerCase();
      if (targetFolder === 'all' && role !== 'admin' && role !== 'hr') {
        window.showToast('Access restricted to Admin & HR');
        return;
      }

      document.querySelectorAll('.nav-link[data-folder]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      window.AppState.activeFolder = targetFolder;

      const titles = { inbound: 'Inbox', outbound: 'Sent', all: 'All Team Mail' };
      const folderTitle = document.getElementById('folder-title');
      if (folderTitle) folderTitle.textContent = titles[targetFolder] || 'Mailbox';
      window.renderMessageList();
    });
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
