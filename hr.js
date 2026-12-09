/**
 * ============================================================================
 * HR & EMPLOYEE MANAGEMENT MODULE (hr.js)
 * - Strictly separates multi-domain options so domains never concatenate
 * ============================================================================
 */

function getCleanDomainsList() {
  const rawSources = [
    ...(Array.isArray(window.AppState?.config?.mailDomains) ? window.AppState.config.mailDomains : []),
    ...(Array.isArray(window.AppState?.domains) ? window.AppState.domains.map((d) => d.domain_name || d) : []),
    window.AppState?.config?.mailDomain
  ];

  return Array.from(
    new Set(
      rawSources
        .flatMap((entry) => String(entry || '').split(','))
        .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
        .filter(Boolean)
    )
  );
}

window.renderHrDomainDropdown = function () {
  const selectEl =
    document.getElementById('hr-domain-select') ||
    document.getElementById('hr-emp-domain') ||
    document.querySelector('#hr-add-employee-form select');

  if (!selectEl) return;

  const domains = getCleanDomainsList();
  const currentVal = selectEl.value;

  selectEl.innerHTML = domains
    .map((domain) => `<option value="${domain}">@${domain}</option>`)
    .join('');

  if (currentVal && domains.includes(currentVal)) {
    selectEl.value = currentVal;
  }
};

window.syncDomains = async function () {
  window.renderHrDomainDropdown();
};

window.syncEmployees = async function () {
  const tbody = document.getElementById('hr-employee-list') || document.getElementById('hr-employees-tbody');
  if (!window.AppState?.supabase) return;

  const { data, error } = await window.AppState.supabase
    .from('mail_accounts')
    .select('*')
    .order('created_at', { ascending: false });

  if (error || !data) return;
  window.AppState.employees = data;

  if (!tbody) return;
  tbody.innerHTML = data
    .map((emp) => {
      const isActive = emp.is_active !== false;
      return `
        <tr>
          <td><strong>${emp.employee_name || ''}</strong></td>
          <td>${emp.email_address || ''}</td>
          <td>${emp.department || 'General'} · <span class="badge">${(emp.role || 'employee').toUpperCase()}</span></td>
          <td><span class="status-pill ${isActive ? 'active' : 'terminated'}">${isActive ? 'Active' : 'Terminated'}</span></td>
          <td class="actions-cell">
            <button type="button" class="btn-warn" onclick="toggleEmployeeStatus('${emp.id}', ${!isActive})">
              ${isActive ? 'Terminate' : 'Activate'}
            </button>
            <button type="button" class="btn-danger" onclick="deleteEmployeeAccount('${emp.id}')">Delete</button>
          </td>
        </tr>
      `;
    })
    .join('');
};

window.toggleEmployeeStatus = async function (id, newState) {
  if (!window.AppState?.supabase) return;
  const { error } = await window.AppState.supabase
    .from('mail_accounts')
    .update({ is_active: newState })
    .eq('id', id);

  if (error) {
    window.showToast?.('Failed to update status');
    return;
  }
  window.showToast?.(newState ? 'Employee activated' : 'Employee terminated');
  await window.syncEmployees();
};

window.deleteEmployeeAccount = async function (id) {
  if (!window.AppState?.supabase) return;
  const { error } = await window.AppState.supabase
    .from('mail_accounts')
    .delete()
    .eq('id', id);

  if (error) {
    window.showToast?.('Failed to delete account');
    return;
  }
  window.showToast?.('Employee deleted');
  await window.syncEmployees();
};

document.addEventListener('DOMContentLoaded', () => {
  const hrModalBtn = document.getElementById('open-hr-modal-btn') || document.getElementById('hr-nav-btn');
  if (hrModalBtn) {
    hrModalBtn.addEventListener('click', () => {
      window.renderHrDomainDropdown();
      window.syncEmployees();
    });
  }

  const addEmpForm = document.getElementById('hr-add-employee-form');
  if (addEmpForm) {
    addEmpForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      const nameEl = document.getElementById('hr-emp-name');
      const prefixEl = document.getElementById('hr-emp-prefix') || document.getElementById('hr-emp-email');
      const domainEl =
        document.getElementById('hr-domain-select') ||
        document.getElementById('hr-emp-domain') ||
        addEmpForm.querySelector('select');
      const deptEl = document.getElementById('hr-emp-dept');
      const roleEl = document.getElementById('hr-emp-role');
      const pinEl = document.getElementById('hr-emp-pin');

      const employeeName = (nameEl?.value || '').trim();
      let rawPrefix = (prefixEl?.value || '').trim().toLowerCase();
      if (rawPrefix.includes('@')) {
        rawPrefix = rawPrefix.split('@')[0];
      }

      // Take ONLY the single chosen domain (never comma-joined)
      const cleanDomains = getCleanDomainsList();
      const chosenDomain = String(domainEl?.value || cleanDomains[0] || 'pulakchakma.info.mp')
        .split(',')[0]
        .trim()
        .toLowerCase()
        .replace(/^@+/, '');

      const emailAddress = `${rawPrefix}@${chosenDomain}`;
      const department = (deptEl?.value || 'Operations').trim();
      const role = (roleEl?.value || 'employee').trim().toLowerCase();
      const accessPin = (pinEl?.value || '').trim();

      if (!employeeName || !rawPrefix || !chosenDomain || !accessPin) {
        window.showToast?.('Please fill all employee fields');
        return;
      }

      const { error } = await window.AppState.supabase.from('mail_accounts').insert([
        {
          employee_name: employeeName,
          email_address: emailAddress,
          department: department,
          role: role,
          access_pin: accessPin,
          is_active: true
        }
      ]);

      if (error) {
        window.showToast?.(`Error: ${error.message}`);
        return;
      }

      addEmpForm.reset();
      window.renderHrDomainDropdown();
      window.showToast?.(`Created ${emailAddress}`);
      await window.syncEmployees();
    });
  }
});
