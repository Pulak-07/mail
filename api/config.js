/**
 * ============================================================================
 * TEAMMAIL CORE FRONTEND CONTROLLER (app.js)
 * - Fetches Vercel Environment Secrets via /api/config
 * - Initializes Supabase Client (using SUPABASE_URL & SUPABASE_ANON_KEY)
 * - Handles Login, Folder Filtering (Inbox/Sent), and Message Reading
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
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbwcLWoPYrJn4hddAh_CjQRYBgM_bitEYYI96Y0KiYNpDUSZtEEuWzhtDehg9srU6rR4/exec',
    mailDomain: 'pulakchakma.info.mp'
  },
  supabase: null,
  realtimeChannel: null,
  currentUser: null,
  employees: [],
  messages: [],
  activeFolder: 'inbound',
  selectedMessage: null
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
    const defaultDot = document.getElementById('sidebar-default-dot');

    if (loginLogo) {
      loginLogo.src = LOGO_URL.trim();
      loginLogo.classList.remove('hidden');
    }
    if (sidebarLogo) {
      sidebarLogo.src = LOGO_URL.trim();
      sidebarLogo.classList.remove('hidden');
    }
    if (defaultDot) {
      defaultDot.classList.add('hidden');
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

  await Promise.all([
    window.syncEmployees(),
    window.syncMessages()
  ]);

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
          window.syncEmployees();
        }
      )
      .subscribe((status) => {
        if (liveText) {
          liveText.textContent = status === 'SUBSCRIBED' ? 'Live View Connected' : 'Live Syncing...';
        }
      });
  }

  // Fallback polling every 15s to guarantee live freshness
  if (!window.AppState.pollInterval) {
    window.AppState.pollInterval = setInterval(() => {
      if (window.AppState.currentUser) {
        window.syncMessages();
      }
    }, 15000);
  }
}

/**
 * Step 2: Handle Employee Login via Apps Script API
 */
async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const pin = document.getElementById('login-pin').value.trim();
  const errBox = document.getElementById('login-error');
  const btn = document.getElementById('login-submit-btn');

  errBox.classList.add('hidden');
  btn.disabled = true;
  btn.textContent = 'Authenticating...';

  try {
    const res = await fetch(window.AppState.config.appsScriptUrl, {
      method: 'POST',
      body: JSON.stringify({ action: 'login', email, pin })
    });
    const data = await res.json();

    if (data.status !== 'success') {
      throw new Error(data.message || 'Login failed');
    }

    window.AppState.currentUser = data.user;
    sessionStorage.setItem('teammail_user', JSON.stringify(data.user));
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
 * Step 3: Enter Workspace & Sync Data
 */
async function enterWorkspace() {
  const user = window.AppState.currentUser;
  if (!user) return;

  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('workspace-view').classList.remove('hidden');

  document.getElementById('current-user-name').textContent = user.employee_name;
  document.getElementById('current-user-email').textContent = user.email_address;
  document.getElementById('current-user-role').textContent = user.role;

  await Promise.all([
    window.syncEmployees(),
    window.syncMessages()
  ]);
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

    // Fallback to Apps Script GET endpoint
    const url = `${window.AppState.config.appsScriptUrl}?action=getMessages`;
    const res = await fetch(url);
    const json = await res.json();
    if (json.status === 'success') {
      window.AppState.messages = json.data;
      renderMessageList();
    }
  } catch (err) {
    console.error('Sync messages error:', err);
    window.showToast('Failed to sync messages.');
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

  // Filter messages relevant to logged-in user (Admins/HR can see all in 'all' tab)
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

  // Attach click handlers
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

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/**
 * Bootstrap Event Listeners on DOM Ready
 */
document.addEventListener('DOMContentLoaded', async () => {
  applyBrandingAssets();
  await loadVercelEnvironment();

  // Restore session if active
  const savedUser = sessionStorage.getItem('teammail_user');
  if (savedUser) {
    window.AppState.currentUser = JSON.parse(savedUser);
    enterWorkspace();
  }

  document.getElementById('login-form').addEventListener('submit', handleLogin);

  document.getElementById('logout-btn').addEventListener('click', () => {
    sessionStorage.removeItem('teammail_user');
    window.AppState.currentUser = null;
    if (window.AppState.realtimeChannel && window.AppState.supabase) {
      window.AppState.supabase.removeChannel(window.AppState.realtimeChannel);
      window.AppState.realtimeChannel = null;
    }
    document.getElementById('workspace-view').classList.add('hidden');
    document.getElementById('login-view').classList.remove('hidden');
  });

  // Copy Current User Email ID
  document.getElementById('copy-my-email-btn').addEventListener('click', () => {
    if (window.AppState.currentUser) {
      window.copyToClipboard(
        window.AppState.currentUser.email_address,
        `Copied ${window.AppState.currentUser.email_address}`
      );
    }
  });

  // Copy Sender Email from Reader
  document.getElementById('copy-sender-btn').addEventListener('click', () => {
    const msg = window.AppState.selectedMessage;
    if (msg) {
      window.copyToClipboard(msg.sender, `Copied ${msg.sender}`);
    }
  });

  // Delete Message from Supabase
  document.getElementById('delete-msg-btn').addEventListener('click', async () => {
    const msg = window.AppState.selectedMessage;
    if (!msg) return;

    try {
      if (window.AppState.supabase) {
        await window.AppState.supabase.from('messages').delete().eq('id', msg.id);
      }
      window.AppState.messages = window.AppState.messages.filter((m) => m.id !== msg.id);
      window.AppState.selectedMessage = null;
      document.getElementById('reader-content').classList.add('hidden');
      document.getElementById('reader-empty').classList.remove('hidden');
      renderMessageList();
      window.showToast('Message deleted');
    } catch (err) {
      window.showToast('Could not delete message');
    }
  });

  // Folder Navigation
  document.querySelectorAll('.nav-link[data-folder]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-link[data-folder]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      window.AppState.activeFolder = btn.dataset.folder;
      document.getElementById('folder-title').textContent = btn.querySelector('span').textContent;
      renderMessageList();
    });
  });

  document.getElementById('refresh-mail-btn').addEventListener('click', () => {
    window.syncMessages();
    window.showToast('Mailbox synced');
  });

  document.getElementById('mail-search-input').addEventListener('input', renderMessageList);
});
