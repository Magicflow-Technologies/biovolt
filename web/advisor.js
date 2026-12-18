(() => {
  const loginView = document.getElementById('advisorLoginView');
  const dashView = document.getElementById('advisorDashView');
  const loginForm = document.getElementById('advisorLoginForm');
  const loginErr = document.getElementById('advisorLoginErr');
  const logoutBtn = document.getElementById('advisorLogoutBtn');
  const identityBadge = document.getElementById('advisorIdentityBadge');
  const feedbackBox = document.getElementById('advFeedback');

  const tabCallsBtn = document.getElementById('tabCallsBtn');
  const tabSupportBtn = document.getElementById('tabSupportBtn');
  const callsSection = document.getElementById('callsSection');
  const supportSection = document.getElementById('supportSection');
  const advRefreshBtn = document.getElementById('advRefreshBtn');

  const queueSearch = document.getElementById('queueSearch');
  const queueFilter = document.getElementById('queueFilter');
  const queueList = document.getElementById('queueList');
  const queueCountBadge = document.getElementById('queueCountBadge');

  const emptyClientState = document.getElementById('emptyClientState');
  const clientDetailPane = document.getElementById('clientDetailPane');
  const cFullName = document.getElementById('cFullName');
  const cCallModeBadge = document.getElementById('cCallModeBadge');
  const cTrafficBadge = document.getElementById('cTrafficBadge');
  const cContactMeta = document.getElementById('cContactMeta');
  const cWaCallBtn = document.getElementById('cWaCallBtn');
  const cCopyPayLinkBtn = document.getElementById('cCopyPayLinkBtn');
  const cProfileChips = document.getElementById('cProfileChips');

  const speechMeta = document.getElementById('speechMeta');
  const speechText = document.getElementById('speechText');
  const regenSpeechBtn = document.getElementById('regenSpeechBtn');

  const callOutcomeForm = document.getElementById('callOutcomeForm');
  const callStatusSelect = document.getElementById('callStatusSelect');
  const callNotesInput = document.getElementById('callNotesInput');
  const saveOutcomeBtn = document.getElementById('saveOutcomeBtn');
  const lastCallTrace = document.getElementById('lastCallTrace');

  const quickObjectionsBox = document.getElementById('quickObjectionsBox');
  const copilotForm = document.getElementById('copilotForm');
  const copilotQuestionInput = document.getElementById('copilotQuestionInput');
  const copilotAskBtn = document.getElementById('copilotAskBtn');
  const copilotFeed = document.getElementById('copilotFeed');

  // Soporte
  const advSupportBadge = document.getElementById('advSupportBadge');
  const refreshAdvSupportBtn = document.getElementById('refreshAdvSupportBtn');
  const advSupportThreads = document.getElementById('advSupportThreads');
  const advSupportHeader = document.getElementById('advSupportHeader');
  const advSupportContextBox = document.getElementById('advSupportContextBox');
  const advSupportMessages = document.getElementById('advSupportMessages');
  const advSupportReplyForm = document.getElementById('advSupportReplyForm');
  const advSupportReplyInput = document.getElementById('advSupportReplyInput');
  const advSupportSuggestBtn = document.getElementById('advSupportSuggestBtn');
  const advSupportReplyBtn = document.getElementById('advSupportReplyBtn');

  let cachedClients = [];
  let quickObjections = [];
  let selectedClientId = null;
  let cachedSupportThreads = [];
  let selectedSupportUserId = null;
  const copilotHistoryByUser = new Map();

  function escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function showFeedback(text, isError) {
    if (!feedbackBox) return;
    feedbackBox.textContent = text;
    feedbackBox.className = `alert ${isError ? 'alert-error' : ''}`;
    if (!isError) {
      feedbackBox.style.background = 'var(--green-bg)';
      feedbackBox.style.color = 'var(--green-ink)';
    } else {
      feedbackBox.style.background = '';
      feedbackBox.style.color = '';
    }
    feedbackBox.hidden = false;
    setTimeout(() => {
      feedbackBox.hidden = true;
    }, 4500);
  }

  function callModeMeta(mode) {
    if (mode === 'RED_ALERT') {
      return { label: '🛑 SEMÁFORO ROJO — NO VENDER', cls: 'badge-ROJO' };
    }
    if (mode === 'BIENVENIDA_VIP') {
      return { label: '✅ BIENVENIDA VIP (YA PAGÓ)', cls: 'badge-vip' };
    }
    return { label: '🔥 POR CERRAR VENTA (LEAD)', cls: 'badge-hot' };
  }

  function callStatusLabel(status) {
    switch (status) {
      case 'COMPLETADA':
        return { label: 'Completada', cls: 'badge-VERDE' };
      case 'NO_CONTESTO':
        return { label: 'No contestó', cls: 'badge-AMARILLO' };
      case 'REAGENDAR':
        return { label: 'Reagendar', cls: 'badge-AMARILLO' };
      default:
        return { label: 'Pendiente', cls: 'badge-neutral' };
    }
  }

  function setActiveTab(tab) {
    const isCalls = tab === 'calls';
    tabCallsBtn?.classList.toggle('is-active', isCalls);
    tabSupportBtn?.classList.toggle('is-active', !isCalls);
    if (callsSection) callsSection.hidden = !isCalls;
    if (supportSection) supportSection.hidden = isCalls;
    if (!isCalls) {
      void loadSupportThreads();
    }
  }

  tabCallsBtn?.addEventListener('click', () => setActiveTab('calls'));
  tabSupportBtn?.addEventListener('click', () => setActiveTab('support'));

  async function checkSessionAndLoad() {
    const meRes = await fetch('/api/advisor/me');
    if (meRes.status === 401) {
      loginView.hidden = false;
      dashView.hidden = true;
      logoutBtn.hidden = true;
      identityBadge.hidden = true;
      return;
    }
    if (!meRes.ok) return;
    const { advisor } = await meRes.json();
    loginView.hidden = true;
    dashView.hidden = false;
    logoutBtn.hidden = false;
    identityBadge.hidden = false;
    identityBadge.textContent = advisor.isSuperAdmin
      ? `Vista Admin · ${advisor.fullName}`
      : `Asesora: ${advisor.fullName}`;

    await Promise.all([loadQueue(), loadSupportThreads()]);
  }

  async function loadQueue() {
    const params = new URLSearchParams();
    if (queueSearch?.value.trim()) params.set('q', queueSearch.value.trim());
    if (queueFilter?.value) params.set('filter', queueFilter.value);

    const res = await fetch(`/api/advisor/queue?${params.toString()}`);
    if (res.status === 401) {
      loginView.hidden = false;
      dashView.hidden = true;
      return;
    }
    if (!res.ok) return;

    const data = await res.json();
    cachedClients = Array.isArray(data.clients) ? data.clients : [];
    quickObjections = Array.isArray(data.quickObjections) ? data.quickObjections : [];
    if (queueCountBadge) queueCountBadge.textContent = String(cachedClients.length);
    renderQuickObjections();
    renderQueueList();

    if (selectedClientId) {
      const stillThere = cachedClients.find((c) => c.userId === selectedClientId);
      if (stillThere) {
        renderClientDetail(stillThere, false);
      }
    }
  }

  function renderQueueList() {
    if (!queueList) return;
    if (cachedClients.length === 0) {
      queueList.innerHTML =
        '<div style="padding:20px; text-align:center; color:var(--muted); font-size:0.84rem">No hay clientes en este filtro.</div>';
      return;
    }

    queueList.innerHTML = cachedClients
      .map((c) => {
        const mode = callModeMeta(c.callMode);
        const st = callStatusLabel(c.onboardingCallStatus);
        const activeCls = c.userId === selectedClientId ? 'is-active' : '';
        const createdText = c.createdAt
          ? new Date(c.createdAt).toLocaleString('es-PE', {
              day: '2-digit',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })
          : '';
        return `
          <button type="button" class="queue-item ${activeCls}" data-client-id="${escapeHtml(c.userId)}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px">
              <strong style="color:var(--navy); font-size:0.9rem">${escapeHtml(c.fullName)}</strong>
              <span class="badge ${st.cls}">${escapeHtml(st.label)}</span>
            </div>
            <div style="font-size:0.78rem; color:var(--muted); margin-top:2px">
              +${escapeHtml(c.phoneNumber)} · ${escapeHtml(c.country || 'Sin país')}
            </div>
            <div style="display:flex; gap:5px; flex-wrap:wrap; margin-top:6px">
              <span class="badge ${mode.cls}">${escapeHtml(mode.label)}</span>
              ${c.trafficLight !== 'VERDE' ? `<span class="badge badge-${escapeHtml(c.trafficLight)}">${escapeHtml(c.trafficLight)}</span>` : ''}
            </div>
            <div style="font-size:0.72rem; color:var(--muted); margin-top:5px">
              Registrado: ${escapeHtml(createdText)}${c.onboardingCallAdvisorName ? ` · Gestión: ${escapeHtml(c.onboardingCallAdvisorName)}` : ''}
            </div>
          </button>
        `;
      })
      .join('');
  }

  function renderQuickObjections() {
    if (!quickObjectionsBox) return;
    quickObjectionsBox.innerHTML = quickObjections
      .map(
        (obj, idx) =>
          `<button type="button" class="obj-btn" data-obj-idx="${idx}">${escapeHtml(obj.label)}</button>`
      )
      .join('');
  }

  function renderCopilotFeed(userId) {
    if (!copilotFeed) return;
    const items = copilotHistoryByUser.get(userId) || [];
    if (items.length === 0) {
      copilotFeed.innerHTML =
        '<div style="color:var(--muted); font-size:0.82rem; padding:12px; background:#fff; border:1px dashed var(--border); border-radius:10px">Las respuestas en vivo para este cliente aparecerán aquí en formato corto (3–4 líneas) para leerlas sin pausas incómodas.</div>';
      return;
    }
    copilotFeed.innerHTML = items
      .map(
        (it) => `
        <div class="copilot-entry">
          <div class="copilot-q">❓ ${escapeHtml(it.question)}</div>
          <div class="copilot-a">${escapeHtml(it.answer)}</div>
        </div>
      `
      )
      .join('');
  }

  function renderClientDetail(client, loadSpeechIfNeeded) {
    selectedClientId = client.userId;
    if (emptyClientState) emptyClientState.hidden = true;
    if (clientDetailPane) clientDetailPane.hidden = false;

    const mode = callModeMeta(client.callMode);
    if (cFullName) cFullName.textContent = client.fullName;
    if (cCallModeBadge) {
      cCallModeBadge.textContent = mode.label;
      cCallModeBadge.className = `badge ${mode.cls}`;
    }
    if (cTrafficBadge) {
      cTrafficBadge.textContent = `Semáforo ${client.trafficLight}`;
      cTrafficBadge.className = `badge badge-${client.trafficLight}`;
    }

    const loc = client.country
      ? client.regionPeru
        ? `${client.country} · ${client.regionPeru}`
        : client.country
      : client.regionPeru || 'País no indicado';

    if (cContactMeta) {
      cContactMeta.textContent = `+${client.phoneNumber}${client.email ? ` · ${client.email}` : ''} · ${loc} · ${client.status} (${client.subscriptionStatus})`;
    }

    const cleanPhone = String(client.phoneNumber || '').replace(/\D+/g, '');
    if (cWaCallBtn) {
      cWaCallBtn.href = `https://wa.me/${cleanPhone}`;
    }

    if (cCopyPayLinkBtn) {
      if (client.directPaymentUrl) {
        cCopyPayLinkBtn.hidden = false;
        cCopyPayLinkBtn.dataset.payUrl = client.directPaymentUrl;
      } else {
        cCopyPayLinkBtn.hidden = true;
        cCopyPayLinkBtn.dataset.payUrl = '';
      }
    }

    const heightStr = client.heightCm ? `${(client.heightCm / 100).toFixed(2)} m` : '?';
    const weightStr = client.weightKg ? `${client.weightKg} kg` : '?';
    const bmiStr = client.bmi ? `IMC ${client.bmi}` : '';
    const chips = [
      ['Edad/Sexo', `${client.age ?? '?'} años · ${client.sex ?? '?'}`],
      ['Medidas', `${heightStr} / ${weightStr} ${bmiStr}`.trim()],
      ['Objetivo', client.currentGoals || 'No indicado'],
      ['Cocina', client.cookingMode || 'No indicada'],
      ['Rutina', client.workRoutine || 'No indicada'],
      ['Grasa preferida', client.preferredCookingFat || 'Manteca de cerdo (#1)'],
      ['Kit base', client.baseStaplesStatus || 'Por confirmar'],
      [
        'Condiciones',
        [
          ...(client.baselineConditions || []),
          client.otherConditionsText ? `Otros: ${client.otherConditionsText}` : '',
        ]
          .filter(Boolean)
          .join(', ') || 'Ninguna',
      ],
    ];
    if (cProfileChips) {
      const lp = client.learningProgress;
      const lpHtml =
        lp && Array.isArray(lp.items)
          ? `<div class="chip" style="width:100%; display:flex; align-items:center; flex-wrap:wrap; gap:5px">
              <strong>Aprendizaje (${lp.explainedCount}/${lp.applicableCount}):</strong>
              ${lp.items
                .map((it) => {
                  if (it.status === 'EXPLICADO') {
                    return `<span class="badge badge-VERDE">✓ ${escapeHtml(it.shortLabel)}</span>`;
                  }
                  if (it.status === 'NO_APLICA') {
                    return `<span class="badge badge-neutral" style="opacity:0.6">— ${escapeHtml(it.shortLabel)}</span>`;
                  }
                  return `<span class="badge badge-AMARILLO">⏳ ${escapeHtml(it.shortLabel)}</span>`;
                })
                .join('')}
            </div>`
          : '';
      cProfileChips.innerHTML =
        chips
          .map(([k, v]) => `<div class="chip"><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</div>`)
          .join('') + lpHtml;
    }

    if (callStatusSelect) callStatusSelect.value = client.onboardingCallStatus || 'PENDIENTE';
    if (callNotesInput) callNotesInput.value = client.onboardingCallNotes || '';
    if (lastCallTrace) {
      lastCallTrace.textContent = client.onboardingCallAdvisorName
        ? `Última gestión: ${client.onboardingCallAdvisorName}${
            client.onboardingCallAt
              ? ` · ${new Date(client.onboardingCallAt).toLocaleString('es-PE', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : ''
          }`
        : 'Sin llamadas registradas aún';
    }

    renderCopilotFeed(client.userId);
    queueList?.querySelectorAll('.queue-item').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-client-id') === client.userId);
    });

    if (client.onboardingSpeechCache && !loadSpeechIfNeeded) {
      if (speechText) speechText.textContent = client.onboardingSpeechCache;
      if (speechMeta) speechMeta.textContent = 'Guion cargado de caché';
    } else if (loadSpeechIfNeeded) {
      void fetchSpeech(client.userId, false);
    }
  }

  async function fetchSpeech(userId, forceRegenerate) {
    if (speechText) {
      speechText.textContent = forceRegenerate
        ? '✨ Regenerando guion personalizado con IA según su ficha…'
        : '✨ Preparando guion personalizado para esta llamada…';
    }
    if (regenSpeechBtn) regenSpeechBtn.disabled = true;
    try {
      const res = await fetch(`/api/advisor/clients/${encodeURIComponent(userId)}/speech`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceRegenerate }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (speechText) speechText.textContent = data.error || 'No se pudo generar el guion.';
        return;
      }
      if (selectedClientId !== userId) return;
      if (speechText) speechText.textContent = data.speech;
      if (speechMeta) {
        speechMeta.textContent =
          data.source === 'CACHE'
            ? 'Guion guardado (listo para leer)'
            : data.source === 'AI'
              ? 'Generado con IA según ficha del cliente'
              : 'Guion base generado con la ficha';
      }
      const c = cachedClients.find((x) => x.userId === userId);
      if (c) c.onboardingSpeechCache = data.speech;
    } catch {
      if (speechText) speechText.textContent = 'Error de red cargando el guion.';
    } finally {
      if (regenSpeechBtn) regenSpeechBtn.disabled = false;
    }
  }

  async function askCopilot(question) {
    if (!selectedClientId) return;
    const clean = question.trim();
    if (!clean) return;
    const uid = selectedClientId;

    const prevText = copilotAskBtn?.textContent || '⚡ Consultar';
    if (copilotAskBtn) {
      copilotAskBtn.disabled = true;
      copilotAskBtn.textContent = '…';
    }
    try {
      const res = await fetch(`/api/advisor/clients/${encodeURIComponent(uid)}/copilot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        showFeedback(data.error || 'No se pudo consultar al copiloto.', true);
        return;
      }
      const list = copilotHistoryByUser.get(uid) || [];
      list.unshift({ question: clean, answer: data.answer });
      copilotHistoryByUser.set(uid, list.slice(0, 12));
      if (selectedClientId === uid) {
        renderCopilotFeed(uid);
      }
      if (copilotQuestionInput) copilotQuestionInput.value = '';
    } catch {
      showFeedback('Error de red consultando al Copiloto IA.', true);
    } finally {
      if (copilotAskBtn) {
        copilotAskBtn.disabled = false;
        copilotAskBtn.textContent = prevText;
      }
    }
  }

  queueList?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-client-id]');
    if (!btn) return;
    const uid = btn.getAttribute('data-client-id');
    const client = cachedClients.find((c) => c.userId === uid);
    if (client) {
      renderClientDetail(client, true);
    }
  });

  regenSpeechBtn?.addEventListener('click', () => {
    if (selectedClientId) void fetchSpeech(selectedClientId, true);
  });

  cCopyPayLinkBtn?.addEventListener('click', async () => {
    const url = cCopyPayLinkBtn.dataset.payUrl || '';
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      showFeedback('Enlace directo de pago copiado. Pégalo en tu WhatsApp para enviárselo.', false);
    } catch {
      prompt('Copia este enlace directo de pago para enviárselo por WhatsApp:', url);
    }
  });

  quickObjectionsBox?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-obj-idx]');
    if (!btn) return;
    const idx = Number(btn.getAttribute('data-obj-idx'));
    const obj = quickObjections[idx];
    if (obj) {
      void askCopilot(obj.question);
    }
  });

  copilotForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (copilotQuestionInput?.value) {
      void askCopilot(copilotQuestionInput.value);
    }
  });

  callOutcomeForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!selectedClientId) return;
    const status = callStatusSelect?.value || 'PENDIENTE';
    const notes = callNotesInput?.value || '';

    if (saveOutcomeBtn) saveOutcomeBtn.disabled = true;
    try {
      const res = await fetch(
        `/api/advisor/clients/${encodeURIComponent(selectedClientId)}/call-status`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status, notes }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        showFeedback(data.error || 'No se pudo guardar el seguimiento.', true);
      } else {
        showFeedback('Seguimiento de llamada guardado y sincronizado con el bot.', false);
        await loadQueue();
      }
    } catch {
      showFeedback('Error de red al guardar el seguimiento.', true);
    } finally {
      if (saveOutcomeBtn) saveOutcomeBtn.disabled = false;
    }
  });

  // ============================================================================
  // CHAT DE SOPORTE PARA ASESORAS
  // ============================================================================
  function renderSupportContext(ctx) {
    if (!advSupportContextBox) return;
    if (!ctx) {
      advSupportContextBox.hidden = true;
      return;
    }
    const summary =
      ctx.conversationSummary || ctx.aiIntakeSummary || 'Sin resumen de seguimiento aún.';
    const lp = ctx.learningProgress;
    const lpRow =
      lp && Array.isArray(lp.items)
        ? `<div style="margin-top:6px; display:flex; gap:4px; flex-wrap:wrap; align-items:center">
            <strong style="color:var(--navy); font-size:0.76rem">Dominado (${lp.explainedCount}/${lp.applicableCount}):</strong>
            ${lp.items
              .map((it) =>
                it.status === 'EXPLICADO'
                  ? `<span class="badge badge-VERDE">✓ ${escapeHtml(it.shortLabel)}</span>`
                  : it.status === 'NO_APLICA'
                    ? `<span class="badge badge-neutral" style="opacity:0.6">— ${escapeHtml(it.shortLabel)}</span>`
                    : `<span class="badge badge-AMARILLO">⏳ ${escapeHtml(it.shortLabel)}</span>`
              )
              .join('')}
          </div>`
        : '';
    advSupportContextBox.hidden = false;
    advSupportContextBox.innerHTML = `
      <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:5px">
        <span class="badge badge-neutral">${escapeHtml(ctx.status)}</span>
        <span class="badge badge-${escapeHtml(ctx.trafficLight)}">${escapeHtml(ctx.trafficLight)}</span>
        <span class="badge badge-neutral">${escapeHtml(ctx.planType)} · ${escapeHtml(ctx.subscriptionStatus)}</span>
      </div>
      <strong style="color:var(--navy)">Último resumen:</strong> ${escapeHtml(summary)}
      ${lpRow}
    `;
  }

  async function loadSupportThreads() {
    if (!advSupportThreads) return;
    try {
      const res = await fetch('/api/advisor/support/threads');
      if (!res.ok) return;
      const { threads } = await res.json();
      cachedSupportThreads = Array.isArray(threads) ? threads : [];

      const totalUnread = cachedSupportThreads.reduce((acc, t) => acc + Number(t.unreadCount || 0), 0);
      if (advSupportBadge) {
        advSupportBadge.textContent = String(totalUnread);
        advSupportBadge.className = `badge ${totalUnread > 0 ? 'badge-ROJO' : 'badge-neutral'}`;
      }

      if (cachedSupportThreads.length === 0) {
        advSupportThreads.innerHTML =
          '<div style="padding:18px; color:var(--muted); font-size:0.86rem">Sin consultas de soporte todavía.</div>';
        return;
      }

      advSupportThreads.innerHTML = cachedSupportThreads
        .map((t) => {
          const activeCls = t.userId === selectedSupportUserId ? 'is-active' : '';
          const unread =
            t.unreadCount > 0
              ? `<span class="badge badge-ROJO">${t.unreadCount} nuevo(s)</span>`
              : '<span style="font-size:0.74rem; color:var(--muted)">Leído</span>';
          const preview =
            t.lastMessage.length > 68 ? `${t.lastMessage.slice(0, 68)}…` : t.lastMessage;
          return `
            <button type="button" class="support-thread-btn ${activeCls}" data-sup-uid="${escapeHtml(t.userId)}">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:6px">
                <strong>${escapeHtml(t.fullName)}</strong>
                ${unread}
              </div>
              <div style="font-size:0.75rem; color:var(--muted); margin-top:2px">+${escapeHtml(t.phoneNumber)}</div>
              <div style="font-size:0.81rem; margin-top:4px">${t.lastSenderRole === 'ADMIN' ? '<strong>Equipo:</strong> ' : ''}${escapeHtml(preview)}</div>
            </button>
          `;
        })
        .join('');
    } catch {
      // noop
    }
  }

  async function openSupportThread(userId) {
    selectedSupportUserId = userId;
    const t = cachedSupportThreads.find((x) => x.userId === userId);
    if (advSupportHeader) {
      advSupportHeader.textContent = t
        ? `${t.fullName} (+${t.phoneNumber})${t.email ? ` · ${t.email}` : ''}`
        : 'Chat de soporte';
    }
    if (advSupportReplyForm) advSupportReplyForm.hidden = false;

    try {
      const res = await fetch(`/api/advisor/support/threads/${encodeURIComponent(userId)}`);
      if (!res.ok) return;
      const { messages, context } = await res.json();
      renderSupportContext(context || null);
      if (!advSupportMessages) return;

      advSupportMessages.innerHTML = (messages || [])
        .map((m) => {
          const isTeam = m.sender_role === 'ADMIN';
          const cls = isTeam ? 's-bubble s-bubble-admin' : 's-bubble s-bubble-user';
          const who = isTeam ? 'Soporte BioVolt' : t?.fullName || 'Cliente';
          const when = new Date(m.created_at).toLocaleString('es-PE', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          });
          return `
            <div class="${cls}">
              <div>${escapeHtml(m.message)}</div>
              <div style="font-size:0.7rem; color:var(--muted); margin-top:4px">${escapeHtml(who)} · ${escapeHtml(when)}</div>
            </div>
          `;
        })
        .join('');
      advSupportMessages.scrollTop = advSupportMessages.scrollHeight;
    } catch {
      // noop
    }
  }

  advSupportThreads?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-sup-uid]');
    if (!btn) return;
    const uid = btn.getAttribute('data-sup-uid');
    if (uid) {
      void openSupportThread(uid).then(() => loadSupportThreads());
    }
  });

  refreshAdvSupportBtn?.addEventListener('click', () => void loadSupportThreads());

  advSupportSuggestBtn?.addEventListener('click', async () => {
    if (!selectedSupportUserId) return;
    const prev = advSupportSuggestBtn.textContent;
    advSupportSuggestBtn.disabled = true;
    advSupportSuggestBtn.textContent = '✨ Generando…';
    try {
      const res = await fetch(
        `/api/advisor/support/threads/${encodeURIComponent(selectedSupportUserId)}/suggest`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (res.ok && data.suggestion && advSupportReplyInput) {
        advSupportReplyInput.value = data.suggestion;
        advSupportReplyInput.focus();
      } else {
        showFeedback(data.error || 'No se pudo generar sugerencia.', true);
      }
    } catch {
      showFeedback('Error de red al pedir sugerencia.', true);
    } finally {
      advSupportSuggestBtn.disabled = false;
      advSupportSuggestBtn.textContent = prev;
    }
  });

  advSupportReplyForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!selectedSupportUserId) return;
    const message = (advSupportReplyInput?.value || '').trim();
    if (!message) return;

    if (advSupportReplyBtn) advSupportReplyBtn.disabled = true;
    try {
      const res = await fetch(
        `/api/advisor/support/threads/${encodeURIComponent(selectedSupportUserId)}/reply`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        showFeedback(data.error || 'No se pudo enviar la respuesta.', true);
      } else {
        if (advSupportReplyInput) advSupportReplyInput.value = '';
        await openSupportThread(selectedSupportUserId);
        await loadSupportThreads();
        showFeedback('Respuesta enviada al cliente.', false);
      }
    } catch {
      showFeedback('Error de red al responder.', true);
    } finally {
      if (advSupportReplyBtn) advSupportReplyBtn.disabled = false;
    }
  });

  loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginErr.hidden = true;
    const email = document.getElementById('advisorEmail').value;
    const password = document.getElementById('advisorPassword').value;
    const res = await fetch('/api/advisor/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      loginErr.textContent = data.error || 'Acceso denegado.';
      loginErr.hidden = false;
      return;
    }
    document.getElementById('advisorPassword').value = '';
    await checkSessionAndLoad();
  });

  logoutBtn?.addEventListener('click', async () => {
    await fetch('/api/advisor/logout', { method: 'POST' });
    location.reload();
  });

  advRefreshBtn?.addEventListener('click', () => {
    void Promise.all([loadQueue(), loadSupportThreads()]);
  });
  queueSearch?.addEventListener('input', () => void loadQueue());
  queueFilter?.addEventListener('change', () => void loadQueue());

  void checkSessionAndLoad();
})();
