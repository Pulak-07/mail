/**
 * ============================================================================
 * TEAMMAIL CORE FRONTEND CONTROLLER (app.js)
 * - Fetches Vercel Environment Secrets via /api/config
 * - Initializes Supabase Client (using SUPABASE_URL & SUPABASE_ANON_KEY)
 * - Handles Login, Live Realtime Sync, Folder Filtering, and Message Reading
 * ============================================================================
 */

window.AppState = {
  // Paste your custom Favicon and Logo URLs below whenever ready
  branding: {
    FAVICON_URL: '', // e.g., 'https://yourdomain.com/favicon.png'
    LOGO_URL: ''     // e.g., 'https://yourdomain.com/logo.png'
  },
  config: {
    supabaseUrl: 'https://cmbcijdgxpgrpcdqdnly.supabase.co',
    supabaseAnonKey: 'sb_publishable_Esyn9Spn0FlArc66d-ukmw_YIjNlKM4',
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbyF2jveAWmTwLgTMbX7dJia0H75miMBSj5oNt09_phaFAzZteI0CJva4gQKenLyGYCM/exec',
    mailDomain: 'pulakchakma.info.mp',
    mailDomains: ['pulakchakma.dev.cv', 'sec-a-bnsck27.info.mp']
  },
  supabase: null,
  realtimeChannel: null,
  pollInterval: null,
  currentUser: null,
  domains: [],
  employees: [],
  messages: [],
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
    toast.remove();
  }, 3500);
};

/**
 * Apply Custom Favicon & Logo if provided in AppState.branding
 */
function applyBrandingAssets() {
  const { FAVICON_URL, LOGO_URL } = window.AppState.branding;

  if (FAVICON_URL && FAVICON_URL.trim() !== '') {
    const faviconEl = document.getElementById('app-favicon');
    if (faviconEl) faviconEl.href = FAVICON_URL.trim();
  }

  if (LOGO_URL && LOGO_URL.trim() !== '') {
    const loginLogo = document.getElementById('login-brand-logo');
    const sidebarLogo = document.getElementById('sidebar-brand-logo');
    const loginSlot = document.getElementById('login-logo-slot');
    const sidebarSlot = document.getElementById('sidebar-logo-slot');
    const loginPlaceholder = document.getElementById('login-logo-placeholder');
    const sidebarPlaceholder = document.getElementById('sidebar-logo-placeholder');

    if (loginLogo) {
      loginLogo.src = LOGO_URL.trim();
      loginLogo.classList.remove('hidden');
      loginSlot?.classList.add('has-logo');
      loginPlaceholder?.classList.add('hidden');
    }
    if (sidebarLogo) {
      sidebarLogo.src = LOGO_URL.trim();
      sidebarLogo.classList.remove('hidden');
      sidebarSlot?.classList.add('has-logo');
      sidebarPlaceholder?.classList.add('hidden');
    }
  }
}

/**
 * Utility: Copy text safely to clipboard
 */
window.copyToClipboard = function (text, label = 'Copied to clipboard') {
  const temp = document.createElement('textarea');
  temp.value = text;
  document.body.appendChild(temp);
  temp.select();
  document.execCommand('copy');
  document.body.removeChild(temp);
  window.showToast(label);
};

/**
 * Utility: Escape HTML characters for safe UI rendering
 */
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
  try {
    const res = await fetch('/api/config?t=' + Date.now());
    const text = await res.text();
    const rawDomains = Array.isArray(cfg.mailDomains) && cfg.mailDomains.length > 0
      ? cfg.mailDomains
      : [(cfg.mailDomain || 'yourdomain.com').trim()];

    window.AppState.config = {
      supabaseUrl: (cfg.supabaseUrl || '').trim(),
      supabaseAnonKey: (cfg.supabaseAnonKey || '').trim(),
      appsScriptUrl: (cfg.appsScriptUrl || '').trim(),
      mailDomain: rawDomains[0],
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
    const loginEmailInput = document.getElementById('login-email');

    if (activeDomainTag) activeDomainTag.textContent = domainText;
    if (loginEmailInput) loginEmailInput.placeholder = `hr@${window.AppState.config.mailDomain}`;

    if (window.supabase && window.AppState.config.supabaseUrl && window.AppState.config.supabaseAnonKey) {
      window.AppState.supabase = window.supabase.createClient(
        window.AppState.config.supabaseUrl,
        window.AppState.config.supabaseAnonKey
      );
    }

    if (!window.AppState.config.supabaseUrl || !window.AppState.config.supabaseAnonKey) {
      banner.textContent = 'Missing SUPABASE_URL or SUPABASE_ANON_KEY in Vercel Environment Variables.';
      banner.className = 'alert-box error';
    } else if (!window.AppState.config.appsScriptUrl) {
      banner.textContent = 'Missing APPS_SCRIPT_URL in Vercel Environment Variables.';
      banner.className = 'alert-box error';
    } else {
      banner.textContent = `Connected: ${rawDomains.join(', ')}`;
      banner.className = 'alert-box success';
    }
  } catch (err) {
    console.error('Config load error:', err);
    banner.textContent = `Config Error: ${err.message}`;
    banner.className = 'alert-box error';
  }
}

/**
 * Step 2: Handle Employee Login directly via Supabase (fast & zero CORS issues)
 */
async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim().toLowerCase();
  const pin = document.getElementById('login-pin').value.trim();
  const errBox = document.getElementById('login-error');
  const btn = document.getElementById('login-submit-btn');

  errBox.classList.add('hidden');
  btn.disabled = true;
  btn.textContent = 'Authenticating...';

  try {
    if (!window.AppState.supabase) {
      throw new Error('Supabase not connected. Check Vercel Environment Variables & redeploy.');
    }

    const { data, error } = await window.AppState.supabase
      .from('mail_accounts')
      .select('id, employee_name, email_address, role, department, is_active')
      .eq('email_address', email)
      .eq('access_pin', pin)
      .limit(1);

    if (error) {
      throw new Error(error.message);
    }

    if (!data || data.length === 0) {
      throw new Error('Invalid company email address or security PIN.');
    }

    const user = data[0];
    if (user.is_active === false) {
      throw new Error('Your account has been terminated by HR.');
    }

    window.AppState.currentUser = user;
    sessionStorage.setItem('teammail_user', JSON.stringify(user));
    enterWorkspace();
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sign In to Mailbox';
  }
}

/**
 * Step 3: Enter Workspace & Sync Data + Subscribe to Live Realtime Updates
 */
async function enterWorkspace() {
  const user = window.AppState.currentUser;
  if (!user) return;

  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('workspace-view').classList.remove('hidden');

  document.getElementById('current-user-name').textContent = user.employee_name;
  document.getElementById('current-user-email').textContent = user.email_address;
  document.getElementById('current-user-role').textContent = user.role;

  if (typeof window.syncDomains === 'function') {
    await window.syncDomains();
  }
  if (typeof window.syncEmployees === 'function') {
    await window.syncEmployees();
  }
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
            const userEmail = window.AppState.currentUser?.email_address?.toLowerCase();
            if (msg.direction === 'inbound' && msg.recipient?.toLowerCase() === userEmail) {
              window.showToast(`New mail from ${msg.sender}: ${msg.subject}`);
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mail_accounts' },
        () => {
          if (typeof window.syncEmployees === 'function') {
            window.syncEmployees();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mail_domains' },
        () => {
          if (typeof window.syncDomains === 'function') {
            window.syncDomains();
          }
        }
      )
      .subscribe((status) => {
        if (liveText) {
          liveText.textContent = status === 'SUBSCRIBED' ? 'Live View Connected' : 'Live Syncing...';
        }
      });
  }

  if (!window.AppState.pollInterval) {
    window.AppState.pollInterval = setInterval(() => {
      if (window.AppState.currentUser) {
        window.syncMessages();
      }
    }, 15000);
  }
}

/**
 * Fetch Messages directly from Supabase (or fallback to Apps Script)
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
        renderMessageList();
        return;
      }
    }

    const url = `${window.AppState.config.appsScriptUrl}?action=getMessages`;
    const res = await fetch(url);
    const json = await res.json();
    if (json.status === 'success') {
      window.AppState.messages = json.data;
      renderMessageList();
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
  const searchQuery = document.getElementById('mail-search-input').value.toLowerCase();
  const user = window.AppState.currentUser;
  const folder = window.AppState.activeFolder;

  const userInbox = window.AppState.messages.filter(
    (m) => m.direction === 'inbound' && m.recipient.toLowerCase() === user.email_address.toLowerCase()
  );
  const userSent = window.AppState.messages.filter(
    (m) => m.direction === 'outbound' && m.sender.toLowerCase() === user.email_address.toLowerCase()
  );

  document.getElementById('count-inbox').textContent = userInbox.length;
  document.getElementById('count-sent').textContent = userSent.length;
  document.getElementById('count-all').textContent = window.AppState.messages.length;

  let filtered = [];
  if (folder === 'inbound') filtered = userInbox;
  else if (folder === 'outbound') filtered = userSent;
  else filtered = window.AppState.messages;

  if (searchQuery) {
    filtered = filtered.filter(
      (m) =>
        (m.subject || '').toLowerCase().includes(searchQuery) ||
        (m.sender || '').toLowerCase().includes(searchQuery) ||
        (m.recipient || '').toLowerCase().includes(searchQuery)
    );
  }

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">No messages found in ${folder}.</div>`;
    return;
  }

  container.innerHTML = filtered
    .map((msg) => {
      const isSelected = window.AppState.selectedMessage && window.AppState.selectedMessage.id === msg.id;
      const party = msg.direction === 'inbound' ? msg.sender : `To: ${msg.recipient}`;
      const timeStr = new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const plainSnippet = (msg.body_html || '').replace(/<[^>]*>?/gm, '').slice(0, 70);

      return `
        <div class="message-item ${isSelected ? 'selected' : ''}" data-id="${msg.id}">
          <div class="msg-top-row">
            <span class="msg-sender">${escapeHtml(party)}</span>
            <span>${timeStr}</span>
          </div>
          <div class="msg-subject">${escapeHtml(msg.subject || '(No Subject)')}</div>
          <div class="msg-snippet">${escapeHtml(plainSnippet)}</div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('.message-item').forEach((el) => {
    el.addEventListener('click', () => {
      const msg = window.AppState.messages.find((m) => m.id === el.dataset.id);
      if (msg) openMessageReader(msg);
    });
  });
};

/**
 * Display Selected Email in Right Reader Pane
 */
function openMessageReader(msg) {
  window.AppState.selectedMessage = msg;
  renderMessageList();

  document.getElementById('reader-empty').classList.add('hidden');
  document.getElementById('reader-content').classList.remove('hidden');

  document.getElementById('reader-subject').textContent = msg.subject || '(No Subject)';
  document.getElementById('reader-direction-badge').textContent = msg.direction.toUpperCase();
  document.getElementById('reader-from').textContent = msg.sender;
  document.getElementById('reader-to').textContent = msg.recipient;
  document.getElementById('reader-date').textContent = new Date(msg.created_at).toLocaleString();
  document.getElementById('reader-body').innerHTML = msg.body_html || '<p>(No content)</p>';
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
  document.getElementById('reader-content').classList.add('hidden');
  document.getElementById('reader-empty').classList.remove('hidden');
  window.showToast('Message deleted');
  await window.syncMessages();
}

/**
 * Initialize Event Listeners on Page Load
 */
document.addEventListener('DOMContentLoaded', async () => {
  applyBrandingAssets();
  await loadVercelEnvironment();

  // Restore existing session if user already logged in
  const savedUser = sessionStorage.getItem('teammail_user');
  if (savedUser) {
    try {
      window.AppState.currentUser = JSON.parse(savedUser);
      enterWorkspace();
    } catch (e) {
      sessionStorage.removeItem('teammail_user');
    }
  }

  document.getElementById('login-form').addEventListener('submit', handleLogin);

  document.getElementById('logout-btn').addEventListener('click', () => {
    sessionStorage.removeItem('teammail_user');
    window.AppState.currentUser = null;
    if (window.AppState.pollInterval) {
      clearInterval(window.AppState.pollInterval);
      window.AppState.pollInterval = null;
    }
    document.getElementById('workspace-view').classList.add('hidden');
    document.getElementById('login-view').classList.remove('hidden');
  });

  // Folder switching (Inbox / Sent / All Team Mail)
  document.querySelectorAll('.nav-link[data-folder]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-link[data-folder]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      window.AppState.activeFolder = btn.dataset.folder;

      const titles = { inbound: 'Inbox', outbound: 'Sent', all: 'All Team Mail' };
      document.getElementById('folder-title').textContent = titles[btn.dataset.folder] || 'Mailbox';
      renderMessageList();
    });
  });

  document.getElementById('mail-search-input').addEventListener('input', renderMessageList);

  document.getElementById('refresh-mail-btn').addEventListener('click', async () => {
    await window.syncMessages();
    window.showToast('Mailbox synced');
  });

  document.getElementById('copy-my-email-btn').addEventListener('click', () => {
    if (window.AppState.currentUser) {
      window.copyToClipboard(window.AppState.currentUser.email_address, 'Your email ID copied!');
    }
  });

  document.getElementById('copy-sender-btn').addEventListener('click', () => {
    if (window.AppState.selectedMessage) {
      window.copyToClipboard(window.AppState.selectedMessage.sender, 'Sender address copied!');
    }
  });

  const deleteMsgBtn = document.getElementById('delete-msg-btn');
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
});
