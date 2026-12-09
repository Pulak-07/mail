/**
 * ============================================================================
 * REDONE MAIL — HR & MULTI-DOMAIN EMPLOYEE MANAGEMENT SYSTEM (hr.js)
 * - Strictly isolates verified domains so comma-separated strings NEVER leak
 *   into employee email addresses.
 * - Enforces HR role checks (`role === 'hr'`) for creating, terminating,
 *   reactivating, and permanently deleting employee accounts.
 * - Routes mutations through Google Apps Script with automatic Supabase fallback.
 * ============================================================================
 */

(function () {
  'use strict';

  /**
   * Check whether the currently signed-in user holds the HR role
   */
  function isCurrentUserHr() {
    const user = window.AppState && window.AppState.currentUser;
    return Boolean(user && String(user.role || '').toLowerCase() === 'hr');
  }

  /**
   * Escape HTML safely to prevent XSS in dynamic table/chip rendering
   */
  function safeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Extract and deduplicate all individual domains from AppState
   * (Splits any comma-separated entries so each domain is strictly standalone)
   */
  function getCleanDomainObjects() {
    const state = window.AppState || {};
    const cfg = state.config || {};
    const map = new Map();

    // 1. Collect from Vercel / frontend config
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

    // 2. Merge existing domain objects from AppState.domains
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

  /**
   * Render Domain Dropdown & Active Secret Domains List inside HR Modal
   */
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

  /**
   * Sync Configured Domains from Vercel Secrets + Apps Script Properties
   */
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

  /**
   * Fetch Employee Directory from Supabase (with Apps Script fallback)
   */
  window.syncEmployees = async function () {
    try {
      if (window.AppState?.supabase) {
        const { data, error } = await window.AppState.supabase
          .from('mail_accounts')
          .select('id, employee_name, email_address, role, department, is_active, created_at')
          .order('created_at', { ascending: true });

        if (!error && Array.isArray(data)) {
          window.AppState.employees = data;
          renderEmployeeTable();
          return;
        }
      }

      const scriptUrl = window.AppState?.config?.appsScriptUrl;
      if (scriptUrl) {
        const res = await fetch(`${scriptUrl}?action=getEmployees`);
        const json = await res.json();
        if (json.status === 'success' && Array.isArray(json.data)) {
          window.AppState.employees = json.data;
          renderEmployeeTable();
        }
      }
    } catch (err) {
      console.error('HR employee sync error:', err);
    }
  };

  /**
   * Render Employee Rows inside HR Modal
   */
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
      tbody.innerHTML = `<tr><td colspan="5" class="text-center">No employees found.</td></tr>`;
      return;
    }

    tbody.innerHTML = employees
      .map((emp) => {
        const isSelf = currentUser && String(emp.id) === String(currentUser.id);
        const isActive = emp.is_active !== false;

        const statusBadge = isActive
          ? `<span class="status-badge-active">Active</span>`
          : `<span class="status-badge-terminated">Terminated</span>`;

        let actionHtml = `<span style="color:var(--text-muted);font-size:12px;">HR Only</span>`;

        if (isHr) {
          if (isSelf) {
            actionHtml = `<span style="color:var(--text-muted);font-size:12px;">Current HR Session</span>`;
          } else {
            const terminateBtn = isActive
              ? `<button type="button" class="btn-warning-sm" data-terminate-id="${safeHtml(emp.id)}" data-next-state="false" data-emp-name="${safeHtml(emp.employee_name)}">Terminate</button>`
              : `<button type="button" class="btn-success-sm" data-terminate-id="${safeHtml(emp.id)}" data-next-state="true" data-emp-name="${safeHtml(emp.employee_name)}">Reactivate</button>`;

            const deleteBtn = `<button type="button" class="btn-danger-sm" data-delete-id="${safeHtml(emp.id)}" data-emp-name="${safeHtml(emp.employee_name)}">Delete</button>`;

            actionHtml = `<div class="hr-action-group">${terminateBtn}${deleteBtn}</div>`;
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
      tbody.querySelectorAll('button[data-terminate-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextActive = btn.dataset.nextState === 'true';
          toggleTerminateEmployee(btn.dataset.terminateId, btn.dataset.empName, nextActive);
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
          removeEmployee(btn.dataset.deleteId, btn.dataset.empName);
        });
      });
    }
  }

  /**
   * Terminate or Reactivate Employee Account (HR Only)
   */
  async function toggleTerminateEmployee(id, name, isActive) {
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
        } else {
          throw new Error(result.message || 'Failed to update employee status');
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
      window.showToast?.(`${actionLabel} user: ${name}`);
      await window.syncEmployees();
    } catch (err) {
      if (feedback) {
        feedback.textContent = err.message;
        feedback.className = 'alert-box error';
        feedback.classList.remove('hidden');
      }
    }
  }

  /**
   * Permanently Delete Employee Account (HR Only)
   */
  async function removeEmployee(id, name) {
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
        } else {
          throw new Error(result.message || 'Could not delete employee');
        }
      }

      if (!succeeded && window.AppState?.supabase) {
        const { error } = await window.AppState.supabase
          .from('mail_accounts')
          .delete()
          .eq('id', id);
        if (error) throw new Error(error.message);
      }

      window.showToast?.(`Permanently deleted ${name}`);
      await window.syncEmployees();
    } catch (err) {
      if (feedback) {
        feedback.textContent = err.message;
        feedback.className = 'alert-box error';
        feedback.classList.remove('hidden');
      }
    }
  }

  /**
   * Initialize HR Modal Event Listeners
   */
  document.addEventListener('DOMContentLoaded', () => {
    const hrModal = document.getElementById('hr-modal');
    const openHrBtn = document.getElementById('open-hr-btn');
    const closeHrBtn = document.getElementById('close-hr-btn');
    const addForm = document.getElementById('hr-add-employee-form');
    const permissionBanner = document.getElementById('hr-permission-banner');

    if (openHrBtn && hrModal) {
      openHrBtn.addEventListener('click', async () => {
        const isHr = isCurrentUserHr();
        if (addForm) {
          addForm.style.display = isHr ? 'grid' : 'none';
        }

        if (permissionBanner) {
          if (isHr) {
            permissionBanner.textContent = 'HR Mode Active: Domains are synced from your Vercel & Apps Script Secrets.';
            permissionBanner.className = 'alert-box info';
          } else {
            permissionBanner.textContent = 'Read-Only Directory: Only users with the HR role can manage employee accounts.';
            permissionBanner.className = 'alert-box error';
          }
          permissionBanner.classList.remove('hidden');
        }

        document.getElementById('hr-feedback')?.classList.add('hidden');
        await window.syncDomains();
        await window.syncEmployees();
        hrModal.classList.remove('hidden');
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
        const pinInput = document.getElementById('hr-emp-pin');
        const addBtn = document.getElementById('hr-add-btn');
        const feedback = document.getElementById('hr-feedback');

        const name = (nameInput?.value || '').trim();
        // Strip @domain if user typed a full email into prefix box
        let rawPrefix = (prefixInput?.value || '').trim().toLowerCase();
        if (rawPrefix.includes('@')) {
          rawPrefix = rawPrefix.split('@')[0];
        }
        const cleanPrefix = rawPrefix.replace(/[^a-z0-9._-]/g, '');

        // Strictly take ONE clean domain (never comma-joined)
        const availableDomains = getCleanDomainObjects();
        const fallbackDomain = availableDomains[0]?.domain_name || 'pulakchakma.info.mp';
        const selectedDomain = String(domainSelect?.value || fallbackDomain)
          .split(',')[0]
          .trim()
          .toLowerCase()
          .replace(/^@+/, '');

        const department = (deptInput?.value || 'Operations').trim();
        const role = (roleSelect?.value || 'employee').trim().toLowerCase();
        const pin = (pinInput?.value || '').trim();

        if (!name || !cleanPrefix || !selectedDomain || !pin) {
          if (feedback) {
            feedback.textContent = 'Please provide a valid name, email prefix, domain, and PIN.';
            feedback.className = 'alert-box error';
            feedback.classList.remove('hidden');
          }
          return;
        }

        if (addBtn) {
          addBtn.disabled = true;
          addBtn.textContent = 'Creating ID...';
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
                access_pin: pin
              })
            });

            const result = await res.json();
            if (result.status === 'success') {
              created = true;
            } else {
              throw new Error(result.message || 'Failed to add employee');
            }
          }

          if (!created && window.AppState?.supabase) {
            const { error } = await window.AppState.supabase.from('mail_accounts').insert([
              {
                employee_name: name,
                email_address: fullEmail,
                department: department,
                role: role,
                access_pin: pin,
                is_active: true
              }
            ]);
            if (error) throw new Error(error.message);
          }

          addForm.reset();
          if (deptInput) deptInput.value = 'Operations';
          renderDomainControls();

          if (feedback) {
            feedback.textContent = `New ID created: ${name} (${fullEmail})`;
            feedback.className = 'alert-box success';
            feedback.classList.remove('hidden');
          }

          window.showToast?.(`Created ID for ${name}`);
          await window.syncEmployees();
        } catch (err) {
          if (feedback) {
            feedback.textContent = err.message;
            feedback.className = 'alert-box error';
            feedback.classList.remove('hidden');
          }
        } finally {
          if (addBtn) {
            addBtn.disabled = false;
            addBtn.textContent = '+ Create ID';
          }
        }
      });
    }
  });
})();
