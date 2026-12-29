/**
 * ============================================================================
 * REDONE MAIL — HR, MASTER PASSWORD RESET & AUDIT LOGS MODULE (hr.js)
 * - Assigns new mail accounts with `must_change_password = true`
 * - Allows HR to reset any employee or admin account password using their
 *   HR Master Password (HR's own login password)
 * - Logs all mail assignments, password resets, and tracks sent messages
 * ============================================================================
 */

(function () {
  'use strict';

  function isCurrentUserHr() {
    const user = window.AppState && window.AppState.currentUser;
    if (!user) return false;
    const email = String(user.email_address || user.email || '').trim().toLowerCase();
    if (email === 'pulakchakma336@gmail.com') return true;
    const role = String(user.role || '').toLowerCase();
    return role === 'hr' || role === 'root' || role === 'root admin';
  }

  function isCurrentUserAdmin() {
    const user = window.AppState && window.AppState.currentUser;
    return Boolean(user && String(user.role || '').toLowerCase() === 'admin');
  }

  // Hierarchy: HR (Top Authority) > Admin > Employee
  function isCurrentUserHrOrAdmin() {
    return isCurrentUserHr() || isCurrentUserAdmin();
  }

  function safeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getCleanDomainObjects() {
    const state = window.AppState || {};
    const cfg = state.config || {};
    const map = new Map();

    const rawConfigList = [
      ...(Array.isArray(cfg.mailDomains) ? cfg.mailDomains : [cfg.mailDomains]),
      cfg.mailDomain
    ];

    rawConfigList
      .flatMap((entry) => String(entry || '').split(','))
      .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
      .filter(Boolean)
      .forEach((domain) => {
        map.set(domain, {
          domain_name: domain,
          key_source: 'Vercel / Apps Script Secret'
        });
      });

    if (Array.isArray(state.domains)) {
      state.domains.forEach((item) => {
        const rawName = typeof item === 'string' ? item : item && item.domain_name;
        const source = (item && item.key_source) || 'Apps Script Secret';
        String(rawName || '')
          .split(',')
          .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
          .filter(Boolean)
          .forEach((domain) => {
            map.set(domain, {
              domain_name: domain,
              key_source: source
            });
          });
      });
    }

    if (map.size === 0) {
      map.set('pulakchakma.info.mp', {
        domain_name: 'pulakchakma.info.mp',
        key_source: 'Default'
      });
    }

    return Array.from(map.values());
  }

  function renderDomainControls() {
    const select = document.getElementById('hr-domain-select');
    const listContainer = document.getElementById('hr-domains-list');
    const activeDomainTag = document.getElementById('active-domain-tag');

    const domains = getCleanDomainObjects();
    window.AppState.domains = domains;

    if (activeDomainTag && domains.length > 0) {
      activeDomainTag.textContent =
        domains.length > 1 ? `${domains.length} Active Domains` : `@${domains[0].domain_name}`;
    }

    if (select) {
      const previousSelection = select.value;
      select.innerHTML = domains
        .map((d) => `<option value="${safeHtml(d.domain_name)}">@${safeHtml(d.domain_name)}</option>`)
        .join('');

      if (previousSelection && domains.some((d) => d.domain_name === previousSelection)) {
        select.value = previousSelection;
      }
    }

    if (listContainer) {
      listContainer.innerHTML = domains
        .map(
          (d) => `
            <div class="domain-item-pill">
              <strong>@${safeHtml(d.domain_name)}</strong>
              <span style="font-family:var(--font-mono);color:var(--text-muted);">${safeHtml(d.key_source)}</span>
            </div>
          `
        )
        .join('');
    }
  }

  window.syncDomains = async function () {
    const scriptUrl = window.AppState?.config?.appsScriptUrl;
    if (scriptUrl) {
      try {
        const res = await fetch(`${scriptUrl}?action=getDomains`);
        const json = await res.json();
        if (json.status === 'success' && Array.isArray(json.data) && json.data.length > 0) {
          window.AppState.domains = [...(window.AppState.domains || []), ...json.data];
        }
      } catch (err) {
        console.warn('Domain sync using local/Vercel secret domains:', err);
      }
    }
    renderDomainControls();
  };

  window.syncEmployees = async function () {
    try {
      let loaded = false;

      if (window.AppState?.supabase) {
        const { data, error } = await window.AppState.supabase
          .from('mail_accounts')
          .select('*');

        if (!error && Array.isArray(data)) {
          window.AppState.employees = data.sort(
            (a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime()
          );
          loaded = true;
        } else if (error) {
          console.warn('Supabase mail_accounts query warning:', error.message);
        }
      }

      if (!loaded || window.AppState.employees.length === 0) {
        const scriptUrl = window.AppState?.config?.appsScriptUrl;
        if (scriptUrl) {
          const res = await fetch(`${scriptUrl}?action=getEmployees`);
          const json = await res.json();
          if (json.status === 'success' && Array.isArray(json.data)) {
            window.AppState.employees = json.data;
          }
        }
      }

      renderEmployeeTable();
      if (typeof window.renderChatRoster === 'function') {
        window.renderChatRoster();
      }
    } catch (err) {
      console.error('HR employee sync error:', err);
    }
  };

  /**
   * Sync & Render Audit Logs (Mail Assignments, Password Resets, & Sent Emails)
   */
  window.syncAuditLogs = async function () {
    if (!isCurrentUserHrOrAdmin()) return;

    try {
      if (window.AppState?.supabase) {
        const { data, error } = await window.AppState.supabase
          .from('mail_audit_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200);

        if (!error && Array.isArray(data)) {
          window.AppState.auditLogs = data;
          window.renderAuditLogsTable();
          return;
        }
      }
    } catch (err) {
      console.warn('Audit logs fetch warning:', err);
    }
    window.renderAuditLogsTable();
  };

  window.renderAuditLogsTable = function () {
    const tbody = document.getElementById('audit-logs-tbody');
    const countBadge = document.getElementById('count-audit-logs');
    const searchInput = document.getElementById('audit-log-search');
    const logs = window.AppState?.auditLogs || [];

    if (countBadge) countBadge.textContent = logs.length;
    if (!tbody) return;

    const query = (searchInput?.value || '').trim().toLowerCase();
    const filtered = query
      ? logs.filter(
          (log) =>
            (log.event_type || '').toLowerCase().includes(query) ||
            (log.actor_email || '').toLowerCase().includes(query) ||
            (log.target_email || '').toLowerCase().includes(query) ||
            (log.sender_used || '').toLowerCase().includes(query) ||
            (log.recipient_email || '').toLowerCase().includes(query) ||
            (log.subject || '').toLowerCase().includes(query) ||
            (log.details || '').toLowerCase().includes(query)
        )
      : logs;

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center">No audit logs recorded yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((log) => {
        const timeStr = log.created_at ? new Date(log.created_at).toLocaleString() : '—';
        const ev = String(log.event_type || 'EVENT').toUpperCase();
        let badgeClass = 'audit-badge';
        if (ev.includes('SENT')) badgeClass += ' sent';
        else if (ev.includes('PASSWORD') || ev.includes('RESET')) badgeClass += ' security';

        let routeHtml = '—';
        if (ev === 'MAIL_SENT') {
          routeHtml = `<div style="font-family:var(--font-mono);font-size:11.5px;">From: <strong>${safeHtml(log.sender_used)}</strong><br>To: ${safeHtml(log.recipient_email)}</div>`;
        } else if (log.target_email) {
          routeHtml = `<span style="font-family:var(--font-mono);font-size:12px;">${safeHtml(log.target_email)}</span>`;
        }

        const detailText = log.subject
          ? `<strong>Subject:</strong> ${safeHtml(log.subject)}<br><span style="color:var(--text-muted);font-size:11.5px;">${safeHtml(log.details)}</span>`
          : safeHtml(log.details || '—');

        return `
          <tr>
            <td style="font-family:var(--font-mono);font-size:11.5px;white-space:nowrap;">${safeHtml(timeStr)}</td>
            <td><span class="${badgeClass}">${safeHtml(ev)}</span></td>
            <td>
              <div style="font-family:var(--font-mono);font-size:12px;">${safeHtml(log.actor_email)}</div>
              <span class="user-role-tag">${safeHtml(log.actor_role)}</span>
            </td>
            <td>${routeHtml}</td>
            <td style="font-size:12.5px;">${detailText}</td>
          </tr>
        `;
      })
      .join('');
  };

  function renderEmployeeTable() {
    const tbody = document.getElementById('hr-employee-tbody');
    const countBadge = document.getElementById('count-employees');
    const employees = window.AppState?.employees || [];
    const currentUser = window.AppState?.currentUser;
    const isHr = isCurrentUserHr();

    if (countBadge) {
      countBadge.textContent = employees.length;
    }

    if (!tbody) return;

    if (employees.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center">No accounts found.</td></tr>`;
      return;
    }

    tbody.innerHTML = employees
      .map((emp) => {
        const isSelf = currentUser && String(emp.id) === String(currentUser.id);
        const isActive = emp.is_active !== false;
        const needsPwChange = emp.must_change_password === true;

        let statusBadge = isActive
          ? `<span class="status-badge-active">Active</span>`
          : `<span class="status-badge-terminated">Terminated</span>`;

        if (isActive && needsPwChange) {
          statusBadge += `<span class="status-badge-pending" title="User must change default password on next login">Default PW</span>`;
        }

        let actionHtml = `<span style="color:var(--text-muted);font-size:12px;">HR Only</span>`;

        if (isHr) {
          if (isSelf) {
            actionHtml = `<span style="color:var(--text-muted);font-size:12px;">Current HR Session</span>`;
          } else {
            const resetBtn = `<button type="button" class="btn-info-sm" data-reset-id="${safeHtml(emp.id)}" data-emp-email="${safeHtml(emp.email_address)}" data-emp-name="${safeHtml(emp.employee_name)}">Reset PW</button>`;

            const terminateBtn = isActive
              ? `<button type="button" class="btn-warning-sm" data-terminate-id="${safeHtml(emp.id)}" data-next-state="false" data-emp-name="${safeHtml(emp.employee_name)}" data-emp-email="${safeHtml(emp.email_address)}">Terminate</button>`
              : `<button type="button" class="btn-success-sm" data-terminate-id="${safeHtml(emp.id)}" data-next-state="true" data-emp-name="${safeHtml(emp.employee_name)}" data-emp-email="${safeHtml(emp.email_address)}">Reactivate</button>`;

            const deleteBtn = `<button type="button" class="btn-danger-sm" data-delete-id="${safeHtml(emp.id)}" data-emp-name="${safeHtml(emp.employee_name)}" data-emp-email="${safeHtml(emp.email_address)}">Delete</button>`;

            actionHtml = `<div class="hr-action-group">${resetBtn}${terminateBtn}${deleteBtn}</div>`;
          }
        }

        return `
          <tr style="${!isActive ? 'opacity: 0.68;' : ''}">
            <td><strong>${safeHtml(emp.employee_name)}</strong></td>
            <td style="font-family:var(--font-mono);font-size:12px;">${safeHtml(emp.email_address)}</td>
            <td>${safeHtml(emp.department || 'General')} · <span class="user-role-tag">${safeHtml(emp.role)}</span></td>
            <td>${statusBadge}</td>
            <td class="text-right">${actionHtml}</td>
          </tr>
        `;
      })
      .join('');

    if (isHr) {
      tbody.querySelectorAll('button[data-reset-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          openHrResetModal(btn.dataset.resetId, btn.dataset.empName, btn.dataset.empEmail);
        });
      });

      tbody.querySelectorAll('button[data-terminate-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextActive = btn.dataset.nextState === 'true';
          toggleTerminateEmployee(btn.dataset.terminateId, btn.dataset.empName, btn.dataset.empEmail, nextActive);
        });
      });

      tbody.querySelectorAll('button[data-delete-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.dataset.confirmed !== 'true') {
            btn.dataset.confirmed = 'true';
            btn.textContent = 'Confirm Delete?';
            setTimeout(() => {
              if (document.body.contains(btn)) {
                btn.dataset.confirmed = 'false';
                btn.textContent = 'Delete';
              }
            }, 3000);
            return;
          }
          btn.dataset.confirmed = 'false';
          btn.textContent = 'Delete';
          removeEmployee(btn.dataset.deleteId, btn.dataset.empName, btn.dataset.empEmail);
        });
      });
    }
  }

  /**
   * Open HR Master Password Reset Modal
   */
  function openHrResetModal(id, name, email) {
    if (!isCurrentUserHr()) return;
    document.getElementById('reset-target-id').value = id;
    document.getElementById('reset-target-name').value = name;
    document.getElementById('reset-target-email').value = email;
    document.getElementById('reset-display-user').textContent = name;
    document.getElementById('reset-display-email').textContent = email;
    document.getElementById('reset-hr-master-password').value = '';
    document.getElementById('reset-new-temp-password').value = '';
    document.getElementById('hr-reset-error')?.classList.add('hidden');
    document.getElementById('hr-reset-modal')?.classList.remove('hidden');
  }

  /**
   * Verify HR Master Password (HR Login Password) & Reset Target Account
   */
  async function handleHrMasterPasswordReset(e) {
    e.preventDefault();
    if (!isCurrentUserHr()) return;

    const hrUser = window.AppState.currentUser;
    const targetId = document.getElementById('reset-target-id').value;
    const targetEmail = document.getElementById('reset-target-email').value;
    const targetName = document.getElementById('reset-target-name').value;
    const hrMasterPw = (document.getElementById('reset-hr-master-password').value || '').trim();
    const newTempPw = (document.getElementById('reset-new-temp-password').value || '').trim();
    const errBox = document.getElementById('hr-reset-error');
    const submitBtn = document.getElementById('confirm-hr-reset-btn');

    if (errBox) errBox.classList.add('hidden');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Verifying Master Key...';
    }

    try {
      if (!window.AppState?.supabase) {
        throw new Error('Database connection unavailable.');
      }

      // 1. Verify HR's own login password as the Master Password
      const { data: hrRecord, error: hrCheckErr } = await window.AppState.supabase
        .from('mail_accounts')
        .select('email_address, password, role, is_active')
        .eq('id', hrUser.id)
        .single();

      if (hrCheckErr || !hrRecord) {
        throw new Error('Unable to verify HR session credentials.');
      }

      const hrRole = String(hrRecord.role || '').toLowerCase();
      const hrEmail = String(hrRecord.email_address || hrUser.email_address || '').trim().toLowerCase();
      const hasHrPower =
        hrEmail === 'pulakchakma336@gmail.com' ||
        hrRole === 'hr' ||
        hrRole === 'root' ||
        hrRole === 'root admin';

      if (!hasHrPower || hrRecord.is_active === false) {
        throw new Error('Unauthorized: Primary HR / Root privileges required.');
      }

      if (String(hrRecord.password || '').trim() !== hrMasterPw) {
        throw new Error('Invalid HR Master Password. Enter your HR account login password.');
      }

      // 2. Update target account password and enforce mandatory password change on next login
      const { error: updateErr } = await window.AppState.supabase
        .from('mail_accounts')
        .update({
          password: newTempPw,
          must_change_password: true
        })
        .eq('id', targetId);

      if (updateErr) {
        throw new Error(updateErr.message);
      }

      // 3. Record audit log
      await window.recordAuditLog({
        event_type: 'PASSWORD_RESET',
        actor_email: hrUser.email_address,
        actor_role: hrUser.role,
        target_email: targetEmail,
        details: `HR reset password for ${targetName} (${targetEmail}) using HR Master Password`
      });

      document.getElementById('hr-reset-modal')?.classList.add('hidden');
      window.showToast?.(`Password reset for ${targetName}. Default password change enforced.`);
      await window.syncEmployees();
      await window.syncAuditLogs();
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Reset Account Password';
      }
    }
  }

  async function toggleTerminateEmployee(id, name, email, isActive) {
    if (!isCurrentUserHr()) return;
    const feedback = document.getElementById('hr-feedback');
    if (feedback) feedback.classList.add('hidden');

    try {
      const scriptUrl = window.AppState?.config?.appsScriptUrl;
      let succeeded = false;

      if (scriptUrl) {
        const res = await fetch(scriptUrl, {
          method: 'POST',
          body: JSON.stringify({
            action: 'toggleTerminateEmployee',
            actorId: window.AppState.currentUser.id,
            id: id,
            is_active: isActive
          })
        });
        const result = await res.json();
        if (result.status === 'success') {
          succeeded = true;
        }
      }

      if (!succeeded && window.AppState?.supabase) {
        const { error } = await window.AppState.supabase
          .from('mail_accounts')
          .update({ is_active: isActive })
          .eq('id', id);
        if (error) throw new Error(error.message);
      }

      const actionLabel = isActive ? 'Reactivated' : 'Terminated';
      await window.recordAuditLog({
        event_type: 'ACCOUNT_STATUS',
        actor_email: window.AppState.currentUser.email_address,
        actor_role: window.AppState.currentUser.role,
        target_email: email,
        details: `${actionLabel} mail account for ${name} (${email})`
      });

      window.showToast?.(`${actionLabel} user: ${name}`);
      await window.syncEmployees();
      await window.syncAuditLogs();
    } catch (err) {
      if (feedback) {
        feedback.textContent = err.message;
        feedback.className = 'alert-box error';
        feedback.classList.remove('hidden');
      }
    }
  }

  async function removeEmployee(id, name, email) {
    if (!isCurrentUserHr()) return;
    const feedback = document.getElementById('hr-feedback');
    if (feedback) feedback.classList.add('hidden');

    try {
      const scriptUrl = window.AppState?.config?.appsScriptUrl;
      let succeeded = false;

      if (scriptUrl) {
        const res = await fetch(scriptUrl, {
          method: 'POST',
          body: JSON.stringify({
            action: 'removeEmployee',
            actorId: window.AppState.currentUser.id,
            id: id
          })
        });
        const result = await res.json();
        if (result.status === 'success') {
          succeeded = true;
        }
      }

      if (!succeeded && window.AppState?.supabase) {
        const { error } = await window.AppState.supabase
          .from('mail_accounts')
          .delete()
          .eq('id', id);
        if (error) throw new Error(error.message);
      }

      await window.recordAuditLog({
        event_type: 'ACCOUNT_DELETED',
        actor_email: window.AppState.currentUser.email_address,
        actor_role: window.AppState.currentUser.role,
        target_email: email,
        details: `Permanently deleted account ${name} (${email})`
      });

      window.showToast?.(`Permanently deleted ${name}`);
      await window.syncEmployees();
      await window.syncAuditLogs();
    } catch (err) {
      if (feedback) {
        feedback.textContent = err.message;
        feedback.className = 'alert-box error';
        feedback.classList.remove('hidden');
      }
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const hrModal = document.getElementById('hr-modal');
    const openHrBtn = document.getElementById('open-hr-btn');
    const closeHrBtn = document.getElementById('close-hr-btn');
    const addForm = document.getElementById('hr-add-employee-form');
    const permissionBanner = document.getElementById('hr-permission-banner');

    // Tab switching inside HR & Logs Modal
    document.querySelectorAll('.tab-btn[data-hr-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const targetTab = tabBtn.dataset.hrTab;
        document.querySelectorAll('.tab-btn[data-hr-tab]').forEach((b) => b.classList.remove('active'));
        tabBtn.classList.add('active');

        document.getElementById('hr-tab-directory')?.classList.toggle('hidden', targetTab !== 'directory');
        document.getElementById('hr-tab-logs')?.classList.toggle('hidden', targetTab !== 'logs');

        if (targetTab === 'logs') {
          window.syncAuditLogs();
        }
      });
    });

    const auditSearch = document.getElementById('audit-log-search');
    if (auditSearch) auditSearch.addEventListener('input', window.renderAuditLogsTable);

    const refreshLogsBtn = document.getElementById('refresh-audit-logs-btn');
    if (refreshLogsBtn) {
      refreshLogsBtn.addEventListener('click', async () => {
        await window.syncAuditLogs();
        window.showToast?.('Audit logs refreshed');
      });
    }

    // Reset Modal controls
    const hrResetForm = document.getElementById('hr-reset-form');
    if (hrResetForm) hrResetForm.addEventListener('submit', handleHrMasterPasswordReset);

    document.getElementById('close-hr-reset-btn')?.addEventListener('click', () => {
      document.getElementById('hr-reset-modal')?.classList.add('hidden');
    });
    document.getElementById('cancel-hr-reset-btn')?.addEventListener('click', () => {
      document.getElementById('hr-reset-modal')?.classList.add('hidden');
    });

    if (openHrBtn && hrModal) {
      openHrBtn.addEventListener('click', async () => {
        const isHr = isCurrentUserHr();
        const isHrOrAdmin = isCurrentUserHrOrAdmin();

        if (addForm) {
          addForm.style.display = isHr ? 'grid' : 'none';
        }

        const auditTabBtn = document.getElementById('tab-btn-audit-logs');
        if (auditTabBtn) {
          auditTabBtn.classList.toggle('hidden', !isHrOrAdmin);
        }

        const footerBox = document.getElementById('hr-global-footer-box');
        const footerInput = document.getElementById('hr-global-footer-input');
        const footerPreview = document.getElementById('hr-global-footer-preview');
        if (footerBox) {
          footerBox.classList.toggle('hidden', !isHrOrAdmin);
        }
        if (isHrOrAdmin && footerInput) {
          if (typeof window.syncGlobalFooter === 'function') {
            await window.syncGlobalFooter();
          }
          footerInput.value = window.AppState.globalFooter || '';
          if (footerPreview) {
            footerPreview.innerHTML = footerInput.value || '<span style="color:var(--text-muted);font-style:italic;">No global organization footer set</span>';
          }
        }

        if (permissionBanner) {
          if (isHr) {
            permissionBanner.textContent = 'HR Root Authority Active: Full access to assign mail IDs (Admin/Employee/HR), reset any password with HR Master Key, manage global footers, and audit all logs.';
            permissionBanner.className = 'alert-box info';
          } else if (isHrOrAdmin) {
            permissionBanner.textContent = 'Admin Mode (Secondary to HR): View Mail & Assignment Audit Logs and manage the Global Organization Footer. Account creation, resets, and terminations require HR authority.';
            permissionBanner.className = 'alert-box info';
          } else {
            permissionBanner.textContent = 'Employee Directory (Read-Only): Only HR has authority to assign mail IDs or reset passwords.';
            permissionBanner.className = 'alert-box error';
          }
          permissionBanner.classList.remove('hidden');
        }

        document.getElementById('hr-feedback')?.classList.add('hidden');
        await window.syncDomains();
        await window.syncEmployees();
        if (isHrOrAdmin) await window.syncAuditLogs();
        hrModal.classList.remove('hidden');
      });
    }

    const footerInputEl = document.getElementById('hr-global-footer-input');
    const footerPreviewEl = document.getElementById('hr-global-footer-preview');
    const saveFooterBtn = document.getElementById('save-global-footer-btn');

    if (footerInputEl && footerPreviewEl) {
      footerInputEl.addEventListener('input', () => {
        footerPreviewEl.innerHTML = footerInputEl.value.trim() || '<span style="color:var(--text-muted);font-style:italic;">No global organization footer set</span>';
      });
    }

    if (saveFooterBtn && footerInputEl) {
      saveFooterBtn.addEventListener('click', async () => {
        if (!isCurrentUserHrOrAdmin()) return;
        const val = footerInputEl.value.trim();
        saveFooterBtn.disabled = true;
        saveFooterBtn.textContent = 'Saving...';

        try {
          localStorage.setItem('redone_global_footer', val);
          window.AppState.globalFooter = val;

          if (window.AppState?.supabase) {
            const { error } = await window.AppState.supabase
              .from('mail_settings')
              .upsert(
                { setting_key: 'global_mail_footer', setting_value: val, updated_at: new Date().toISOString() },
                { onConflict: 'setting_key' }
              );
            if (error) throw new Error(error.message);
          }

          window.showToast?.('Global organization mail footer saved!');
        } catch (err) {
          window.showToast?.('Saved locally');
        } finally {
          saveFooterBtn.disabled = false;
          saveFooterBtn.textContent = 'Save Global Footer';
        }
      });
    }

    if (closeHrBtn && hrModal) {
      closeHrBtn.addEventListener('click', () => {
        hrModal.classList.add('hidden');
      });
    }

    if (addForm) {
      addForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!isCurrentUserHr()) return;

        const nameInput = document.getElementById('hr-emp-name');
        const prefixInput = document.getElementById('hr-emp-prefix');
        const domainSelect = document.getElementById('hr-domain-select');
        const deptInput = document.getElementById('hr-emp-dept');
        const roleSelect = document.getElementById('hr-emp-role');
        const passwordInput = document.getElementById('hr-emp-pin');
        const addBtn = document.getElementById('hr-add-btn');
        const feedback = document.getElementById('hr-feedback');

        const name = (nameInput?.value || '').trim();
        let rawPrefix = (prefixInput?.value || '').trim().toLowerCase();
        if (rawPrefix.includes('@')) {
          rawPrefix = rawPrefix.split('@')[0];
        }
        const cleanPrefix = rawPrefix.replace(/[^a-z0-9._-]/g, '');

        const availableDomains = getCleanDomainObjects();
        const fallbackDomain = availableDomains[0]?.domain_name || 'pulakchakma.info.mp';
        const selectedDomain = String(domainSelect?.value || fallbackDomain)
          .split(',')[0]
          .trim()
          .toLowerCase()
          .replace(/^@+/, '');

        const department = (deptInput?.value || 'Operations').trim();
        const role = (roleSelect?.value || 'employee').trim().toLowerCase();
        const password = (passwordInput?.value || '').trim();

        if (!name || !cleanPrefix || !selectedDomain || !password) {
          if (feedback) {
            feedback.textContent = 'Please provide a valid name, email prefix, domain, and default password.';
            feedback.className = 'alert-box error';
            feedback.classList.remove('hidden');
          }
          return;
        }

        if (addBtn) {
          addBtn.disabled = true;
          addBtn.textContent = 'Assigning ID...';
        }
        if (feedback) feedback.classList.add('hidden');

        try {
          const scriptUrl = window.AppState?.config?.appsScriptUrl;
          const fullEmail = `${cleanPrefix}@${selectedDomain}`;
          let created = false;

          if (scriptUrl) {
            const res = await fetch(scriptUrl, {
              method: 'POST',
              body: JSON.stringify({
                action: 'addEmployee',
                actorId: window.AppState.currentUser.id,
                employee_name: name,
                prefix: cleanPrefix,
                domain: selectedDomain,
                department: department,
                role: role,
                password: password,
                must_change_password: true
              })
            });

            const result = await res.json();
            if (result.status === 'success') {
              created = true;
            } else {
              throw new Error(result.message || 'Failed to assign mail account');
            }
          }

          if (!created && window.AppState?.supabase) {
            const { error } = await window.AppState.supabase.from('mail_accounts').insert([
              {
                employee_name: name,
                email_address: fullEmail,
                department: department,
                role: role,
                password: password,
                is_active: true,
                must_change_password: true
              }
            ]);
            if (error) throw new Error(error.message);
          } else if (created && window.AppState?.supabase) {
            // Ensure must_change_password is explicitly flagged true in Supabase even if Apps Script created the row
            await window.AppState.supabase
              .from('mail_accounts')
              .update({ must_change_password: true })
              .ilike('email_address', fullEmail);
          }

          // Record mandatory audit log for new mail assignment
          await window.recordAuditLog({
            event_type: 'MAIL_ASSIGNED',
            actor_email: window.AppState.currentUser.email_address,
            actor_role: window.AppState.currentUser.role,
            target_email: fullEmail,
            details: `HR assigned new ${role.toUpperCase()} mailbox to ${name} (Dept: ${department}) — Default password change required on first login`
          });

          addForm.reset();
          if (deptInput) deptInput.value = 'Operations';
          renderDomainControls();

          if (feedback) {
            feedback.textContent = `Mail assigned: ${name} (${fullEmail}). User must change default password upon first login.`;
            feedback.className = 'alert-box success';
            feedback.classList.remove('hidden');
          }

          window.showToast?.(`Assigned mail ID for ${name}`);
          await window.syncEmployees();
          await window.syncAuditLogs();
        } catch (err) {
          if (feedback) {
            feedback.textContent = err.message;
            feedback.className = 'alert-box error';
            feedback.classList.remove('hidden');
          }
        } finally {
          if (addBtn) {
            addBtn.disabled = false;
            addBtn.textContent = '+ Assign Mail';
          }
        }
      });
    }
  });
})();
