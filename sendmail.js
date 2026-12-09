/**
 * ============================================================================
 * DEDICATED SEND MAIL MODULE (sendmail.js)
 * Handles Compose Modal, Reply, Forward, and dispatching outbound emails
 * through the Google Apps Script -> Resend API pipeline.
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
    const currentUser = window.AppState?.currentUser;
    if (!select || !currentUser) return;

    const allowedSenders =
      currentUser.role === 'admin' || currentUser.role === 'hr'
        ? (window.AppState.employees || []).filter((e) => e.is_active !== false)
        : [currentUser];

    select.innerHTML = allowedSenders
      .map(
        (emp) =>
          `<option value="${emp.email_address}" data-name="${emp.employee_name}">
            ${emp.employee_name} &lt;${emp.email_address}&gt;
          </option>`
      )
      .join('');
  }

  function openComposeModal(prefill = {}) {
    populateSenderDropdown();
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

      const fromSelect = document.getElementById('compose-from');
      const fromEmail = fromSelect?.value || '';
      const fromName = fromSelect?.options[fromSelect.selectedIndex]?.dataset?.name || '';
      const toEmail = (document.getElementById('compose-to')?.value || '').trim();
      const subject = (document.getElementById('compose-subject')?.value || '').trim();
      const rawBody = document.getElementById('compose-body')?.value || '';
      const htmlBody = rawBody.replace(/\n/g, '<br>');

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
