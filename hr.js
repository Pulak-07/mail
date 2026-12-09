/**
 * ============================================================================
 * HR MULTI-DOMAIN & EMPLOYEE MANAGEMENT SYSTEM (hr.js)
 * - Reads verified domains from Vercel Environment Secrets (MAIL_DOMAINS) &
 *   Google Apps Script Properties (getDomains) so domains are managed in secrets.
 * - Strictly enforces that ONLY users with role === 'hr' can add, terminate,
 *   or permanently delete employees.
 * ============================================================================
 */

function isCurrentUserHr() {
  const user = window.AppState.currentUser;
  return Boolean(user && user.role === 'hr');
}

/**
 * Sync Configured Domains from Vercel Secrets + Apps Script Properties
 */
window.syncDomains = async function () {
  const vercelDomains = (window.AppState.config.mailDomains || []).map((d) => ({
    domain_name: d,
    key_source: 'Vercel / Apps Script Secret'
  }));

  try {
    if (window.AppState.config.appsScriptUrl) {
      const url = `${window.AppState.config.appsScriptUrl}?action=getDomains`;
      const res = await fetch(url);
      const json = await res.json();
      if (json.status === 'success' && Array.isArray(json.data) && json.data.length > 0) {
        // Merge Vercel secret domains and Apps Script secret domains without duplicates
        const mergedMap = new Map();
        vercelDomains.forEach((item) => mergedMap.set(item.domain_name, item));
        json.data.forEach((item) => mergedMap.set(item.domain_name, item));
        window.AppState.domains = Array.from(mergedMap.values());
        renderDomainControls();
        return;
      }
    }
  } catch (err) {
    console.error('Domain sync fallback to Vercel secrets:', err);
  }

  window.AppState.domains = vercelDomains.length > 0
    ? vercelDomains
    : [{ domain_name: window.AppState.config.mailDomain || 'yourdomain.com', key_source: 'Default' }];
  renderDomainControls();
};

/**
 * Render Domain Dropdown & Active Secret Domains List inside HR Modal
 */
function renderDomainControls() {
  const select = document.getElementById('hr-domain-select');
  const listContainer = document.getElementById('hr-domains-list');
  const activeDomainTag = document.getElementById('active-domain-tag');

  const domains = window.AppState.domains || [];

  if (activeDomainTag && domains.length > 0) {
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
      .map(
        (d) => `
          <div class="domain-item-pill">
            <strong>@${d.domain_name}</strong>
            <span style="font-family:var(--font-mono);color:var(--text-muted);">${d.key_source}</span>
          </div>
        `
      )
      .join('');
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

      let actionHtml = `<span style="color:var(--text-muted);font-size:12px;">HR Only</span>`;

      if (isHr) {
        if (isSelf) {
          actionHtml = `<span style="color:var(--text-muted);font-size:12px;">Current HR Session</span>`;
        } else {
          const terminateBtn = isActive
            ? `<button class="btn-warning-sm" data-terminate-id="${emp.id}" data-next-state="false" data-emp-name="${emp.employee_name}">Terminate</button>`
            : `<button class="btn-success-sm" data-terminate-id="${emp.id}" data-next-state="true" data-emp-name="${emp.employee_name}">Reactivate</button>`;

          const deleteBtn = `<button class="btn-danger-sm" data-delete-id="${emp.id}" data-emp-name="${emp.employee_name}">Delete</button>`;

          actionHtml = `<div class="hr-action-group">${terminateBtn}${deleteBtn}</div>`;
        }
      }

      return `
        <tr style="${!isActive ? 'opacity: 0.68;' : ''}">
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
  const permissionBanner = document.getElementById('hr-permission-banner');

  openHrBtn.addEventListener('click', async () => {
    const isHr = isCurrentUserHr();
    addForm.style.display = isHr ? 'grid' : 'none';

    if (isHr) {
      permissionBanner.textContent = 'HR Mode Active: Domains are synced from your Vercel & Apps Script Secrets.';
      permissionBanner.className = 'alert-box info';
      permissionBanner.classList.remove('hidden');
    } else {
      permissionBanner.textContent = 'Read-Only Directory: Only users with the HR role can manage employee accounts.';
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
   * Add New Employee & Auto-Provision Email ID on Selected Secret Domain (HR Only)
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
