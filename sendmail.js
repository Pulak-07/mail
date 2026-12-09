/**
 * ============================================================================
 * DEDICATED SEND MAIL MODULE (sendmail.js)
 * Handles Compose Modal, Reply pre-filling, and dispatching outbound emails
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

  /**
   * Populate allowed "From" addresses for the logged-in employee
   */
  function populateSenderDropdown() {
    const select = document.getElementById('compose-from');
    const currentUser = window.AppState.currentUser;
    if (!currentUser) return;

    // Admins/HR can send from any employee address; regular employees send from their own
    const allowedSenders =
      currentUser.role === 'admin' || currentUser.role === 'hr'
        ? window.AppState.employees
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
    document.getElementById('compose-to').value = prefill.to || '';
    document.getElementById('compose-subject').value = prefill.subject || '';
    document.getElementById('compose-body').value = prefill.body || '';
    document.getElementById('compose-feedback').classList.add('hidden');
    composeModal.classList.remove('hidden');
  }

  function closeComposeModal() {
    composeModal.classList.add('hidden');
  }

  openBtn.addEventListener('click', () => openComposeModal());
  closeBtn.addEventListener('click', closeComposeModal);
  cancelBtn.addEventListener('click', closeComposeModal);

  // Reply to currently opened email
  replyBtn.addEventListener('click', () => {
    const msg = window.AppState.selectedMessage;
    if (!msg) return;
    const replyTo = msg.direction === 'inbound' ? msg.sender : msg.recipient;
    const subject = msg.subject.startsWith('Re:') ? msg.subject : `Re: ${msg.subject}`;
    const plainOriginal = (msg.body_html || '').replace(/<[^>]*>?/gm, '');
    openComposeModal({
      to: replyTo,
      subject: subject,
      body: `\n\n--- On ${new Date(msg.created_at).toLocaleString()}, ${msg.sender} wrote: ---\n${plainOriginal}`
    });
  });

  // Forward currently opened email
  const forwardBtn = document.getElementById('forward-btn');
  if (forwardBtn) {
    forwardBtn.addEventListener('click', () => {
      const msg = window.AppState.selectedMessage;
      if (!msg) return;
      const subject = msg.subject.startsWith('Fwd:') ? msg.subject : `Fwd: ${msg.subject}`;
      const plainOriginal = (msg.body_html || '').replace(/<[^>]*>?/gm, '');
      openComposeModal({
        to: '',
        subject: subject,
        body: `\n\n---------- Forwarded message ----------\nFrom: ${msg.sender}\nTo: ${msg.recipient}\nSubject: ${msg.subject}\n\n${plainOriginal}`
      });
    });
  }

  /**
   * Submit Outbound Email to Apps Script -> Resend API
   */
  composeForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const fromSelect = document.getElementById('compose-from');
    const fromEmail = fromSelect.value;
    const fromName = fromSelect.options[fromSelect.selectedIndex]?.dataset?.name || '';
    const toEmail = document.getElementById('compose-to').value.trim();
    const subject = document.getElementById('compose-subject').value.trim();
    const rawBody = document.getElementById('compose-body').value;
    const htmlBody = rawBody.replace(/\n/g, '<br>');

    const submitBtn = document.getElementById('send-mail-submit-btn');
    const feedback = document.getElementById('compose-feedback');

    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending via Resend...';
    feedback.classList.add('hidden');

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

      window.showToast(`Email sent to ${toEmail}`);
      closeComposeModal();
      await window.syncMessages();
    } catch (err) {
      feedback.textContent = err.message;
      feedback.className = 'alert-box error';
      feedback.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Send via Resend';
    }
  });
});
