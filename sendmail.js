/**
 * ============================================================================
 * REDONE MAIL — OUTBOUND SENDMAIL, PERSONAL SIGNATURE, DRAFTS & LIVE TEAM CHAT
 * - Syncs personal signature per user (Supabase + localStorage)
 * - Supports saving, resuming, and deleting Mail Drafts
 * - Handles 0.8s silent background-synced User-to-User Team Live Chat
 * - Records every outbound email in `mail_audit_logs`
 * ============================================================================
 */

document.addEventListener('DOMContentLoaded', () => {
  const composeModal = document.getElementById('compose-modal');
  const openBtn = document.getElementById('open-compose-btn');
  const closeBtn = document.getElementById('close-compose-btn');
  const cancelBtn = document.getElementById('cancel-compose-btn');
  const composeForm = document.getElementById('compose-form');
  const saveDraftBtn = document.getElementById('save-draft-btn');
  const replyBtn = document.getElementById('reply-btn');
  const forwardBtn = document.getElementById('forward-btn');

  function safeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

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
        const safeEmail = safeHtml(acc.email_address);
        const safeName = safeHtml(acc.employee_name);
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

  window.syncPersonalSignature = async function () {
    const user = window.AppState?.currentUser;
    if (!user) return '';
    const key = getSignatureStorageKey();
    let sig = localStorage.getItem(key);

    try {
      if (window.AppState?.supabase && user.id) {
        const { data, error } = await window.AppState.supabase
          .from('mail_accounts')
          .select('personal_signature')
          .eq('id', user.id)
          .maybeSingle();

        if (!error && data && typeof data.personal_signature === 'string' && data.personal_signature.trim() !== '') {
          sig = data.personal_signature;
          localStorage.setItem(key, sig);
        }
      }
    } catch (err) {
      console.warn('Using local personal signature:', err);
    }

    return sig !== null ? sig : getDefaultSignature();
  };

  window.savePersonalSignature = async function (rawSig) {
    const user = window.AppState?.currentUser;
    if (!user) return;
    const key = getSignatureStorageKey();
    localStorage.setItem(key, rawSig);

    if (window.AppState?.supabase && user.id) {
      await window.AppState.supabase
        .from('mail_accounts')
        .update({ personal_signature: rawSig })
        .eq('id', user.id);
    }
  };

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

  async function loadSignatureControls() {
    const sigBox = document.getElementById('compose-signature');
    const includeToggle = document.getElementById('compose-include-sig');
    if (!sigBox) return;

    sigBox.value = await window.syncPersonalSignature();

    const savedEnabled = localStorage.getItem(`${getSignatureStorageKey()}_enabled`);
    if (includeToggle) {
      includeToggle.checked = savedEnabled === null ? true : savedEnabled === 'true';
    }
    updateSignaturePreview();
  }

  // Personal Signature Settings Modal Controls
  const openSigSettingsBtn = document.getElementById('open-sig-settings-btn');
  const userSigModal = document.getElementById('user-sig-modal');
  const personalSigEditor = document.getElementById('personal-sig-editor');
  const personalSigPreview = document.getElementById('personal-sig-modal-preview');

  openSigSettingsBtn?.addEventListener('click', async () => {
    const currentSig = await window.syncPersonalSignature();
    if (personalSigEditor) personalSigEditor.value = currentSig;
    if (personalSigPreview) {
      personalSigPreview.innerHTML = formatSignatureHtml(currentSig) || '<span style="color:var(--text-muted);font-style:italic;">(Empty signature)</span>';
    }
    userSigModal?.classList.remove('hidden');
  });

  personalSigEditor?.addEventListener('input', () => {
    if (personalSigPreview) {
      personalSigPreview.innerHTML = formatSignatureHtml(personalSigEditor.value) || '<span style="color:var(--text-muted);font-style:italic;">(Empty signature)</span>';
    }
  });

  document.getElementById('close-user-sig-btn')?.addEventListener('click', () => userSigModal?.classList.add('hidden'));
  document.getElementById('cancel-user-sig-btn')?.addEventListener('click', () => userSigModal?.classList.add('hidden'));

  document.getElementById('user-sig-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = (personalSigEditor?.value || '').trim();
    await window.savePersonalSignature(val);
    userSigModal?.classList.add('hidden');
    window.showToast?.('Personal email signature saved!');
  });

  const sigTextarea = document.getElementById('compose-signature');
  const sigCheckbox = document.getElementById('compose-include-sig');
  if (sigTextarea) sigTextarea.addEventListener('input', updateSignaturePreview);
  if (sigCheckbox) sigCheckbox.addEventListener('change', updateSignaturePreview);

  /**
   * DRAFTS SYNC & MANAGEMENT
   */
  window.syncDrafts = async function () {
    const userEmail = (window.AppState?.currentUser?.email_address || '').toLowerCase();
    if (!userEmail) return;

    const localKey = `redone_drafts_${userEmail}`;
    let draftsList = [];
    try {
      draftsList = JSON.parse(localStorage.getItem(localKey) || '[]');
    } catch (e) {
      draftsList = [];
    }

    if (window.AppState?.supabase) {
      const { data, error } = await window.AppState.supabase
        .from('mail_drafts')
        .select('*')
        .ilike('owner_email', userEmail)
        .order('updated_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        draftsList = data;
        localStorage.setItem(localKey, JSON.stringify(data));
      }
    }

    window.AppState.drafts = draftsList;
    if (typeof window.renderMessageList === 'function') {
      window.renderMessageList();
    }
  };

  async function removeDraftById(draftId) {
    if (!draftId) return;
    const userEmail = (window.AppState?.currentUser?.email_address || '').toLowerCase();
    const localKey = `redone_drafts_${userEmail}`;

    window.AppState.drafts = (window.AppState.drafts || []).filter((d) => String(d.id) !== String(draftId));
    localStorage.setItem(localKey, JSON.stringify(window.AppState.drafts));

    if (window.AppState?.supabase && !String(draftId).startsWith('local_')) {
      await window.AppState.supabase.from('mail_drafts').delete().eq('id', draftId);
    }
    if (typeof window.renderMessageList === 'function') window.renderMessageList();
  }

  window.openDraftInCompose = function (draft) {
    openComposeModal({
      draftId: draft.id,
      from: draft.sender_email,
      to: draft.recipient_email,
      subject: draft.subject,
      body: draft.body_text
    });
  };

  saveDraftBtn?.addEventListener('click', async () => {
    const user = window.AppState?.currentUser;
    if (!user) return;

    const existingId = document.getElementById('compose-draft-id')?.value || '';
    const senderEmail = document.getElementById('compose-from')?.value || user.email_address;
    const recipientEmail = (document.getElementById('compose-to')?.value || '').trim();
    const subject = (document.getElementById('compose-subject')?.value || '').trim();
    const bodyText = document.getElementById('compose-body')?.value || '';

    saveDraftBtn.disabled = true;
    saveDraftBtn.textContent = 'Saving...';

    try {
      const payload = {
        owner_email: user.email_address.toLowerCase(),
        sender_email: senderEmail,
        recipient_email: recipientEmail,
        subject: subject,
        body_text: bodyText,
        updated_at: new Date().toISOString()
      };

      if (window.AppState?.supabase) {
        if (existingId && !String(existingId).startsWith('local_')) {
          await window.AppState.supabase.from('mail_drafts').update(payload).eq('id', existingId);
        } else {
          await window.AppState.supabase.from('mail_drafts').insert([payload]);
        }
      } else {
        const localKey = `redone_drafts_${user.email_address.toLowerCase()}`;
        const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
        const next = existing.filter((d) => String(d.id) !== String(existingId));
        next.unshift({ id: existingId || `local_${Date.now()}`, ...payload });
        localStorage.setItem(localKey, JSON.stringify(next));
      }

      await window.syncDrafts();
      window.showToast?.('Draft saved');
      closeComposeModal();
    } catch (err) {
      window.showToast?.('Failed to save draft');
    } finally {
      saveDraftBtn.disabled = false;
      saveDraftBtn.textContent = 'Save Draft';
    }
  });

  async function openComposeModal(prefill = {}) {
    populateSenderDropdown();
    await window.syncGlobalFooter();
    await loadSignatureControls();

    const draftIdEl = document.getElementById('compose-draft-id');
    const titleEl = document.getElementById('compose-modal-title');
    const fromEl = document.getElementById('compose-from');
    const toEl = document.getElementById('compose-to');
    const subjEl = document.getElementById('compose-subject');
    const bodyEl = document.getElementById('compose-body');
    const feedbackEl = document.getElementById('compose-feedback');

    if (draftIdEl) draftIdEl.value = prefill.draftId || '';
    if (titleEl) titleEl.textContent = prefill.draftId ? 'Edit Draft' : 'New Message';
    if (prefill.from && fromEl) fromEl.value = prefill.from;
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
      const draftId = document.getElementById('compose-draft-id')?.value || '';
      const fromSelect = document.getElementById('compose-from');
      const fromEmail = fromSelect?.value || '';
      const fromName = fromSelect?.options[fromSelect.selectedIndex]?.dataset?.name || '';
      const toEmail = (document.getElementById('compose-to')?.value || '').trim();
      const subject = (document.getElementById('compose-subject')?.value || '').trim();
      const rawBody = document.getElementById('compose-body')?.value || '';
      const rawSig = (document.getElementById('compose-signature')?.value || '').trim();
      const includeSig = document.getElementById('compose-include-sig')?.checked;

      await window.savePersonalSignature(rawSig);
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
        const recipientLower = toEmail.toLowerCase();
        const isInternalRecipient =
          (window.AppState?.employees || []).some(
            (emp) => (emp.email_address || '').toLowerCase() === recipientLower
          ) ||
          (window.AppState?.domains || []).some((d) =>
            recipientLower.endsWith(`@${(d.domain_name || '').toLowerCase()}`)
          );

        let relaySucceeded = false;
        let relayErrorMsg = '';

        if (window.AppState?.config?.appsScriptUrl) {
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
            if (result.status === 'success') {
              relaySucceeded = true;
            } else {
              relayErrorMsg = result.message || 'Failed to dispatch email via Resend';
            }
          } catch (netErr) {
            relayErrorMsg = netErr.message || 'Apps Script relay unreachable';
          }
        }

        // For external recipients, require external relay success
        if (!isInternalRecipient && !relaySucceeded) {
          throw new Error(relayErrorMsg || 'Failed to dispatch external email');
        }

        // Persist outbound (and internal inbound) messages directly into Supabase `messages`
        if (window.AppState?.supabase) {
          const nowIso = new Date().toISOString();
          const rowsToInsert = [
            {
              direction: 'outbound',
              sender: fromEmail,
              recipient: toEmail,
              subject: subject,
              body_html: htmlBody,
              created_at: nowIso
            }
          ];

          if (isInternalRecipient) {
            rowsToInsert.push({
              direction: 'inbound',
              sender: fromEmail,
              recipient: toEmail,
              subject: subject,
              body_html: htmlBody,
              created_at: nowIso
            });
          }

          const { data: insertedRows, error: insertErr } = await window.AppState.supabase
            .from('messages')
            .insert(rowsToInsert)
            .select();

          if (insertErr) {
            console.error('Supabase messages insert error:', insertErr);
            window.showToast?.(`DB Mail Save Error: ${insertErr.message}`);
            // Optimistically push into local AppState so Inbox/Sent/All Team Mail update immediately
            rowsToInsert.forEach((row, idx) => {
              window.AppState.messages.unshift({ id: `local_${Date.now()}_${idx}`, ...row });
            });
            window.renderMessageList?.();
          } else if (Array.isArray(insertedRows) && insertedRows.length > 0) {
            window.AppState.messages = [...insertedRows, ...(window.AppState.messages || [])];
            window.renderMessageList?.();
          }
        }

        if (draftId) {
          await removeDraftById(draftId);
        }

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

  /**
   * ==========================================================================
   * LIVE USER-TO-USER TEAM CHAT (SILENT 0.8s SYNC, NO NOTIFICATIONS)
   * ==========================================================================
   */
  let lastChatSnapshot = '';

  window.syncTeamChats = async function (silent = true) {
    const user = window.AppState?.currentUser;
    if (!user || !window.AppState?.supabase) return;

    const myEmail = user.email_address.toLowerCase();
    const { data, error } = await window.AppState.supabase
      .from('team_chats')
      .select('*')
      .or(`sender_email.ilike.${myEmail},recipient_email.ilike.${myEmail}`)
      .order('created_at', { ascending: true })
      .limit(300);

    if (error) {
      throw new Error(error.message);
    }

    if (Array.isArray(data)) {
      window.AppState.chats = data;

      const unreadCount = data.filter(
        (c) => (c.recipient_email || '').toLowerCase() === myEmail && c.is_read === false
      ).length;

      const unreadBadge = document.getElementById('count-chat-unread');
      if (unreadBadge) unreadBadge.textContent = unreadCount;

      const snapshot = JSON.stringify(data.map((c) => `${c.id}:${c.is_read}`));
      if (snapshot !== lastChatSnapshot || !silent) {
        lastChatSnapshot = snapshot;
        window.renderChatRoster();
        window.renderActiveChatThread();
      }
    }
  };

  window.renderChatRoster = function () {
    const rosterEl = document.getElementById('chat-roster-list');
    const user = window.AppState?.currentUser;
    if (!rosterEl || !user) return;

    const myEmail = user.email_address.toLowerCase();
    const query = (document.getElementById('chat-user-search')?.value || '').trim().toLowerCase();
    const teammates = (window.AppState?.employees || []).filter(
      (emp) => emp.is_active !== false && (emp.email_address || '').toLowerCase() !== myEmail
    );

    const filtered = query
      ? teammates.filter(
          (emp) =>
            (emp.employee_name || '').toLowerCase().includes(query) ||
            (emp.email_address || '').toLowerCase().includes(query) ||
            (emp.department || '').toLowerCase().includes(query)
        )
      : teammates;

    if (filtered.length === 0) {
      rosterEl.innerHTML = `<div class="empty-state">No active teammates found.</div>`;
      return;
    }

    const activePartnerEmail = (window.AppState?.activeChatPartner?.email_address || '').toLowerCase();

    rosterEl.innerHTML = filtered
      .map((emp) => {
        const empEmail = (emp.email_address || '').toLowerCase();
        const isSelected = empEmail === activePartnerEmail;
        const unreadFromPartner = (window.AppState?.chats || []).filter(
          (c) =>
            (c.sender_email || '').toLowerCase() === empEmail &&
            (c.recipient_email || '').toLowerCase() === myEmail &&
            c.is_read === false
        ).length;

        return `
          <div class="chat-user-item ${isSelected ? 'active' : ''}" data-chat-email="${safeHtml(emp.email_address)}">
            <div style="min-width:0;">
              <div style="font-size:13.5px;font-weight:600;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${safeHtml(emp.employee_name)}</div>
              <div style="font-size:11px;color:var(--text-muted);font-family:var(--font-mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${safeHtml(emp.department || 'Team')} · ${safeHtml(emp.role)}</div>
            </div>
            ${unreadFromPartner > 0 ? `<span class="counter-badge" style="background:var(--accent);color:#06070b;">${unreadFromPartner}</span>` : ''}
          </div>
        `;
      })
      .join('');

    rosterEl.querySelectorAll('.chat-user-item').forEach((item) => {
      item.addEventListener('click', async () => {
        const targetEmail = (item.dataset.chatEmail || '').toLowerCase();
        const partner = (window.AppState?.employees || []).find(
          (e) => (e.email_address || '').toLowerCase() === targetEmail
        );
        if (!partner) return;

        window.AppState.activeChatPartner = partner;
        document.getElementById('chat-active-partner-name').textContent = partner.employee_name;
        document.getElementById('chat-active-partner-email').textContent = `${partner.email_address} · ${partner.department || 'Team'}`;
        document.getElementById('chat-message-input').disabled = false;
        document.getElementById('chat-send-btn').disabled = false;
        document.getElementById('chat-message-input').focus();

        if (window.innerWidth <= 820) {
          document.querySelector('.chat-roster-col')?.classList.add('mobile-hidden');
          document.getElementById('chat-thread-col')?.classList.remove('mobile-hidden');
        }

        window.renderChatRoster();
        window.renderActiveChatThread();

        // Mark incoming messages from this teammate as read silently
        if (window.AppState?.supabase) {
          await window.AppState.supabase
            .from('team_chats')
            .update({ is_read: true })
            .ilike('sender_email', partner.email_address)
            .ilike('recipient_email', myEmail)
            .eq('is_read', false);
        }
      });
    });
  };

  document.getElementById('chat-mobile-back-btn')?.addEventListener('click', () => {
    document.querySelector('.chat-roster-col')?.classList.remove('mobile-hidden');
    document.getElementById('chat-thread-col')?.classList.add('mobile-hidden');
  });

  window.renderActiveChatThread = function () {
    const feedEl = document.getElementById('chat-messages-feed');
    const user = window.AppState?.currentUser;
    const partner = window.AppState?.activeChatPartner;
    if (!feedEl || !user || !partner) return;

    const myEmail = user.email_address.toLowerCase();
    const partnerEmail = partner.email_address.toLowerCase();

    const conversation = (window.AppState?.chats || []).filter((c) => {
      const s = (c.sender_email || '').toLowerCase();
      const r = (c.recipient_email || '').toLowerCase();
      return (s === myEmail && r === partnerEmail) || (s === partnerEmail && r === myEmail);
    });

    if (conversation.length === 0) {
      feedEl.innerHTML = `<div class="empty-state">No messages yet with ${safeHtml(partner.employee_name)}. Say hello!</div>`;
      return;
    }

    const wasNearBottom = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight < 90;

    feedEl.innerHTML = conversation
      .map((msg) => {
        const isMine = (msg.sender_email || '').toLowerCase() === myEmail;
        const timeStr = msg.created_at
          ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          : '';
        return `
          <div class="chat-bubble-row ${isMine ? 'mine' : 'theirs'}">
            <div class="chat-bubble">${safeHtml(msg.message_text)}</div>
            <div class="chat-bubble-meta">${escapeTime(timeStr)}</div>
          </div>
        `;
      })
      .join('');

    if (wasNearBottom) {
      feedEl.scrollTop = feedEl.scrollHeight;
    }
  };

  function escapeTime(str) {
    return safeHtml(str);
  }

  document.getElementById('chat-user-search')?.addEventListener('input', window.renderChatRoster);

  document.getElementById('chat-send-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = window.AppState?.currentUser;
    const partner = window.AppState?.activeChatPartner;
    const inputEl = document.getElementById('chat-message-input');
    const text = (inputEl?.value || '').trim();

    if (!user || !partner || !text || !window.AppState?.supabase) return;

    inputEl.value = '';
    const optimisticMsg = {
      id: `temp_${Date.now()}`,
      sender_email: user.email_address,
      sender_name: user.employee_name,
      recipient_email: partner.email_address,
      message_text: text,
      is_read: false,
      created_at: new Date().toISOString()
    };

    window.AppState.chats.push(optimisticMsg);
    window.renderActiveChatThread();
    const feedEl = document.getElementById('chat-messages-feed');
    if (feedEl) feedEl.scrollTop = feedEl.scrollHeight;

    const { error: chatInsertErr } = await window.AppState.supabase.from('team_chats').insert([
      {
        sender_email: user.email_address,
        sender_name: user.employee_name,
        recipient_email: partner.email_address,
        message_text: text,
        is_read: false
      }
    ]);

    if (chatInsertErr) {
      console.error('Supabase team_chats insert error:', chatInsertErr);
      window.showToast?.(`DB Chat Error: ${chatInsertErr.message}`);
    }
  });
});
