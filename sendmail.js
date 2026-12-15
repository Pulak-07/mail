/**
 * ============================================================================
 * REDONE MAIL — OUTBOUND SENDMAIL MODULE (sendmail.js)
 * - Populates verified sender accounts dynamically
 * - Supports personal HTML/text signature + Admin/HR global organization footer
 * - Dispatches emails through Google Apps Script -> Domain-Matched Resend API
 * - Records every outbound email in `mail_audit_logs` to track which Admin/HR
 *   or employee account actually sent the message
 * ============================================================================
 */

document.addEventListener('DOMContentLoaded', () => {
  const composeModal = document.getElementById('compose-modal');
  const openBtn = document.getElementById('open-compose-btn');
  const closeBtn = document.getElementById('close-compose-btn');
  const cancelBtn = document.getElementById('cancel-compose-btn');
  const composeForm = document.getElementById('compose-form');
  const replyBtn = document.getElementById('reply-btn');
  const forwardBtn = document.getElementById('forward-btn');

  function populateSenderDropdown() {
    const select = document.getElementById('compose-from');
    const user = window.AppState?.currentUser;
    if (!select || !user) return;

    const role = String(user.role || '').toLowerCase();
    const canSendAsTeam = role === 'hr' || role === 'admin';
    const employees = Array.isArray(window.AppState?.employees) ? window.AppState.employees : [];
    const activeAccounts = employees.filter((emp) => emp.is_active !== false);

    let senderList = [user];
    if (canSendAsTeam && activeAccounts.length > 0) {
      senderList = activeAccounts;
    }

    select.innerHTML = senderList
      .map((acc) => {
        const isSelected = String(acc.email_address).toLowerCase() === String(user.email_address).toLowerCase();
        const safeEmail = String(acc.email_address || '').replace(/"/g, '&quot;');
        const safeName = String(acc.employee_name || '').replace(/"/g, '&quot;');
        return `<option value="${safeEmail}" data-name="${safeName}" ${isSelected ? 'selected' : ''}>${safeName} &lt;${safeEmail}&gt;</option>`;
      })
      .join('');
  }

  function getSignatureStorageKey() {
    const email = (window.AppState?.currentUser?.email_address || 'default').toLowerCase();
    return `redone_sig_${email}`;
  }

  function getDefaultSignature() {
    const user = window.AppState?.currentUser;
    if (!user) return '';
    return `${user.employee_name || ''}\n${user.department || 'Team'} · REDONE Mail`;
  }

  function formatSignatureHtml(rawSig) {
    const trimmed = String(rawSig || '').trim();
    if (!trimmed) return '';
    const containsHtmlTags = /<\/?[a-z][\s\S]*>/i.test(trimmed);
    if (containsHtmlTags) {
      return trimmed;
    }
    return trimmed
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br>');
  }

  window.syncGlobalFooter = async function () {
    const cached = localStorage.getItem('redone_global_footer');
    if (cached !== null && window.AppState) {
      window.AppState.globalFooter = cached;
    }
    try {
      if (window.AppState?.supabase) {
        const { data, error } = await window.AppState.supabase
          .from('mail_settings')
          .select('setting_value')
          .eq('setting_key', 'global_mail_footer')
          .maybeSingle();

        if (!error && data && typeof data.setting_value === 'string') {
          window.AppState.globalFooter = data.setting_value;
          localStorage.setItem('redone_global_footer', data.setting_value);
        }
      }
    } catch (err) {
      console.warn('Using cached global footer:', err);
    }
    return window.AppState?.globalFooter || '';
  };

  function getCombinedFooterHtml(personalRaw) {
    const personalHtml = formatSignatureHtml(personalRaw);
    const orgHtml = formatSignatureHtml(window.AppState?.globalFooter || '');
    if (personalHtml && orgHtml) {
      return `${personalHtml}<div style="margin-top:10px;padding-top:10px;border-top:1px solid #cbd5e1;font-size:12px;color:#64748b;">${orgHtml}</div>`;
    }
    return personalHtml || orgHtml || '';
  }

  function updateSignaturePreview() {
    const sigBox = document.getElementById('compose-signature');
    const previewEl = document.getElementById('compose-signature-preview');
    const includeToggle = document.getElementById('compose-include-sig');
    if (!sigBox || !previewEl) return;

    if (includeToggle && !includeToggle.checked) {
      previewEl.innerHTML = '<span style="color:var(--text-muted);font-style:italic;">Footer disabled for this message</span>';
      return;
    }

    const html = getCombinedFooterHtml(sigBox.value);
    previewEl.innerHTML = html || '<span style="color:var(--text-muted);font-style:italic;">(Empty footer)</span>';
  }

  function loadSignatureControls() {
    const sigBox = document.getElementById('compose-signature');
    const includeToggle = document.getElementById('compose-include-sig');
    if (!sigBox) return;

    const saved = localStorage.getItem(getSignatureStorageKey());
    sigBox.value = saved !== null ? saved : getDefaultSignature();

    const savedEnabled = localStorage.getItem(`${getSignatureStorageKey()}_enabled`);
    if (includeToggle) {
      includeToggle.checked = savedEnabled === null ? true : savedEnabled === 'true';
    }
    updateSignaturePreview();
  }

  const sigTextarea = document.getElementById('compose-signature');
  const sigCheckbox = document.getElementById('compose-include-sig');
  if (sigTextarea) sigTextarea.addEventListener('input', updateSignaturePreview);
  if (sigCheckbox) sigCheckbox.addEventListener('change', updateSignaturePreview);

  async function openComposeModal(prefill = {}) {
    populateSenderDropdown();
    await window.syncGlobalFooter();
    loadSignatureControls();

    const toEl = document.getElementById('compose-to');
    const subjEl = document.getElementById('compose-subject');
    const bodyEl = document.getElementById('compose-body');
    const feedbackEl = document.getElementById('compose-feedback');

    if (toEl) toEl.value = prefill.to || '';
    if (subjEl) subjEl.value = prefill.subject || '';
    if (bodyEl) bodyEl.value = prefill.body || '';
    if (feedbackEl) feedbackEl.classList.add('hidden');
    composeModal?.classList.remove('hidden');
  }

  function closeComposeModal() {
    composeModal?.classList.add('hidden');
  }

  if (openBtn) openBtn.addEventListener('click', () => openComposeModal());
  if (closeBtn) closeBtn.addEventListener('click', closeComposeModal);
  if (cancelBtn) cancelBtn.addEventListener('click', closeComposeModal);

  if (replyBtn) {
    replyBtn.addEventListener('click', () => {
      const msg = window.AppState?.selectedMessage;
      if (!msg) return;
      const replyTo = msg.direction === 'inbound' ? msg.sender : msg.recipient;
      const subject = (msg.subject || '').startsWith('Re:') ? msg.subject : `Re: ${msg.subject || ''}`;
      const plainOriginal = (msg.body_html || '').replace(/<[^>]*>?/gm, '');
      openComposeModal({
        to: replyTo,
        subject: subject,
        body: `\n\n--- On ${new Date(msg.created_at).toLocaleString()}, ${msg.sender} wrote: ---\n${plainOriginal}`
      });
    });
  }

  if (forwardBtn) {
    forwardBtn.addEventListener('click', () => {
      const msg = window.AppState?.selectedMessage;
      if (!msg) return;
      const subject = (msg.subject || '').startsWith('Fwd:') ? msg.subject : `Fwd: ${msg.subject || ''}`;
      const plainOriginal = (msg.body_html || '').replace(/<[^>]*>?/gm, '');
      openComposeModal({
        to: '',
        subject: subject,
        body: `\n\n---------- Forwarded message ----------\nFrom: ${msg.sender}\nTo: ${msg.recipient}\nSubject: ${msg.subject || ''}\n\n${plainOriginal}`
      });
    });
  }

  if (composeForm) {
    composeForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      const currentUser = window.AppState?.currentUser;
      const fromSelect = document.getElementById('compose-from');
      const fromEmail = fromSelect?.value || '';
      const fromName = fromSelect?.options[fromSelect.selectedIndex]?.dataset?.name || '';
      const toEmail = (document.getElementById('compose-to')?.value || '').trim();
      const subject = (document.getElementById('compose-subject')?.value || '').trim();
      const rawBody = document.getElementById('compose-body')?.value || '';
      const rawSig = (document.getElementById('compose-signature')?.value || '').trim();
      const includeSig = document.getElementById('compose-include-sig')?.checked;

      localStorage.setItem(getSignatureStorageKey(), rawSig);
      localStorage.setItem(`${getSignatureStorageKey()}_enabled`, String(Boolean(includeSig)));

      let htmlBody = rawBody.replace(/\n/g, '<br>');
      if (includeSig) {
        const combinedFooter = getCombinedFooterHtml(rawSig);
        if (combinedFooter) {
          htmlBody += `<br><br><div style="margin-top:16px;padding-top:12px;border-top:1px solid #e2e8f0;color:#64748b;font-size:13px;line-height:1.5;">${combinedFooter}</div>`;
        }
      }

      const submitBtn = document.getElementById('send-mail-submit-btn');
      const feedback = document.getElementById('compose-feedback');

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending...';
      }
      if (feedback) feedback.classList.add('hidden');

      try {
        const response = await fetch(window.AppState.config.appsScriptUrl, {
          method: 'POST',
          body: JSON.stringify({
            action: 'sendMail',
            from: fromEmail,
            fromName: fromName,
            to: toEmail,
            subject: subject,
            html: htmlBody
          })
        });

        const result = await response.json();

        if (result.status !== 'success') {
          throw new Error(result.message || 'Failed to dispatch email via Resend');
        }

        // Track every outbound email in the audit log (especially when Admin/HR sends on behalf of any account)
        const loggedInEmail = currentUser?.email_address || fromEmail;
        const loggedInRole = currentUser?.role || 'employee';
        const isOnBehalf = loggedInEmail.toLowerCase() !== fromEmail.toLowerCase();

        await window.recordAuditLog?.({
          event_type: 'MAIL_SENT',
          actor_email: loggedInEmail,
          actor_role: loggedInRole,
          target_email: toEmail,
          sender_used: fromEmail,
          recipient_email: toEmail,
          subject: subject,
          details: isOnBehalf
            ? `${loggedInRole.toUpperCase()} (${loggedInEmail}) sent message on behalf of ${fromEmail}`
            : `Sent directly from ${fromEmail}`
        });

        window.showToast?.(`Email sent to ${toEmail}`);
        closeComposeModal();
        await window.syncMessages();
      } catch (err) {
        if (feedback) {
          feedback.textContent = err.message;
          feedback.className = 'alert-box error';
          feedback.classList.remove('hidden');
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Send Message';
        }
      }
    });
  }
});
