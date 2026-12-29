/**
 * REDONE Mail — Enhancements
 * - Cloudflare Turnstile login verification
 * - Gmail-like rich HTML signature paste
 * - User Designation persistence & display
 * - Edit Mail / Draft quick-load into Compose modal
 */
(function () {
  'use strict';

  // 1. Cloudflare Turnstile callbacks
  window.onTurnstileSuccess = function (token) {
    const tokenInput = document.getElementById('turnstile-token');
    const errBox = document.getElementById('login-error');
    if (tokenInput) tokenInput.value = token || '';
    if (errBox && errBox.textContent.includes('human verification')) {
      errBox.classList.add('hidden');
      errBox.textContent = '';
    }
  };

  window.onTurnstileExpired = function () {
    const tokenInput = document.getElementById('turnstile-token');
    if (tokenInput) tokenInput.value = '';
  };

  document.addEventListener('DOMContentLoaded', () => {
    // Gate login form on Turnstile token when widget is present
    const loginForm = document.getElementById('login-form');
    if (loginForm) {
      loginForm.addEventListener(
        'submit',
        (e) => {
          const widget = document.getElementById('cf-turnstile-login');
          const tokenInput = document.getElementById('turnstile-token');
          const errBox = document.getElementById('login-error');
          if (widget && tokenInput && !tokenInput.value.trim()) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (errBox) {
              errBox.textContent = 'Please complete the Cloudflare human verification.';
              errBox.classList.remove('hidden');
            }
          }
        },
        true
      );
    }

    // 2. Gmail-like Rich Signature Paste & Designation
    const pasteBox = document.getElementById('personal-sig-paste-box');
    const sigEditor = document.getElementById('personal-sig-editor');
    const sigPreview = document.getElementById('personal-sig-modal-preview');
    const designationInput = document.getElementById('personal-designation-input');
    const userSigForm = document.getElementById('user-sig-form');

    function syncPasteToEditor() {
      if (!pasteBox || !sigEditor) return;
      const html = pasteBox.innerHTML.trim();
      sigEditor.value = html;
      sigEditor.dispatchEvent(new Event('input', { bubbles: true }));
      if (sigPreview) sigPreview.innerHTML = html;
    }

    if (pasteBox) {
      pasteBox.addEventListener('input', syncPasteToEditor);
      pasteBox.addEventListener('paste', () => {
        setTimeout(syncPasteToEditor, 0);
      });
    }

    function getActiveEmailKey() {
      return getUserEmail();
    }

    if (designationInput) {
      const saved = localStorage.getItem('redone_designation_' + getActiveEmailKey());
      if (saved) designationInput.value = saved;
    }

    if (userSigForm && designationInput) {
      userSigForm.addEventListener('submit', () => {
        const val = designationInput.value.trim();
        localStorage.setItem('redone_designation_' + getActiveEmailKey(), val);
      });
    }

    // 3. Edit Mail button in Message Reader
    const readerHeader = document.querySelector('#message-reader-column .reader-actions, #reader-actions');
    if (readerHeader && !document.getElementById('edit-mail-btn')) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.id = 'edit-mail-btn';
      editBtn.className = 'btn btn-ghost btn-sm';
      editBtn.textContent = 'Edit';
      editBtn.title = 'Edit this message in Compose';
      editBtn.addEventListener('click', () => {
        const subject = document.getElementById('reader-subject')?.textContent?.trim() || '';
        const to = document.getElementById('reader-to')?.textContent?.trim() || '';
        const bodyHtml = document.getElementById('reader-body')?.innerHTML || '';

        const composeBtn = document.getElementById('compose-btn');
        composeBtn?.click();

        setTimeout(() => {
          const toInput = document.getElementById('compose-to');
          const subjInput = document.getElementById('compose-subject');
          const bodyInput = document.getElementById('compose-body');
          if (toInput && to) toInput.value = to;
          if (subjInput && subject) subjInput.value = subject;
          if (bodyInput) {
            if (bodyInput.isContentEditable) {
              bodyInput.innerHTML = bodyHtml;
            } else {
              bodyInput.value = document.getElementById('reader-body')?.innerText || '';
            }
          }
        }, 50);
      });
      readerHeader.prepend(editBtn);
    }

    // 4. Office Attendance (Clock In / Clock Out)
    const attBadge = document.getElementById('attendance-status-badge');
    const attInfo = document.getElementById('attendance-time-info');
    const attBtn = document.getElementById('attendance-toggle-btn');

    // Local YYYY-MM-DD helper (avoids UTC+6 off-by-one day bugs)
    function getLocalDateStr(dateObj) {
      const d = dateObj || new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }

    function getUserEmail() {
      const fromState = window.AppState?.currentUser?.email_address || window.AppState?.currentUser?.email;
      if (fromState) return String(fromState).trim().toLowerCase();
      return (document.getElementById('current-user-email')?.textContent || 'user@domain.com').trim().toLowerCase();
    }

    function getAttKey() {
      const email = getUserEmail();
      return 'redone_attendance_' + email + '_' + getLocalDateStr();
    }

    function loadAtt() {
      try {
        return JSON.parse(localStorage.getItem(getAttKey()) || 'null') || { status: 'out', checkIn: null, checkOut: null };
      } catch {
        return { status: 'out', checkIn: null, checkOut: null };
      }
    }

    async function saveAtt(data) {
      localStorage.setItem(getAttKey(), JSON.stringify(data));
      const sb = getSbClient();
      if (!sb) return;
      const email = getUserEmail();
      if (!email || email === 'user@domain.com') return;
      const work_date = getLocalDateStr();
      try {
        const { error } = await sb
          .from('office_attendance')
          .upsert(
            {
              email,
              work_date,
              status: data.status,
              check_in: data.checkIn,
              check_out: data.checkOut
            },
            { onConflict: 'email,work_date' }
          );
        if (error) console.warn('Supabase office_attendance upsert warning:', error.message);
      } catch (err) {
        console.warn('Supabase office_attendance upsert error:', err);
      }
    }

    function fmtTime(iso) {
      if (!iso) return '--:--';
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    function renderAtt() {
      if (!attBadge || !attInfo || !attBtn) return;
      const data = loadAtt();
      if (data.status === 'in') {
        attBadge.textContent = 'Checked In';
        attBadge.style.background = 'rgba(16, 185, 129, 0.16)';
        attBadge.style.color = '#10b981';
        attInfo.textContent = 'In: ' + fmtTime(data.checkIn) + (data.checkOut ? ' · Last Out: ' + fmtTime(data.checkOut) : '');
        attBtn.textContent = 'Clock Out';
        attBtn.classList.remove('btn-primary', 'is-clocked-out');
        attBtn.classList.add('is-clocked-in');
      } else {
        attBadge.textContent = 'Checked Out';
        attBadge.style.background = 'rgba(100, 116, 139, 0.2)';
        attBadge.style.color = 'var(--text-secondary)';
        attInfo.textContent = data.checkIn
          ? 'In: ' + fmtTime(data.checkIn) + ' · Out: ' + fmtTime(data.checkOut)
          : 'Not clocked in today';
        attBtn.textContent = 'Clock In';
        attBtn.classList.remove('btn-ghost', 'is-clocked-in');
        attBtn.classList.add('btn-primary', 'is-clocked-out');
      }
    }

    if (attBtn) {
      attBtn.addEventListener('click', () => {
        const data = loadAtt();
        const now = new Date().toISOString();
        if (data.status === 'in') {
          data.status = 'out';
          data.checkOut = now;
        } else {
          data.status = 'in';
          if (!data.checkIn) data.checkIn = now;
          data.checkOut = null;

          // Auto-prepare Delay Office mail once per day if clocked in after 09:30
          const cutoff = (window.OFFICE_START_TIME || '09:30').split(':').map(Number);
          const d = new Date(now);
          const isLate = d.getHours() > cutoff[0] || (d.getHours() === cutoff[0] && d.getMinutes() > cutoff[1]);
          const email = getUserEmail();
          const today = getLocalDateStr(d);
          const delayKey = 'redone_delay_mail_sent_' + email + '_' + today;
          if (isLate && !localStorage.getItem(delayKey)) {
            localStorage.setItem(delayKey, '1');
            document.getElementById('compose-btn')?.click();
            setTimeout(() => {
              const toEl = document.getElementById('compose-to');
              const subjEl = document.getElementById('compose-subject');
              const bodyEl = document.getElementById('compose-body');
              if (toEl) toEl.value = ROOT_ADMIN_EMAIL;
              if (subjEl) subjEl.value = `Late Office Check-In Notice (${today})`;
              const msg = `Hello HR,\n\nI clocked in late today (${today}) at ${fmtTime(now)}.\n\nRegards,\n${email}`;
              if (bodyEl) {
                if (bodyEl.isContentEditable) bodyEl.innerText = msg;
                else bodyEl.value = msg;
              }
            }, 80);
          }
        }
        saveAtt(data);
        renderAtt();
      });
      renderAtt();
    }

    // Auto clock-out on logout button click
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        const data = loadAtt();
        if (data.status === 'in') {
          data.status = 'out';
          data.checkOut = new Date().toISOString();
          saveAtt(data);
        }
      });
    }

    // Helper: get Supabase client initialized by app.js (window.AppState.supabase)
    function getSbClient() {
      if (window.AppState?.supabase) return window.AppState.supabase;
      if (window.supabaseClient) return window.supabaseClient;
      if (window.sb) return window.sb;
      const url = window.AppState?.config?.supabaseUrl || window.APP_CONFIG?.supabaseUrl || 'https://cmbcijdgxpgrpcdqdnly.supabase.co';
      const key = window.AppState?.config?.supabaseAnonKey || window.APP_CONFIG?.supabaseAnonKey || 'sb_publishable_Esyn9Spn0FlArc66d-ukmw_YIjNlKM4';
      if (window.supabase?.createClient && url && key) {
        window._enhSb = window._enhSb || window.supabase.createClient(url, key);
        return window._enhSb;
      }
      return null;
    }

    const ROOT_ADMIN_EMAIL = 'pulakchakma336@gmail.com';
    window.ROOT_ADMIN_EMAIL = ROOT_ADMIN_EMAIL;

    function isRootOrHr() {
      const email = getUserEmail();
      if (email === ROOT_ADMIN_EMAIL) return true;
      const stateRole = String(window.AppState?.currentUser?.role || '').trim().toLowerCase();
      if (stateRole === 'hr' || stateRole === 'admin' || stateRole === 'root' || stateRole === 'root admin') return true;
      const role = (document.getElementById('current-user-role')?.textContent || '').trim().toLowerCase();
      return role.includes('hr') || role.includes('admin') || role.includes('root');
    }

    function applyRootPower() {
      if (getUserEmail() === ROOT_ADMIN_EMAIL) {
        document.getElementById('open-hr-btn')?.classList.remove('hidden');
        document.getElementById('nav-all-team-mail')?.classList.remove('hidden');
        const roleEl = document.getElementById('current-user-role');
        if (roleEl) roleEl.textContent = 'Root Admin';
      }
      const hrAttBtn = document.getElementById('open-hr-attendance-btn');
      if (hrAttBtn) {
        if (isRootOrHr()) hrAttBtn.classList.remove('hidden');
        else hrAttBtn.classList.add('hidden');
      }
    }
    applyRootPower();
    const userEmailEl = document.getElementById('current-user-email');
    if (userEmailEl) {
      new MutationObserver(() => {
        applyRootPower();
        const email = getUserEmail();
        if (email && email !== 'user@domain.com' && typeof loadAtt === 'function' && typeof saveAtt === 'function') {
          const att = loadAtt();
          if (att.status === 'out' && !att.checkIn) {
            att.status = 'in';
            att.checkIn = new Date().toISOString();
            saveAtt(att);
          }
        }
        if (typeof renderAtt === 'function') renderAtt();
      }).observe(userEmailEl, { childList: true, characterData: true, subtree: true });
    }

    // 5. Profile System
    const profileModal = document.getElementById('profile-modal');
    const openProfileBtn = document.getElementById('open-profile-btn');
    const closeProfileBtn = document.getElementById('close-profile-btn');
    const cancelProfileBtn = document.getElementById('cancel-profile-btn');
    const profileForm = document.getElementById('profile-form');
    const profileStatus = document.getElementById('profile-status-msg');

    function openProfileModal() {
      const email = getUserEmail();
      const emailInput = document.getElementById('profile-email-display');
      const nameInput = document.getElementById('profile-name-input');
      const desigInput = document.getElementById('profile-designation-input');
      const deptInput = document.getElementById('profile-department-input');
      const phoneInput = document.getElementById('profile-phone-input');

      if (emailInput) emailInput.value = email;
      const saved = JSON.parse(localStorage.getItem('redone_profile_' + email) || 'null') || {};
      if (nameInput) nameInput.value = saved.full_name || document.getElementById('current-user-name')?.textContent || '';
      if (desigInput) desigInput.value = saved.designation || localStorage.getItem('redone_designation_' + email) || '';
      if (deptInput) deptInput.value = saved.department || '';
      if (phoneInput) phoneInput.value = saved.phone || '';
      if (profileStatus) profileStatus.classList.add('hidden');
      profileModal?.classList.remove('hidden');
    }

    openProfileBtn?.addEventListener('click', openProfileModal);
    closeProfileBtn?.addEventListener('click', () => profileModal?.classList.add('hidden'));
    cancelProfileBtn?.addEventListener('click', () => profileModal?.classList.add('hidden'));

    profileForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = getUserEmail();
      const payload = {
        email,
        full_name: document.getElementById('profile-name-input')?.value.trim() || '',
        designation: document.getElementById('profile-designation-input')?.value.trim() || '',
        department: document.getElementById('profile-department-input')?.value.trim() || '',
        phone: document.getElementById('profile-phone-input')?.value.trim() || '',
        updated_at: new Date().toISOString()
      };

      localStorage.setItem('redone_profile_' + email, JSON.stringify(payload));
      localStorage.setItem('redone_designation_' + email, payload.designation);
      const nameEl = document.getElementById('current-user-name');
      if (nameEl && payload.full_name) nameEl.textContent = payload.full_name;

      const sb = getSbClient();
      if (sb) {
        try {
          await sb.from('profiles').upsert(payload, { onConflict: 'email' });
        } catch (_) {}
      }

      if (profileStatus) {
        profileStatus.textContent = 'Profile saved successfully.';
        profileStatus.classList.remove('hidden');
      }
      setTimeout(() => profileModal?.classList.add('hidden'), 700);
    });

    // 6. Leave System (Saved in Supabase + localStorage cache)
    const leaveModal = document.getElementById('leave-modal');
    const openLeaveBtn = document.getElementById('open-leave-btn');
    const closeLeaveBtn = document.getElementById('close-leave-btn');
    const cancelLeaveBtn = document.getElementById('cancel-leave-btn');
    const leaveForm = document.getElementById('leave-form');
    const leaveStatus = document.getElementById('leave-status-msg');
    const leaveList = document.getElementById('leave-history-list');

    function renderLeaveList(items) {
      if (!leaveList) return;
      if (!items || !items.length) {
        leaveList.innerHTML = '<div style="color:var(--text-muted);">No leave requests yet.</div>';
        return;
      }
      leaveList.innerHTML = items
        .map(
          (item) =>
            `<div style="padding:8px 10px;border-radius:8px;border:1px solid var(--border-hairline);background:rgba(0,0,0,0.2);display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div>
                <div style="font-weight:600;color:var(--text-primary);">${item.leave_type} (${item.start_date} → ${item.end_date})</div>
                <div style="color:var(--text-muted);font-size:11px;">${item.reason || ''}</div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span style="font-size:10px;font-weight:600;padding:2px 7px;border-radius:999px;background:rgba(245,158,11,0.16);color:#f59e0b;">${item.status || 'Pending'}</span>
                ${(!item.status || item.status === 'Pending') ? `<button type="button" class="btn-danger-sm" data-cancel-leave-id="${item.id || ''}" data-cancel-idx="${items.indexOf(item)}">Cancel</button>` : ''}
              </div>
            </div>`
        )
        .join('');
    }

    async function loadLeaves() {
      const email = getUserEmail();
      const cacheKey = 'redone_leaves_' + email;
      let items = JSON.parse(localStorage.getItem(cacheKey) || '[]');
      const sb = getSbClient();
      if (sb) {
        try {
          const { data, error } = await sb
            .from('leave_requests')
            .select('*')
            .eq('email', email)
            .order('created_at', { ascending: false })
            .limit(20);
          if (!error && Array.isArray(data)) {
            items = data;
            localStorage.setItem(cacheKey, JSON.stringify(items));
          }
        } catch (_) {}
      }
      renderLeaveList(items);
    }

    async function loadHrApprovals() {
      const section = document.getElementById('hr-leave-approval-section');
      const listEl = document.getElementById('hr-leave-approval-list');
      if (!section || !listEl) return;
      if (!isRootOrHr()) {
        section.classList.add('hidden');
        return;
      }
      section.classList.remove('hidden');
      const sb = getSbClient();
      let items = [];
      if (sb) {
        try {
          const { data, error } = await sb
            .from('leave_requests')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(30);
          if (!error && Array.isArray(data)) items = data;
        } catch (_) {}
      }
      if (!items.length) {
        listEl.innerHTML = '<div style="color:var(--text-muted);">No leave requests found.</div>';
        return;
      }
      listEl.innerHTML = items
        .map(
          (item) =>
            `<div style="padding:8px 10px;border-radius:8px;border:1px solid var(--border-hairline);background:rgba(0,0,0,0.25);display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div>
                <div style="font-weight:600;color:var(--text-primary);">${item.email} · ${item.leave_type}</div>
                <div style="color:var(--text-muted);font-size:11px;">${item.start_date} → ${item.end_date} · ${item.status}</div>
              </div>
              <div style="display:flex;gap:4px;align-items:center;">
                ${(!item.status || item.status === 'Pending')
                  ? `<button type="button" class="btn-success-sm" data-leave-id="${item.id}" data-leave-action="Approved">Approve</button>
                     <button type="button" class="btn-danger-sm" data-leave-id="${item.id}" data-leave-action="Rejected">Reject</button>`
                  : `<span style="font-size:10px;font-weight:600;padding:2px 8px;border-radius:999px;background:rgba(16,185,129,0.14);color:${item.status === 'Approved' ? '#10b981' : '#ef4444'};">${item.status}</span>`}
              </div>
            </div>`
        )
        .join('');
    }

    document.getElementById('hr-leave-approval-list')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-leave-id]');
      if (!btn) return;
      const id = btn.getAttribute('data-leave-id');
      const status = btn.getAttribute('data-leave-action');
      const sb = getSbClient();
      if (sb && id) {
        await sb.from('leave_requests').update({ status }).eq('id', id);
      }
      loadHrApprovals();
      loadLeaves();
    });

    leaveList?.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-cancel-leave-id]');
      if (!btn) return;
      const id = btn.getAttribute('data-cancel-leave-id');
      const idx = Number(btn.getAttribute('data-cancel-idx'));
      const email = getUserEmail();
      const cacheKey = 'redone_leaves_' + email;
      const items = JSON.parse(localStorage.getItem(cacheKey) || '[]');
      if (items[idx]) {
        items[idx].status = 'Cancelled';
        localStorage.setItem(cacheKey, JSON.stringify(items));
      }
      const sb = getSbClient();
      if (sb && id) {
        await sb.from('leave_requests').update({ status: 'Cancelled' }).eq('id', id);
      }
      renderLeaveList(items);
      if (typeof loadHrApprovals === 'function') loadHrApprovals();
    });

    async function loadHrAttendance() {
      const section = document.getElementById('hr-attendance-section');
      const listEl = document.getElementById('hr-attendance-list');
      if (!section || !listEl) return;
      if (!isRootOrHr()) {
        section.classList.add('hidden');
        return;
      }
      section.classList.remove('hidden');
      const sb = getSbClient();
      let rows = [];
      if (sb) {
        try {
          const { data, error } = await sb
            .from('office_attendance')
            .select('*')
            .order('work_date', { ascending: false })
            .limit(40);
          if (!error && Array.isArray(data)) rows = data;
        } catch (_) {}
      }
      // Merge Supabase rows + localStorage fallback records (deduplicated by email + work_date)
      const mergedMap = new Map();
      rows.forEach((r) => {
        if (r && r.email && r.work_date) {
          mergedMap.set(`${String(r.email).toLowerCase()}__${r.work_date}`, r);
        }
      });
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('redone_attendance_')) {
          try {
            const parts = k.replace('redone_attendance_', '').split('_');
            const work_date = parts.pop();
            const email = parts.join('_').toLowerCase();
            if (!email || email === 'user@domain.com' || email === 'default') continue;
            const key = `${email}__${work_date}`;
            if (!mergedMap.has(key)) {
              const val = JSON.parse(localStorage.getItem(k) || '{}');
              mergedMap.set(key, {
                email,
                work_date,
                status: val.status || 'out',
                check_in: val.checkIn || null,
                check_out: val.checkOut || null
              });
            }
          } catch (_) {}
        }
      }
      // Always include current user's own today record from loadAtt() if clocked in
      const myEmail = getUserEmail();
      const myToday = getLocalDateStr();
      const myAtt = loadAtt();
      if (myEmail && myEmail !== 'user@domain.com' && (myAtt.checkIn || myAtt.checkOut)) {
        const myKey = `${myEmail}__${myToday}`;
        if (!mergedMap.has(myKey)) {
          mergedMap.set(myKey, {
            email: myEmail,
            work_date: myToday,
            status: myAtt.status || 'out',
            check_in: myAtt.checkIn || null,
            check_out: myAtt.checkOut || null
          });
        }
      }

      rows = Array.from(mergedMap.values());

      if (!rows.length) {
        listEl.innerHTML = '<div style="color:var(--text-muted);">No attendance records found.</div>';
        window._lastFilteredAttendance = [];
        return;
      }

      const fDate = document.getElementById('hr-att-filter-date')?.value || '';
      const fFrom = document.getElementById('hr-att-filter-from')?.value || '';
      const fTo = document.getElementById('hr-att-filter-to')?.value || '';

      const filtered = rows.filter((r) => {
        if (fDate && r.work_date !== fDate) return false;
        if ((fFrom || fTo) && r.check_in) {
          const d = new Date(r.check_in);
          const hhmm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
          if (fFrom && hhmm < fFrom) return false;
          if (fTo && hhmm > fTo) return false;
        }
        return true;
      });

      if (!filtered.length) {
        listEl.innerHTML = '<div style="color:var(--text-muted);">No check-in records match the selected date/time.</div>';
        window._lastFilteredAttendance = [];
        return;
      }

      const sortMode = document.getElementById('hr-att-sort')?.value || 'date_desc';
      filtered.sort((a, b) => {
        if (sortMode === 'date_asc') return (a.work_date || '').localeCompare(b.work_date || '');
        if (sortMode === 'email_asc') return (a.email || '').localeCompare(b.email || '');
        if (sortMode === 'checkin_asc') return (a.check_in || '').localeCompare(b.check_in || '');
        return (b.work_date || '').localeCompare(a.work_date || '');
      });
      window._lastFilteredAttendance = filtered;

      listEl.innerHTML = filtered
        .map(
          (r) =>
            `<div style="padding:8px 10px;border-radius:8px;border:1px solid var(--border-hairline);background:rgba(0,0,0,0.25);display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div>
                <div style="font-weight:600;color:var(--text-primary);">${r.email}</div>
                <div style="color:var(--text-muted);font-size:11px;">${r.work_date} · In: ${fmtTime(r.check_in)} · Out: ${fmtTime(r.check_out)}</div>
              </div>
              <span style="font-size:10px;font-weight:600;padding:2px 7px;border-radius:999px;background:${r.status === 'in' ? 'rgba(16,185,129,0.16)' : 'rgba(100,116,139,0.2)'};color:${r.status === 'in' ? '#10b981' : 'var(--text-secondary)'};">${r.status === 'in' ? 'Checked In' : 'Checked Out'}</span>
            </div>`
        )
        .join('');
    }

    document.getElementById('hr-att-sort')?.addEventListener('change', loadHrAttendance);
    document.getElementById('hr-att-print-btn')?.addEventListener('click', () => {
      const rows = window._lastFilteredAttendance || [];
      const win = window.open('', '_blank', 'width=900,height=650');
      if (!win) return;
      const tableRows = rows
        .map(
          (r) =>
            `<tr><td>${r.email}</td><td>${r.work_date || ''}</td><td>${fmtTime(r.check_in)}</td><td>${fmtTime(r.check_out)}</td><td>${r.status === 'in' ? 'Checked In' : 'Checked Out'}</td></tr>`
        )
        .join('');
      win.document.write(`<!DOCTYPE html><html><head><title>REDONE Attendance Report</title>
        <style>body{font-family:Arial,sans-serif;padding:24px;color:#111}h1{margin:0;font-size:22px;letter-spacing:1px}.sub{color:#555;font-size:12px;margin-bottom:16px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #ccc;padding:8px 10px;text-align:left}th{background:#f4f4f5}</style>
        </head><body>
        <h1>REDONE — Official Attendance Report</h1>
        <div class="sub">Generated: ${new Date().toLocaleString()}</div>
        <table><thead><tr><th>Employee</th><th>Date</th><th>Check In</th><th>Check Out</th><th>Status</th></tr></thead>
        <tbody>${tableRows || '<tr><td colspan="5">No records</td></tr>'}</tbody></table>
        <script>window.onload=function(){window.print();}</script>
        </body></html>`);
      win.document.close();
    });

    document.getElementById('hr-att-filter-btn')?.addEventListener('click', loadHrAttendance);
    document.getElementById('hr-att-filter-reset')?.addEventListener('click', () => {
      const d = document.getElementById('hr-att-filter-date');
      const f = document.getElementById('hr-att-filter-from');
      const t = document.getElementById('hr-att-filter-to');
      if (d) d.value = '';
      if (f) f.value = '';
      if (t) t.value = '';
      loadHrAttendance();
    });

    function shiftAttDate(days) {
      const dateInput = document.getElementById('hr-att-filter-date');
      const base = dateInput?.value ? new Date(dateInput.value + 'T00:00:00') : new Date();
      base.setDate(base.getDate() + days);
      if (dateInput) dateInput.value = getLocalDateStr(base);
      loadHrAttendance();
    }

    document.getElementById('hr-att-prev-day')?.addEventListener('click', () => shiftAttDate(-1));
    document.getElementById('hr-att-today-btn')?.addEventListener('click', () => {
      const dateInput = document.getElementById('hr-att-filter-date');
      if (dateInput) dateInput.value = getLocalDateStr();
      loadHrAttendance();
    });
    document.getElementById('hr-att-next-day')?.addEventListener('click', () => shiftAttDate(1));

    const hrAttModal = document.getElementById('hr-attendance-modal');
    document.getElementById('close-hr-att-btn')?.addEventListener('click', () => hrAttModal?.classList.add('hidden'));
    document.getElementById('cancel-hr-att-btn')?.addEventListener('click', () => hrAttModal?.classList.add('hidden'));

    document.getElementById('open-hr-attendance-btn')?.addEventListener('click', () => {
      if (!isRootOrHr()) return;
      const dateInput = document.getElementById('hr-att-filter-date');
      if (dateInput && !dateInput.value) dateInput.value = getLocalDateStr();
      hrAttModal?.classList.remove('hidden');
      loadHrAttendance();
    });

    openLeaveBtn?.addEventListener('click', () => {
      if (leaveStatus) leaveStatus.classList.add('hidden');
      leaveModal?.classList.remove('hidden');
      loadLeaves();
      loadHrApprovals();
    });
    closeLeaveBtn?.addEventListener('click', () => leaveModal?.classList.add('hidden'));
    cancelLeaveBtn?.addEventListener('click', () => leaveModal?.classList.add('hidden'));

    leaveForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = getUserEmail();
      const record = {
        email,
        leave_type: document.getElementById('leave-type-input')?.value || 'Annual',
        start_date: document.getElementById('leave-start-input')?.value || '',
        end_date: document.getElementById('leave-end-input')?.value || '',
        reason: document.getElementById('leave-reason-input')?.value.trim() || '',
        status: 'Pending',
        created_at: new Date().toISOString()
      };

      const cacheKey = 'redone_leaves_' + email;
      const existing = JSON.parse(localStorage.getItem(cacheKey) || '[]');
      existing.unshift(record);
      localStorage.setItem(cacheKey, JSON.stringify(existing));

      const sb = getSbClient();
      let savedToSb = false;
      let sbErrorMsg = '';
      if (sb) {
        try {
          const { data: inserted, error } = await sb.from('leave_requests').insert([record]).select().single();
          if (!error) {
            savedToSb = true;
            if (inserted && inserted.id) {
              existing[0] = inserted;
              localStorage.setItem(cacheKey, JSON.stringify(existing));
            }
          } else {
            sbErrorMsg = error.message || JSON.stringify(error);
            console.error('Supabase leave_requests insert failed:', error);
          }
        } catch (err) {
          sbErrorMsg = err?.message || String(err);
          console.error('Supabase leave_requests insert exception:', err);
        }
      }

      if (leaveStatus) {
        leaveStatus.textContent = savedToSb
          ? 'Leave request submitted and saved to Supabase.'
          : `Leave request saved locally (${sbErrorMsg || 'Supabase client not ready'}).`;
        leaveStatus.classList.remove('hidden');
      }
      leaveForm.reset();
      renderLeaveList(existing);
    });

    // 7. Compose Attachments (Metadata + localStorage + Supabase Storage)
    const attInput = document.getElementById('compose-attachments');
    const attList = document.getElementById('compose-attachment-list');
    let selectedFiles = [];

    function renderAttachmentChips() {
      if (!attList) return;
      attList.innerHTML = selectedFiles
        .map(
          (f, idx) =>
            `<span class="attachment-chip">${f.name} (${Math.max(1, Math.round(f.size / 1024))} KB) <button type="button" data-att-idx="${idx}" title="Remove">&times;</button></span>`
        )
        .join('');
    }

    function saveFileToLocalAndSupabase(file) {
      const email = getUserEmail();
      const meta = {
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        lastModified: file.lastModified,
        savedAt: new Date().toISOString()
      };

      // Save metadata list to localStorage
      const metaKey = 'redone_att_meta_' + email;
      const metaList = JSON.parse(localStorage.getItem(metaKey) || '[]');
      metaList.unshift(meta);
      localStorage.setItem(metaKey, JSON.stringify(metaList.slice(0, 50)));

      // Save main file to localStorage (up to 2MB to respect quota)
      if (file.size <= 2 * 1024 * 1024) {
        const reader = new FileReader();
        reader.onload = () => {
          try {
            localStorage.setItem('redone_att_file_' + email + '_' + file.name, reader.result);
          } catch (_) {}
        };
        reader.readAsDataURL(file);
      }

      // Upload to Supabase Storage ('attachments' bucket)
      const sb = getSbClient();
      if (sb && sb.storage) {
        const path = `${email}/${Date.now()}_${file.name}`;
        sb.storage.from('attachments').upload(path, file, { upsert: true }).catch(() => {});
      }
      return meta;
    }

    window.getComposeAttachments = function () {
      return selectedFiles.map((f) => ({ name: f.name, size: f.size, type: f.type }));
    };

    attInput?.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      files.forEach((f) => {
        selectedFiles.push(f);
        saveFileToLocalAndSupabase(f);
      });
      renderAttachmentChips();
      attInput.value = '';
    });

    attList?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-att-idx]');
      if (!btn) return;
      const idx = Number(btn.getAttribute('data-att-idx'));
      selectedFiles.splice(idx, 1);
      renderAttachmentChips();
    });

    // 8. Full Screen Preview Toggle
    const readerCol = document.getElementById('message-reader-column');
    const readerActions = document.querySelector('#message-reader-column .reader-actions, #reader-actions');
    if (readerCol && readerActions && !document.getElementById('fullscreen-preview-btn')) {
      const fsBtn = document.createElement('button');
      fsBtn.type = 'button';
      fsBtn.id = 'fullscreen-preview-btn';
      fsBtn.className = 'btn btn-ghost btn-sm';
      fsBtn.textContent = 'Full Screen';
      fsBtn.addEventListener('click', () => {
        const isFs = readerCol.classList.toggle('fullscreen-preview');
        fsBtn.textContent = isFs ? 'Exit Full Screen' : 'Full Screen';
      });
      readerActions.appendChild(fsBtn);

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && readerCol.classList.contains('fullscreen-preview')) {
          readerCol.classList.remove('fullscreen-preview');
          fsBtn.textContent = 'Full Screen';
        }
      });
    }
  });
})();
