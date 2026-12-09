/**
 * ============================================================================
 * HR MULTI-DOMAIN & EMPLOYEE MANAGEMENT SYSTEM (hr.js)
 * - Strictly enforces that ONLY users with role === 'hr' can add/remove domains
 *   (with separate Resend API keys) and add/terminate/delete employees.
 * ============================================================================
 */

function isCurrentUserHr() {
  const user = window.AppState.currentUser;
  return Boolean(user && user.role === 'hr');
}

/**
 * Sync Configured Domains & Masked Resend API Keys
 */
window.syncDomains = async function () {
  try {
    if (window.AppState.supabase) {
      const { data, error } = await window.AppState.supabase
        .from('mail_domains')
        .select('id, domain_name, resend_api_key, is_active, created_at')
        .order('created_at', { ascending: true });

      if (!error && data) {
        window.AppState.domains = data.map((d) => {
          const k = String(d.resend_api_key || '');
          return {
            id: d.id,
            domain_name: d.domain_name,
            api_key_masked: k.length > 8 ? `${k.slice(0, 5)}••••${k.slice(-4)}` : '••••••••',
            is_active: d.is_active
          };
        });
        renderDomainControls();
        return;
      }
    }

    const url = `${window.AppState.config.appsScriptUrl}?action=getDomains`;
    const res = await fetch(url);
    const json = await res.json();
    if (json.status === 'success') {
      window.AppState.domains = json.data || [];
      renderDomainControls();
    }
  } catch (err) {
    console.error('Domain sync error:', err);
  }
};

/**
 * Render Domain Dropdown & Active Domains List inside HR Modal
 */
function renderDomainControls() {
  const select = document.getElementById('hr-domain-select');
  const listContainer = document.getElementById('hr-domains-list');
  const activeDomainTag = document.getElementById('active-domain-tag');
  const isHr = isCurrentUserHr();

  let domains = (window.AppState.domains || []).filter((d) => d.is_active !== false);

  // Fallback to Vercel default domain if mail_domains table is empty
  if (domains.length === 0 && window.AppState.config.mailDomain) {
    domains = [{ id: 'default', domain_name: window.AppState.config.mailDomain, api_key_masked: 'Default Env Key' }];
  }

  if (activeDomainTag) {
    activeDomainTag.textContent =
      domains.length > 1 ? `${domains.length} Active Domains` : `@${domains[0].domain_name}`;
  }

  if (select) {
    select.innerHTML = domains
      .map((d) => `<option value="${d.domain_name}">@${d.domain_name}</option>`)
      .join('');
  }

  if (listContainer) {
    listContainer.innerHTML = domains
      .map((d) => {
        const removeBtn =
          isHr && d.id !== 'default'
            ? `<button type="button" class="btn-danger-sm" style="padding:2px 6px;font-size:11px;" data-remove-domain-id="${d.id}" data-domain-name="${d.domain_name}">&times;</button>`
            : '';
        return `
          <div class="domain-item-pill">
            <strong>@${d.domain_name}</strong>
            <span style="font-family:var(--font-mono);color:var(--text-muted);">${d.api_key_masked}</span>
            ${removeBtn}
          </div>
        `;
      })
      .join('');

    if (isHr) {
      listContainer.querySelectorAll('button[data-remove-domain-id]').forEach((btn) => {
        btn.addEventListener('click', () => removeDomain(btn.dataset.removeDomainId, btn.dataset.domainName));
      });
    }
  }
}

async function removeDomain(id, domainName) {
  if (!isCurrentUserHr()) return;
  try {
    const res = await fetch(window.AppState.config.appsScriptUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'removeDomain',
        actorId: window.AppState.currentUser.id,
        id: id
      })
    });
    const result = await res.json();
    if (result.status !== 'success') throw new Error(result.message || 'Failed to remove domain');
    window.showToast(`Removed domain @${domainName}`);
    await window.syncDomains();
  } catch (err) {
    window.showToast(err.message);
  }
}

/**
 * Fetch Employee Directory
 */
window.syncEmployees = async function () {
  try {
    if (window.AppState.supabase) {
      const { data, error } = await window.AppState.supabase
        .from('mail_accounts')
        .select('id, employee_name, email_address, role, department, is_active, created_at')
        .order('created_at', { ascending: true });

      if (!error && data) {
        window.AppState.employees = data;
        renderEmployeeTable();
        return;
      }
    }

    const url = `${window.AppState.config.appsScriptUrl}?action=getEmployees`;
    const res = await fetch(url);
    const json = await res.json();
    if (json.status === 'success') {
      window.AppState.employees = json.data;
      renderEmployeeTable();
    }
  } catch (err) {
    console.error('HR sync error:', err);
  }
};

/**
 * Render Employee Rows inside HR Modal
 */
function renderEmployeeTable() {
  const tbody = document.getElementById('hr-employee-tbody');
  const countBadge = document.getElementById('count-employees');
  const employees = window.AppState.employees || [];
  const currentUser = window.AppState.currentUser;
  const isHr = isCurrentUserHr();

  countBadge.textContent = employees.length;

  if (employees.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center">No employees found.</td></tr>`;
    return;
  }

  tbody.innerHTML = employees
    .map((emp) => {
      const isSelf = currentUser && emp.id === currentUser.id;
      const isActive = emp.is_active !== false;

      const statusBadge = isActive
        ? `<span class="status-badge-active">Active</span>`
        : `<span class="status-badge-terminated">Terminated</span>`;

      let actionHtml = `<span style="color:#94a3b8;font-size:12px;">HR Only</span>`;

      if (isHr) {
        if (isSelf) {
          actionHtml = `<span style="color:#94a3b8;font-size:12px;">Current HR Session</span>`;
        } else {
          const terminateBtn = isActive
            ? `<button class="btn-warning-sm" data-terminate-id="${emp.id}" data-next-state="false" data-emp-name="${emp.employee_name}">Terminate</button>`
            : `<button class="btn-success-sm" data-terminate-id="${emp.id}" data-next-state="true" data-emp-name="${emp.employee_name}">Reactivate</button>`;

          const deleteBtn = `<button class="btn-danger-sm" data-delete-id="${emp.id}" data-emp-name="${emp.employee_name}">Delete</button>`;

          actionHtml = `<div class="hr-action-group">${terminateBtn}${deleteBtn}</div>`;
        }
      }

      return `
        <tr style="${!isActive ? 'opacity: 0.72; background: #fffafb;' : ''}">
          <td><strong>${emp.employee_name}</strong></td>
          <td style="font-family:var(--font-mono);font-size:12px;">${emp.email_address}</td>
          <td>${emp.department || 'General'} · <span class="user-role-tag">${emp.role}</span></td>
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
            if (btn) {
              btn.dataset.confirmed = 'false';
              btn.textContent = 'Delete';
            }
          }, 3000);
          return;
        }
        removeEmployee(btn.dataset.deleteId, btn.dataset.empName);
      });
    });
  }
}

async function toggleTerminateEmployee(id, name, isActive) {
  if (!isCurrentUserHr()) return;
  const feedback = document.getElementById('hr-feedback');
  feedback.classList.add('hidden');

  try {
    const res = await fetch(window.AppState.config.appsScriptUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'toggleTerminateEmployee',
        actorId: window.AppState.currentUser.id,
        id: id,
        is_active: isActive
      })
    });
    const result = await res.json();

    if (result.status !== 'success') {
      throw new Error(result.message || 'Failed to update employee status');
    }

    const actionLabel = isActive ? 'Reactivated' : 'Terminated';
    window.showToast(`${actionLabel} user: ${name}`);
    await window.syncEmployees();
  } catch (err) {
    feedback.textContent = err.message;
    feedback.className = 'alert-box error';
    feedback.classList.remove('hidden');
  }
}

async function removeEmployee(id, name) {
  if (!isCurrentUserHr()) return;
  const feedback = document.getElementById('hr-feedback');
  feedback.classList.add('hidden');

  try {
    const res = await fetch(window.AppState.config.appsScriptUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'removeEmployee',
        actorId: window.AppState.currentUser.id,
        id: id
      })
    });
    const result = await res.json();

    if (result.status !== 'success') {
      throw new Error(result.message || 'Could not delete employee');
    }

    window.showToast(`Permanently deleted ${name}`);
    await window.syncEmployees();
  } catch (err) {
    feedback.textContent = err.message;
    feedback.className = 'alert-box error';
    feedback.classList.remove('hidden');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const hrModal = document.getElementById('hr-modal');
  const openHrBtn = document.getElementById('open-hr-btn');
  const closeHrBtn = document.getElementById('close-hr-btn');
  const addForm = document.getElementById('hr-add-employee-form');
  const addDomainForm = document.getElementById('hr-add-domain-form');
  const domainManagerBox = document.getElementById('hr-domain-manager');
  const permissionBanner = document.getElementById('hr-permission-banner');

  openHrBtn.addEventListener('click', async () => {
    const isHr = isCurrentUserHr();
    addForm.style.display = isHr ? 'grid' : 'none';
    if (domainManagerBox) domainManagerBox.style.display = isHr ? 'block' : 'none';

    if (isHr) {
      permissionBanner.textContent = 'HR Mode Active: Manage multiple domains with separate Resend API keys, and add/terminate/delete employees.';
      permissionBanner.className = 'alert-box info';
      permissionBanner.classList.remove('hidden');
    } else {
      permissionBanner.textContent = 'Read-Only Directory: Only users with the HR role can manage domains or employee accounts.';
      permissionBanner.className = 'alert-box error';
      permissionBanner.classList.remove('hidden');
    }

    document.getElementById('hr-feedback').classList.add('hidden');
    await window.syncDomains();
    renderEmployeeTable();
    hrModal.classList.remove('hidden');
  });

  closeHrBtn.addEventListener('click', () => {
    hrModal.classList.add('hidden');
  });

  /**
   * Add New Domain + Dedicated Resend API Key (HR Only)
   */
  if (addDomainForm) {
    addDomainForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!isCurrentUserHr()) return;

      const domainName = document.getElementById('hr-new-domain-name').value.trim();
      const apiKey = document.getElementById('hr-new-domain-key').value.trim();
      const btn = document.getElementById('hr-add-domain-btn');
      const feedback = document.getElementById('hr-feedback');

      btn.disabled = true;
      btn.textContent = 'Saving...';
      feedback.classList.add('hidden');

      try {
        const res = await fetch(window.AppState.config.appsScriptUrl, {
          method: 'POST',
          body: JSON.stringify({
            action: 'addDomain',
            actorId: window.AppState.currentUser.id,
            domain_name: domainName,
            resend_api_key: apiKey
          })
        });
        const result = await res.json();
        if (result.status !== 'success') throw new Error(result.message || 'Failed to add domain');

        addDomainForm.reset();
        window.showToast(`Added domain @${domainName}`);
        await window.syncDomains();
      } catch (err) {
        feedback.textContent = err.message;
        feedback.className = 'alert-box error';
        feedback.classList.remove('hidden');
      } finally {
        btn.disabled = false;
        btn.textContent = '+ Add Domain';
      }
    });
  }

  /**
   * Add New Employee & Auto-Provision Email ID on Selected Domain (HR Only)
   */
  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isCurrentUserHr()) return;

    const name = document.getElementById('hr-emp-name').value.trim();
    const prefix = document.getElementById('hr-emp-prefix').value.trim();
    const selectedDomain = document.getElementById('hr-domain-select').value;
    const department = document.getElementById('hr-emp-dept').value.trim();
    const role = document.getElementById('hr-emp-role').value;
    const pin = document.getElementById('hr-emp-pin').value.trim();

    const addBtn = document.getElementById('hr-add-btn');
    const feedback = document.getElementById('hr-feedback');

    addBtn.disabled = true;
    addBtn.textContent = 'Creating ID...';
    feedback.classList.add('hidden');

    try {
      const res = await fetch(window.AppState.config.appsScriptUrl, {
        method: 'POST',
        body: JSON.stringify({
          action: 'addEmployee',
          actorId: window.AppState.currentUser.id,
          employee_name: name,
          prefix: prefix,
          domain: selectedDomain,
          department: department,
          role: role,
          access_pin: pin
        })
      });

      const result = await res.json();

      if (result.status !== 'success') {
        throw new Error(result.message || 'Failed to add employee');
      }

      addForm.reset();
      feedback.textContent = `New ID created: ${name} (${prefix}@${selectedDomain})`;
      feedback.className = 'alert-box success';
      feedback.classList.remove('hidden');

      window.showToast(`Created ID for ${name}`);
      await window.syncEmployees();
    } catch (err) {
      feedback.textContent = err.message;
      feedback.className = 'alert-box error';
      feedback.classList.remove('hidden');
    } finally {
      addBtn.disabled = false;
      addBtn.textContent = '+ Create ID';
    }
  });
});
