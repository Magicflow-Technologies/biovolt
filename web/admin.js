(() => {
  const loginView = document.getElementById('adminLoginView');
  const dashView = document.getElementById('adminDashView');
  const logoutBtn = document.getElementById('adminLogoutBtn');

  const loginForm = document.getElementById('adminLoginForm');
  const loginErr = document.getElementById('adminLoginErr');
  const feedbackBox = document.getElementById('adminFeedback');

  const searchInput = document.getElementById('searchInput');
  const statusFilter = document.getElementById('statusFilter');
  const trafficFilter = document.getElementById('trafficFilter');
  const overQuotaCheck = document.getElementById('overQuotaCheck');
  const refreshBtn = document.getElementById('refreshBtn');

  const proactiveStatusBadge = document.getElementById('proactiveStatusBadge');
  const proactiveStatusSub = document.getElementById('proactiveStatusSub');
  const proactiveTarget = document.getElementById('proactiveTarget');
  const proactiveUserContextBox = document.getElementById('proactiveUserContextBox');
  const proactiveMessageInput = document.getElementById('proactiveMessageInput');
  const proactivePreviewText = document.getElementById('proactivePreviewText');
  const sendProactiveBtn = document.getElementById('sendProactiveBtn');
  const suggestProactiveAiBtn = document.getElementById('suggestProactiveAiBtn');
  const previewInactiveBtn = document.getElementById('previewInactiveBtn');
  const sendInactiveNowBtn = document.getElementById('sendInactiveNowBtn');
  const inactivePreviewBox = document.getElementById('inactivePreviewBox');
  const adminFamilyGroupsList = document.getElementById('adminFamilyGroupsList');
  const createAdvisorForm = document.getElementById('createAdvisorForm');
  const createAdvisorBtn = document.getElementById('createAdvisorBtn');
  const adminAdvisorsList = document.getElementById('adminAdvisorsList');
  const adminSupportUnreadBadge = document.getElementById('adminSupportUnreadBadge');
  const refreshAdminSupportBtn = document.getElementById('refreshAdminSupportBtn');
  const adminSupportThreads = document.getElementById('adminSupportThreads');
  const adminSupportChatHeader = document.getElementById('adminSupportChatHeader');
  const adminSupportContextBox = document.getElementById('adminSupportContextBox');
  const adminSupportMessages = document.getElementById('adminSupportMessages');
  const adminSupportReplyForm = document.getElementById('adminSupportReplyForm');
  const adminSupportReplyInput = document.getElementById('adminSupportReplyInput');
  const adminSupportSuggestBtn = document.getElementById('adminSupportSuggestBtn');
  const adminSupportReplyBtn = document.getElementById('adminSupportReplyBtn');
  let selectedSupportUserId = null;
  let cachedSupportThreads = [];
  let cachedUsers = [];

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function renderUserContextBox(containerEl, ctx) {
    if (!containerEl) return;
    if (!ctx) {
      containerEl.hidden = true;
      containerEl.innerHTML = '';
      return;
    }

    const days = typeof ctx.inactiveDays === 'number' ? ctx.inactiveDays : 0;
    const activityBadge = ctx.neverChatted
      ? `<span class="badge ${days >= 3 ? 'badge-AMARILLO' : 'badge-neutral'}">Sin escribir aún (${days}d)</span>`
      : days >= 3
        ? `<span class="badge ${days >= 7 ? 'badge-ROJO' : 'badge-AMARILLO'}">${days} días sin escribir</span>`
        : `<span class="badge badge-VERDE">${days === 0 ? 'Chat hoy' : `Último chat: hace ${days}d`}</span>`;

    const summaryTitle = ctx.conversationSummary
      ? 'En qué se quedó la última conversación:'
      : ctx.aiIntakeSummary
        ? 'Resumen inicial de ficha (aún sin seguimiento en chat):'
        : 'Resumen de seguimiento:';
    const summaryBody =
      ctx.conversationSummary ||
      ctx.aiIntakeSummary ||
      'Aún no hay resumen registrado para este usuario.';

    const metaExtras = [
      ctx.currentGoals ? `Objetivo: ${ctx.currentGoals}` : '',
      ctx.cookingMode ? `Cocina: ${ctx.cookingMode}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const lp = ctx.learningProgress;
    const learningHtml =
      lp && Array.isArray(lp.items)
        ? `
      <div style="margin-top:8px">
        <div style="font-size:0.76rem; font-weight:700; color:var(--navy); margin-bottom:4px">
          Conceptos dominados: ${lp.explainedCount} / ${lp.applicableCount}
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:4px">
          ${lp.items
            .map((it) => {
              if (it.status === 'EXPLICADO') {
                return `<span class="badge badge-VERDE">✓ ${escapeHtml(it.shortLabel)}</span>`;
              }
              if (it.status === 'NO_APLICA') {
                return `<span class="badge badge-neutral" style="opacity:0.65">— ${escapeHtml(it.shortLabel)}</span>`;
              }
              return `<span class="badge badge-AMARILLO">⏳ ${escapeHtml(it.shortLabel)}</span>`;
            })
            .join('')}
        </div>
      </div>`
        : '';

    containerEl.hidden = false;
    containerEl.innerHTML = `
      <div class="ai-context-meta">
        <span class="badge badge-neutral">${escapeHtml(ctx.status || 'SIN ESTADO')}</span>
        <span class="badge badge-${escapeHtml(ctx.trafficLight || 'VERDE')}">${escapeHtml(ctx.trafficLight || 'VERDE')}</span>
        <span class="badge badge-neutral">${escapeHtml(ctx.planType || '')}${ctx.subscriptionStatus ? ` · ${escapeHtml(ctx.subscriptionStatus)}` : ''}</span>
        ${activityBadge}
      </div>
      ${metaExtras ? `<div style="font-size:0.78rem; color:var(--muted); margin-bottom:4px">${escapeHtml(metaExtras)}</div>` : ''}
      <div style="font-size:0.78rem; font-weight:700; color:var(--navy)">${escapeHtml(summaryTitle)}</div>
      <div class="ai-context-summary">${escapeHtml(summaryBody)}</div>
      ${learningHtml}
      <div style="font-size:0.72rem; color:var(--muted); margin-top:6px">
        Solo resumen operativo (sin historial crudo de WhatsApp ni valores de laboratorio).
      </div>
    `;
  }

  function showFeedback(text, isError) {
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
    }, 5000);
  }

  async function loadOverview() {
    const res = await fetch('/api/admin/overview');
    if (res.status === 401) {
      loginView.hidden = false;
      dashView.hidden = true;
      logoutBtn.hidden = true;
      return false;
    }
    if (!res.ok) return false;

    const data = await res.json();
    loginView.hidden = true;
    dashView.hidden = false;
    logoutBtn.hidden = false;

    document.getElementById('kTotal').textContent = String(data.counts.totalUsers);
    document.getElementById('kBreakdown').textContent = `${data.counts.paused} pausados · ${data.counts.blockedRed} rojo`;
    document.getElementById('kActive').textContent = String(data.counts.active);
    document.getElementById('kLeads').textContent = `${data.counts.leads} leads pendientes de alta`;
    document.getElementById('kOverQuota').textContent = String(data.counts.nearOrOverQuota);
    document.getElementById('kCacheRate').textContent = `${data.deepseek.cacheHitRatePct} %`;
    document.getElementById('kTokens').textContent = `${data.deepseek.cachedPromptTokens.toLocaleString()} / ${data.deepseek.promptTokens.toLocaleString()} tokens`;
    document.getElementById('kRedFlags').textContent = String(data.deepseek.redFlagEvents);
    document.getElementById('kLatency').textContent = `Latencia media: ${data.deepseek.avgLatencyMs} ms`;

    const escEl = document.getElementById('escalationsList');
    escEl.innerHTML =
      data.openEscalations.length > 0
        ? data.openEscalations
            .map(
              (e) => `
              <div class="list-item">
                <strong>${escapeHtml(e.reason)}</strong> · <span class="badge badge-ROJO">${escapeHtml(e.status)}</span>
                <div style="color: var(--muted); margin-top: 3px">${escapeHtml(e.summary)}</div>
              </div>
            `
            )
            .join('')
        : '<div class="list-item" style="color: var(--muted)">Sin escalamientos abiertos.</div>';

    const sugEl = document.getElementById('suggestedCatsList');
    sugEl.innerHTML =
      data.suggestedLabCategories.length > 0
        ? data.suggestedLabCategories
            .map(
              (s) => `
              <div class="list-item">
                <strong>${escapeHtml(s.suggested_name)}</strong> (${s.occurrence_count}x)
                · <span class="badge badge-neutral">${escapeHtml(s.review_status)}</span>
              </div>
            `
            )
            .join('')
        : '<div class="list-item" style="color: var(--muted)">Sin biomarcadores nuevos sugeridos todavía.</div>';

    if (data.proactiveStatus && proactiveStatusBadge && proactiveStatusSub) {
      const ps = data.proactiveStatus;
      if (ps.enabled && ps.templateConfigured) {
        proactiveStatusBadge.textContent = 'Automático ACTIVO';
        proactiveStatusBadge.className = 'badge badge-VERDE';
        proactiveStatusSub.textContent = `Plantilla ${ps.templateName} (${ps.templateLanguageCode}) · Auto-seguimiento a los ${ps.inactiveDays} días (espera ${ps.cooldownDays}d · desde ${ps.sendHourPeru}:00 hora Perú).`;
      } else if (ps.templateConfigured) {
        proactiveStatusBadge.textContent = 'Plantilla lista · Auto APAGADO';
        proactiveStatusBadge.className = 'badge badge-AMARILLO';
        proactiveStatusSub.textContent = `Plantilla ${ps.templateName} lista para envíos manuales desde aquí. Auto-seguimiento 3d apagado (PROACTIVE_FOLLOWUP_ENABLED=false).`;
      } else {
        proactiveStatusBadge.textContent = 'APAGADO (en espera de Meta)';
        proactiveStatusBadge.className = 'badge badge-neutral';
        proactiveStatusSub.textContent = `Configura META_WA_TEMPLATE_GENERAL=biovolt_aviso_general en .env cuando Meta apruebe la plantilla.`;
      }
    }

    if (adminSupportUnreadBadge && data.counts) {
      const unread = Number(data.counts.supportUnreadTotal || 0);
      adminSupportUnreadBadge.textContent = `${unread} sin leer`;
      adminSupportUnreadBadge.className = `badge ${unread > 0 ? 'badge-ROJO' : 'badge-neutral'}`;
    }

    return true;
  }

  async function loadUsers() {
    const params = new URLSearchParams();
    if (searchInput.value.trim()) params.set('q', searchInput.value.trim());
    if (statusFilter.value) params.set('status', statusFilter.value);
    if (trafficFilter.value) params.set('trafficLight', trafficFilter.value);
    if (overQuotaCheck.checked) params.set('overQuota', 'true');

    const res = await fetch(`/api/admin/users?${params.toString()}`);
    if (!res.ok) return;

    const { users } = await res.json();
    cachedUsers = Array.isArray(users) ? users : [];
    const tbody = document.getElementById('usersTableBody');

    if (proactiveTarget && Array.isArray(users)) {
      const prevVal = proactiveTarget.value;
      proactiveTarget.innerHTML =
        '<option value="ALL_ACTIVE">Todos los clientes activos (sin Semáforo Rojo)</option>' +
        users
          .map(
            (u) =>
              `<option value="USER:${escapeHtml(u.id)}">Solo: ${escapeHtml(u.fullName)} (+${escapeHtml(u.phoneNumber)} · ${escapeHtml(u.status)})</option>`
          )
          .join('');
      if (prevVal && Array.from(proactiveTarget.options).some((o) => o.value === prevVal)) {
        proactiveTarget.value = prevVal;
      }
      updateProactivePreview();
      updateProactiveUserContext();
    }

    if (!users || users.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="5" style="text-align:center; color: var(--muted); padding: 28px">No hay usuarios con los filtros seleccionados.</td></tr>';
      return;
    }

    tbody.innerHTML = users
      .map((u) => {
        const barClass = u.isOverQuota ? 'danger' : u.isNearQuota ? 'warn' : '';
        const pctWidth = Math.min(100, u.usagePercent);
        const conds =
          u.baselineConditions.length > 0
            ? u.baselineConditions.map((c) => escapeHtml(c)).join(', ')
            : 'Sin condiciones';
        const flags =
          u.confirmedLabFlags.length > 0
            ? `<div style="margin-top:4px; color: var(--amber-ink); font-size:0.78rem">Labs: ${escapeHtml(
                u.confirmedLabFlags.join(', ')
              )}</div>`
            : '';

        const expText = u.subscriptionExpiresAt
          ? `Vence: ${new Date(u.subscriptionExpiresAt).toLocaleDateString('es-PE')}`
          : 'Sin vencimiento';

        const days = typeof u.inactiveDays === 'number' ? u.inactiveDays : 0;
        let inactivityHtml = '';
        if (u.neverChatted) {
          const cls = days >= 3 ? 'badge-AMARILLO' : 'badge-neutral';
          const label =
            days === 0
              ? 'Sin mensajes aún (hoy)'
              : `Sin escribir (${days} ${days === 1 ? 'día' : 'días'})`;
          inactivityHtml = `<div style="margin-top:6px"><span class="badge ${cls}">${label}</span></div>`;
        } else if (days >= 7) {
          inactivityHtml = `<div style="margin-top:6px"><span class="badge badge-ROJO">Inactivo: ${days} días</span></div>`;
        } else if (days >= 3) {
          inactivityHtml = `<div style="margin-top:6px"><span class="badge badge-AMARILLO">Inactivo: ${days} días</span></div>`;
        } else {
          const label =
            days === 0 ? 'Último chat: hoy' : days === 1 ? 'Último chat: ayer' : `Último chat: hace ${days} días`;
          inactivityHtml = `<div style="margin-top:6px; font-size:0.78rem; color: var(--muted)">${label}</div>`;
        }

        return `
          <tr>
            <td>
              <strong>${escapeHtml(u.fullName)}</strong>
              <div style="color: var(--muted); font-size:0.82rem">+${escapeHtml(u.phoneNumber)}</div>
              ${u.email ? `<div style="color: var(--primary); font-size:0.78rem">${escapeHtml(u.email)}</div>` : ''}
              <div style="color: var(--muted); font-size:0.78rem">${escapeHtml(
                u.country ? (u.regionPeru ? `${u.country} · ${u.regionPeru}` : u.country) : (u.regionPeru || 'Sin país')
              )}${u.age ? ` · ${u.age} años` : ''}</div>
            </td>
            <td>
              <span class="badge badge-neutral">${escapeHtml(u.status)}</span>
              <div style="margin-top:4px; font-size:0.8rem; color: var(--muted)">${escapeHtml(u.planType)} · ${escapeHtml(u.subscriptionStatus)}</div>
              <div style="font-size:0.76rem; color: var(--muted)">${escapeHtml(expText)}</div>
            </td>
            <td>
              <span class="badge badge-${escapeHtml(u.trafficLight)}">${escapeHtml(u.trafficLight)}</span>
              <div style="margin-top:4px; font-size:0.78rem; color: var(--muted)">${conds}</div>
              ${flags}
            </td>
            <td>
              <strong>${u.quotaUsed} / ${u.quotaLimit}</strong> (${u.usagePercent}%)
              <div class="mini-bar"><div class="mini-fill ${barClass}" style="width:${pctWidth}%"></div></div>
              ${inactivityHtml}
              ${
                u.isOverQuota
                  ? '<span class="badge badge-ROJO" style="margin-top:5px">EXCEDIDO</span>'
                  : u.isNearQuota
                    ? '<span class="badge badge-AMARILLO" style="margin-top:5px">CERCA DEL LÍMITE</span>'
                    : ''
              }
            </td>
            <td>
              <div class="action-btns">
                <button class="btn btn-wa btn-xs" data-action="ACTIVATE_PLAN" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">
                  ✓ Dar de alta (30d)
                </button>
                <button class="btn btn-outline btn-xs" data-action="ACTIVATE_FAMILY" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">
                  👨‍👩‍👦 Alta Familiar
                </button>
                <button class="btn btn-outline btn-xs" data-action="RESET_QUOTA" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">
                  ↻ Reset cuota
                </button>
                <button class="btn btn-ghost btn-xs" data-action="SET_PASSWORD" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">
                  🔑 Clave
                </button>
                <button class="btn btn-ghost btn-xs" data-action="CHANGE_PHONE" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">
                  📱 Teléfono
                </button>
                <button class="btn btn-ghost btn-xs" data-action="SET_PHASE_1" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">
                  Fase 1
                </button>
                <button class="btn btn-ghost btn-xs" data-action="SET_PHASE_2" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">
                  Fase 2
                </button>
                <button class="btn btn-ghost btn-xs" data-action="SET_PHASE_3" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">
                  Fase 3
                </button>
                ${
                  u.status !== 'PAUSADO'
                    ? `<button class="btn btn-warn btn-xs" data-action="PAUSE" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">Pausar</button>`
                    : ''
                }
                ${
                  u.status !== 'BLOQUEADO_ROJO'
                    ? `<button class="btn btn-danger btn-xs" data-action="BLOCK_RED" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">Bloquear Rojo</button>`
                    : `<button class="btn btn-outline btn-xs" data-action="UNBLOCK" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">Desbloquear</button>`
                }
                <button class="btn btn-danger btn-xs" data-action="DELETE_USER" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}" title="Eliminar permanentemente de la base de datos">
                  🗑 Eliminar
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  async function refreshAll() {
    const authed = await loadOverview();
    if (authed) {
      await Promise.all([
        loadUsers(),
        loadAdvisors(),
        loadFamilyGroups(),
        loadAdminSupportThreads(),
      ]);
    }
  }

  document.getElementById('usersTableBody').addEventListener('click', async (event) => {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;

    const userId = btn.getAttribute('data-id');
    const action = btn.getAttribute('data-action');
    const name = btn.getAttribute('data-name') || 'este usuario';

    if (action === 'DELETE_USER') {
      if (
        !confirm(
          `¿ELIMINAR PERMANENTEMENTE a ${name} de la base de datos?\n\nSe borrará su usuario, ficha biológica, historial de chat y etiquetas de laboratorio. Esta acción no se puede deshacer.`
        )
      ) {
        return;
      }

      btn.disabled = true;
      try {
        const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
          method: 'DELETE',
        });
        const data = await res.json();
        if (!res.ok) {
          showFeedback(data.error || 'No se pudo eliminar el usuario.', true);
        } else {
          showFeedback(`Usuario ${name} eliminado permanentemente de la base de datos.`, false);
          await refreshAll();
        }
      } catch {
        showFeedback('Error de red al eliminar el usuario.', true);
      } finally {
        btn.disabled = false;
      }
      return;
    }

    let body = null;
    if (action === 'ACTIVATE_PLAN') {
      if (!confirm(`¿Dar de alta a ${name} en Plan Básico por 30 días y notificar por WhatsApp?`)) return;
      body = { action: 'ACTIVATE_PLAN', planType: 'PLAN_BASICO', initialStatus: 'ONBOARDING', days: 30, notifyWhatsApp: true };
    } else if (action === 'ACTIVATE_FAMILY') {
      if (!confirm(`¿Dar de alta a ${name} como TITULAR de Plan Familiar (3 cupos, 30 días) y notificar por WhatsApp?`)) return;
      body = { action: 'ACTIVATE_PLAN', planType: 'PLAN_FAMILIAR', initialStatus: 'ONBOARDING', days: 30, notifyWhatsApp: true };
    } else if (action === 'RESET_QUOTA') {
      if (!confirm(`¿Resetear contador de mensajes de ${name} a 0?`)) return;
      body = { action: 'RESET_QUOTA' };
    } else if (action === 'SET_PASSWORD') {
      const newPassword = prompt(`Ingresa la nueva contraseña temporal para ${name} (mínimo 6 caracteres):`);
      if (!newPassword) return;
      if (newPassword.length < 6) {
        showFeedback('La contraseña debe tener al menos 6 caracteres.', true);
        return;
      }
      body = { action: 'SET_PASSWORD', newPassword };
    } else if (action === 'CHANGE_PHONE') {
      const newPhoneNumber = prompt(`Ingresa el nuevo número de WhatsApp para ${name} (mantiene todo su historial y ficha):`);
      if (!newPhoneNumber) return;
      body = { action: 'CHANGE_PHONE', newPhoneNumber };
    } else if (action === 'SET_PHASE_1') {
      body = { action: 'SET_PHASE', status: 'ACTIVO_FASE_1' };
    } else if (action === 'SET_PHASE_2') {
      body = { action: 'SET_PHASE', status: 'ACTIVO_FASE_2' };
    } else if (action === 'SET_PHASE_3') {
      body = { action: 'SET_PHASE', status: 'ACTIVO_FASE_3' };
    } else if (action === 'PAUSE') {
      if (!confirm(`¿Pausar la cuenta de ${name}?`)) return;
      body = { action: 'PAUSE' };
    } else if (action === 'BLOCK_RED') {
      if (!confirm(`¿Bloquear a ${name} en Semáforo ROJO?`)) return;
      body = { action: 'BLOCK_RED' };
    } else if (action === 'UNBLOCK') {
      if (!confirm(`¿Desbloquear a ${name} a ACTIVO_FASE_1 (AMARILLO)?`)) return;
      body = { action: 'UNBLOCK', trafficLight: 'AMARILLO', status: 'ACTIVO_FASE_1' };
    }

    if (!body) return;

    btn.disabled = true;
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        showFeedback(data.error || 'No se pudo aplicar la acción.', true);
      } else {
        showFeedback(
          `Acción ${action} aplicada a ${name}${data.whatsappNotified ? ' (aviso enviado por WhatsApp)' : ''}.`,
          false
        );
        await refreshAll();
      }
    } catch {
      showFeedback('Error de red al aplicar la acción.', true);
    } finally {
      btn.disabled = false;
    }
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginErr.hidden = true;
    const password = document.getElementById('adminPassword').value;
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = await res.json();
    if (!res.ok) {
      loginErr.textContent = data.error || 'Acceso denegado.';
      loginErr.hidden = false;
      return;
    }
    document.getElementById('adminPassword').value = '';
    await refreshAll();
  });

  logoutBtn.addEventListener('click', async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    location.reload();
  });

  refreshBtn.addEventListener('click', () => void refreshAll());
  searchInput.addEventListener('input', () => void loadUsers());
  statusFilter.addEventListener('change', () => void loadUsers());
  trafficFilter.addEventListener('change', () => void loadUsers());
  overQuotaCheck.addEventListener('change', () => void loadUsers());

  function resolvePreviewFirstName() {
    if (!proactiveTarget) return '[Nombre]';
    const val = proactiveTarget.value || 'ALL_ACTIVE';
    if (!val.startsWith('USER:')) return '[Nombre del cliente]';
    const label = proactiveTarget.options[proactiveTarget.selectedIndex]?.text || '';
    const match = label.match(/^Solo:\s*([^\s(]+)/i);
    return match?.[1] || '[Nombre]';
  }

  function updateProactivePreview() {
    if (!proactiveMessageInput || !proactivePreviewText) return;
    const raw = proactiveMessageInput.value.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    const msg = raw || '[escribe aquí solo el cuerpo, sin repetir "Hola Nombre"]';
    const firstName = resolvePreviewFirstName();
    proactivePreviewText.style.whiteSpace = 'pre-line';
    proactivePreviewText.textContent = `Hola ${firstName}, te escribe tu acompañante de BioVolt para compartirte una actualización sobre tu seguimiento:\n\n${msg}\n\nCuando tengas un momento, respóndeme por aquí si deseas continuar o tienes alguna consulta.`;
  }

  function updateProactiveUserContext() {
    const val = proactiveTarget?.value || 'ALL_ACTIVE';
    const isSingle = val.startsWith('USER:');
    if (suggestProactiveAiBtn) {
      suggestProactiveAiBtn.hidden = !isSingle;
    }
    if (!isSingle) {
      renderUserContextBox(proactiveUserContextBox, null);
      return;
    }
    const uid = val.slice(5);
    const user = cachedUsers.find((u) => u.id === uid) || null;
    renderUserContextBox(proactiveUserContextBox, user);
  }

  proactiveMessageInput?.addEventListener('input', updateProactivePreview);
  proactiveTarget?.addEventListener('change', () => {
    updateProactivePreview();
    updateProactiveUserContext();
  });

  suggestProactiveAiBtn?.addEventListener('click', async () => {
    const val = proactiveTarget?.value || '';
    if (!val.startsWith('USER:')) return;
    const userId = val.slice(5);

    const prevText = suggestProactiveAiBtn.textContent;
    suggestProactiveAiBtn.disabled = true;
    suggestProactiveAiBtn.textContent = '✨ Generando…';
    try {
      const res = await fetch('/api/admin/ai/suggest-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'PROACTIVE', userId }),
      });
      const data = await res.json();
      if (!res.ok) {
        showFeedback(data.error || 'No se pudo generar la sugerencia.', true);
      } else if (data.suggestion && proactiveMessageInput) {
        proactiveMessageInput.value = data.suggestion;
        updateProactivePreview();
        proactiveMessageInput.focus();
        showFeedback(
          data.source === 'AI'
            ? 'Borrador sugerido con IA listo. Revísalo o edítalo antes de enviar.'
            : 'Borrador base generado con el resumen del cliente. Revísalo antes de enviar.',
          false
        );
      }
    } catch {
      showFeedback('Error de red al pedir sugerencia con IA.', true);
    } finally {
      suggestProactiveAiBtn.disabled = false;
      suggestProactiveAiBtn.textContent = prevText;
    }
  });

  sendProactiveBtn?.addEventListener('click', async () => {
    const message = (proactiveMessageInput?.value || '').trim();
    if (message.length < 5) {
      showFeedback('Escribe un mensaje de al menos 5 caracteres.', true);
      return;
    }
    const sel = proactiveTarget?.value || 'ALL_ACTIVE';
    const isSingle = sel.startsWith('USER:');
    const target = isSingle ? 'USER' : 'ALL_ACTIVE';
    const userId = isSingle ? sel.slice(5) : undefined;
    const confirmLabel = isSingle
      ? proactiveTarget.options[proactiveTarget.selectedIndex]?.text || 'este usuario'
      : 'TODOS los clientes activos (sin Semáforo Rojo)';

    if (!confirm(`¿Enviar este aviso por WhatsApp (plantilla Meta) a ${confirmLabel}?`)) return;

    sendProactiveBtn.disabled = true;
    try {
      const res = await fetch('/api/admin/proactive/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, userId, message }),
      });
      const data = await res.json();
      if (!res.ok) {
        showFeedback(data.error || 'No se pudo enviar el aviso.', true);
      } else {
        showFeedback(
          `Aviso enviado: ${data.sentCount} enviados, ${data.failedCount} fallidos (de ${data.targetCount} destinatarios).`,
          data.failedCount > 0 && data.sentCount === 0
        );
        if (data.sentCount > 0 && proactiveMessageInput) {
          proactiveMessageInput.value = '';
          updateProactivePreview();
        }
      }
    } catch {
      showFeedback('Error de red al enviar el aviso.', true);
    } finally {
      sendProactiveBtn.disabled = false;
    }
  });

  async function runInactivityCheck(dryRun) {
    if (
      !dryRun &&
      !confirm(
        '¿Enviar ahora el seguimiento por plantilla Meta a todos los clientes activos con +3 días sin escribir?'
      )
    ) {
      return;
    }
    const btn = dryRun ? previewInactiveBtn : sendInactiveNowBtn;
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/api/admin/proactive/run-inactivity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun }),
      });
      const data = await res.json();
      if (!res.ok) {
        showFeedback(data.error || 'No se pudo consultar/enviar inactivos.', true);
        return;
      }

      if (inactivePreviewBox) {
        inactivePreviewBox.hidden = false;
        if (!data.candidates || data.candidates.length === 0) {
          inactivePreviewBox.innerHTML =
            '<div class="list-item" style="color: var(--muted)">No hay clientes activos pendientes de seguimiento (+3 días sin escribir).</div>';
        } else {
          inactivePreviewBox.innerHTML =
            `<div style="font-size:0.84rem; font-weight:700; color: var(--navy); margin-bottom:6px">${
              dryRun
                ? `Simulación: ${data.candidatesFound} cliente(s) elegibles (no se envió nada):`
                : `Enviado: ${data.sentCount} OK · ${data.failedCount} fallidos:`
            }</div>` +
            data.candidates
              .map(
                (c) => `
                <div class="list-item">
                  <strong>${escapeHtml(c.fullName)}</strong> (+${escapeHtml(c.phoneNumber)}) ·
                  <span class="badge badge-neutral">${escapeHtml(c.status)}</span> ·
                  <span style="color: var(--muted)">${c.inactiveDays} días sin escribir</span>
                  <div style="margin-top:4px; color: var(--muted)">{{2}}: ${escapeHtml(c.messagePreview)}</div>
                </div>
              `
              )
              .join('');
        }
      }

      if (!dryRun) {
        showFeedback(
          `Seguimiento ejecutado: ${data.sentCount} enviados, ${data.failedCount} fallidos.`,
          data.failedCount > 0 && data.sentCount === 0
        );
      }
    } catch {
      showFeedback('Error de red consultando inactivos.', true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function loadAdvisors() {
    if (!adminAdvisorsList) return;
    try {
      const res = await fetch('/api/admin/advisors');
      if (!res.ok) return;
      const { advisors } = await res.json();
      if (!Array.isArray(advisors) || advisors.length === 0) {
        adminAdvisorsList.innerHTML =
          '<div class="list-item" style="color: var(--muted)">Aún no hay cuentas de asesoras creadas. Usa el formulario de arriba para crear la primera.</div>';
        return;
      }
      adminAdvisorsList.innerHTML = advisors
        .map((a) => {
          const lastLogin = a.lastLoginAt
            ? `Último ingreso: ${new Date(a.lastLoginAt).toLocaleString('es-PE', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}`
            : 'Sin ingresos todavía';
          return `
            <div class="list-item" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px">
              <div>
                <strong>${escapeHtml(a.fullName)}</strong>
                <span class="badge ${a.active ? 'badge-VERDE' : 'badge-ROJO'}" style="margin-left:6px">${a.active ? 'Activa' : 'Desactivada'}</span>
                <div style="font-size:0.8rem; color:var(--muted); margin-top:2px">
                  ${escapeHtml(a.email)}${a.whatsappNumber ? ` · WA: ${escapeHtml(a.whatsappNumber)}` : ''} · ${escapeHtml(lastLogin)}
                </div>
              </div>
              <div style="display:flex; gap:6px; flex-wrap:wrap">
                <button type="button" class="btn btn-ghost btn-xs advisor-toggle-btn" data-adv-id="${escapeHtml(a.id)}" data-adv-active="${a.active ? '1' : '0'}">
                  ${a.active ? 'Desactivar' : 'Activar'}
                </button>
                <button type="button" class="btn btn-ghost btn-xs advisor-pass-btn" data-adv-id="${escapeHtml(a.id)}" data-adv-name="${escapeHtml(a.fullName)}">
                  🔑 Cambiar clave
                </button>
              </div>
            </div>
          `;
        })
        .join('');
    } catch {
      // noop
    }
  }

  createAdvisorForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fullName = document.getElementById('newAdvisorName')?.value.trim() || '';
    const email = document.getElementById('newAdvisorEmail')?.value.trim() || '';
    const password = document.getElementById('newAdvisorPass')?.value || '';
    const whatsappNumber = document.getElementById('newAdvisorPhone')?.value.trim() || '';
    if (!fullName || !email || password.length < 6) return;

    if (createAdvisorBtn) createAdvisorBtn.disabled = true;
    try {
      const res = await fetch('/api/admin/advisors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, password, whatsappNumber: whatsappNumber || null }),
      });
      const data = await res.json();
      if (!res.ok) {
        showFeedback(data.error || 'No se pudo crear la cuenta de asesora.', true);
      } else {
        createAdvisorForm.reset();
        showFeedback(`Asesora ${data.advisor.fullName} creada. Ya puede ingresar en /asesor.`, false);
        await loadAdvisors();
      }
    } catch {
      showFeedback('Error de red al crear asesora.', true);
    } finally {
      if (createAdvisorBtn) createAdvisorBtn.disabled = false;
    }
  });

  adminAdvisorsList?.addEventListener('click', async (event) => {
    const toggleBtn = event.target.closest('button.advisor-toggle-btn');
    if (toggleBtn) {
      const id = toggleBtn.getAttribute('data-adv-id');
      const currentlyActive = toggleBtn.getAttribute('data-adv-active') === '1';
      toggleBtn.disabled = true;
      try {
        const res = await fetch(`/api/admin/advisors/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ active: !currentlyActive }),
        });
        const data = await res.json();
        if (!res.ok) {
          showFeedback(data.error || 'No se pudo actualizar estado.', true);
        } else {
          showFeedback(
            `Cuenta de asesora ${currentlyActive ? 'desactivada (sesión revocada)' : 'activada'}.`,
            false
          );
          await loadAdvisors();
        }
      } finally {
        toggleBtn.disabled = false;
      }
      return;
    }

    const passBtn = event.target.closest('button.advisor-pass-btn');
    if (passBtn) {
      const id = passBtn.getAttribute('data-adv-id');
      const name = passBtn.getAttribute('data-adv-name') || 'esta asesora';
      const newPassword = prompt(`Nueva contraseña para ${name} (mínimo 6 caracteres):`);
      if (!newPassword) return;
      if (newPassword.length < 6) {
        showFeedback('La contraseña debe tener al menos 6 caracteres.', true);
        return;
      }
      passBtn.disabled = true;
      try {
        const res = await fetch(`/api/admin/advisors/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newPassword }),
        });
        const data = await res.json();
        if (!res.ok) {
          showFeedback(data.error || 'No se pudo cambiar la contraseña.', true);
        } else {
          showFeedback(`Contraseña actualizada para ${name}.`, false);
        }
      } finally {
        passBtn.disabled = false;
      }
    }
  });

  async function loadFamilyGroups() {
    if (!adminFamilyGroupsList) return;
    try {
      const res = await fetch('/api/admin/family-groups');
      if (!res.ok) return;
      const { groups } = await res.json();
      if (!groups || groups.length === 0) {
        adminFamilyGroupsList.innerHTML =
          '<div class="list-item" style="color: var(--muted)">Aún no hay grupos de Plan Familiar registrados.</div>';
        return;
      }
      adminFamilyGroupsList.innerHTML = groups
        .map((g) => {
          const exp = g.subscriptionExpiresAt
            ? new Date(g.subscriptionExpiresAt).toLocaleDateString('es-PE')
            : 'Sin vencimiento';
          const candidateMembers = g.members.filter(
            (m) => m.status === 'ACTIVE' && m.userId && m.userId !== g.ownerUserId
          );
          const membersHtml = g.members
            .map(
              (m) =>
                `<span class="badge ${m.seatRole === 'OWNER' ? 'badge-VERDE' : 'badge-neutral'}" style="margin-right:6px; margin-top:4px">Cupo ${m.seatNumber}: ${escapeHtml(m.displayName)} (+${escapeHtml(m.phoneNumber)})${m.seatRole === 'OWNER' ? ' · TITULAR' : m.status === 'INVITED' ? ' · INVITADO' : ''}</span>`
            )
            .join('');

          const transferControls =
            candidateMembers.length > 0
              ? `
                <div style="display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-top:10px">
                  <select class="transfer-owner-select" data-group="${escapeHtml(g.id)}" style="padding:6px 10px; border-radius:8px; border:1.5px solid var(--border); font-family:inherit; font-size:0.84rem">
                    ${candidateMembers
                      .map(
                        (cm) =>
                          `<option value="${escapeHtml(cm.userId)}">Nuevo titular: ${escapeHtml(cm.displayName)} (+${escapeHtml(cm.phoneNumber)})</option>`
                      )
                      .join('')}
                  </select>
                  <label style="display:inline-flex; align-items:center; gap:5px; font-size:0.8rem; color:var(--muted)">
                    <input type="checkbox" class="transfer-remove-prev" data-group="${escapeHtml(g.id)}" />
                    Desvincular titular anterior (pérdida/fallecimiento)
                  </label>
                  <button type="button" class="btn btn-outline btn-xs transfer-owner-btn" data-group="${escapeHtml(g.id)}">
                    Transferir titularidad de pago
                  </button>
                </div>
              `
              : '<div style="font-size:0.8rem; color:var(--muted); margin-top:6px">Para transferir la titularidad debe existir al menos otro integrante activo en el grupo.</div>';

          return `
            <div class="list-item" style="padding:12px 0">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px">
                <strong>Titular actual: ${escapeHtml(g.ownerName)} (+${escapeHtml(g.ownerPhone)})</strong>
                <span class="badge badge-neutral">${escapeHtml(g.subscriptionStatus)} · Vence: ${escapeHtml(exp)}</span>
              </div>
              <div style="margin-top:4px">${membersHtml}</div>
              ${transferControls}
            </div>
          `;
        })
        .join('');
    } catch {
      // noop
    }
  }

  adminFamilyGroupsList?.addEventListener('click', async (event) => {
    const btn = event.target.closest('button.transfer-owner-btn');
    if (!btn) return;
    const groupId = btn.getAttribute('data-group');
    const select = adminFamilyGroupsList.querySelector(
      `select.transfer-owner-select[data-group="${groupId}"]`
    );
    const removePrevBox = adminFamilyGroupsList.querySelector(
      `input.transfer-remove-prev[data-group="${groupId}"]`
    );
    const newOwnerUserId = select?.value;
    const removePreviousOwner = Boolean(removePrevBox?.checked);
    if (!groupId || !newOwnerUserId) return;

    if (
      !confirm(
        `¿Confirmas transferir la titularidad de pagos de este Plan Familiar al integrante seleccionado? (No se compartirá ningún historial de chat ni dato médico).`
      )
    ) {
      return;
    }

    btn.disabled = true;
    try {
      const res = await fetch(`/api/admin/family-groups/${encodeURIComponent(groupId)}/transfer-owner`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newOwnerUserId, removePreviousOwner }),
      });
      const data = await res.json();
      if (!res.ok) {
        showFeedback(data.error || 'No se pudo transferir la titularidad.', true);
      } else {
        showFeedback(data.message || 'Titularidad transferida correctamente.', false);
        await refreshAll();
      }
    } catch {
      showFeedback('Error de red al transferir titularidad.', true);
    } finally {
      btn.disabled = false;
    }
  });

  async function loadAdminSupportThreads() {
    if (!adminSupportThreads) return;
    try {
      const res = await fetch('/api/admin/support/threads');
      if (!res.ok) return;
      const { threads } = await res.json();
      cachedSupportThreads = Array.isArray(threads) ? threads : [];

      const totalUnread = cachedSupportThreads.reduce((acc, t) => acc + Number(t.unreadCount || 0), 0);
      if (adminSupportUnreadBadge) {
        adminSupportUnreadBadge.textContent = `${totalUnread} sin leer`;
        adminSupportUnreadBadge.className = `badge ${totalUnread > 0 ? 'badge-ROJO' : 'badge-neutral'}`;
      }

      if (cachedSupportThreads.length === 0) {
        adminSupportThreads.innerHTML =
          '<div style="padding:18px; color:var(--muted); font-size:0.86rem">Sin consultas de soporte todavía.</div>';
        return;
      }

      adminSupportThreads.innerHTML = cachedSupportThreads
        .map((t) => {
          const activeCls = t.userId === selectedSupportUserId ? 'is-active' : '';
          const unreadBadge =
            t.unreadCount > 0
              ? `<span class="badge badge-ROJO">${t.unreadCount} nuevo(s)</span>`
              : '<span style="font-size:0.74rem; color:var(--muted)">Leído</span>';
          const preview =
            t.lastMessage.length > 72 ? `${t.lastMessage.slice(0, 72)}…` : t.lastMessage;
          const timeText = t.lastMessageAt
            ? new Date(t.lastMessageAt).toLocaleString('es-PE', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })
            : '';
          return `
            <button type="button" class="support-thread-btn ${activeCls}" data-support-user="${escapeHtml(t.userId)}">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:6px">
                <strong>${escapeHtml(t.fullName)}</strong>
                ${unreadBadge}
              </div>
              <div style="font-size:0.76rem; color:var(--muted); margin-top:2px">
                +${escapeHtml(t.phoneNumber)}${t.email ? ` · ${escapeHtml(t.email)}` : ''}
              </div>
              <div style="font-size:0.82rem; color:var(--ink); margin-top:5px">
                ${t.lastSenderRole === 'ADMIN' ? '<strong>Tú:</strong> ' : ''}${escapeHtml(preview)}
              </div>
              <div style="font-size:0.72rem; color:var(--muted); margin-top:3px">${escapeHtml(timeText)}</div>
            </button>
          `;
        })
        .join('');

      if (selectedSupportUserId) {
        await openAdminSupportThread(selectedSupportUserId);
      }
    } catch {
      // noop
    }
  }

  async function openAdminSupportThread(userId) {
    selectedSupportUserId = userId;
    const thread = cachedSupportThreads.find((t) => t.userId === userId);
    if (adminSupportChatHeader) {
      adminSupportChatHeader.textContent = thread
        ? `${thread.fullName} (+${thread.phoneNumber})${thread.email ? ` · ${thread.email}` : ''}`
        : 'Conversación de soporte';
    }
    if (adminSupportReplyForm) adminSupportReplyForm.hidden = false;

    adminSupportThreads?.querySelectorAll('.support-thread-btn').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-support-user') === userId);
    });

    try {
      const res = await fetch(`/api/admin/support/threads/${encodeURIComponent(userId)}`);
      if (!res.ok) return;
      const { messages, context } = await res.json();
      renderUserContextBox(adminSupportContextBox, context || null);
      if (!adminSupportMessages) return;

      if (!Array.isArray(messages) || messages.length === 0) {
        adminSupportMessages.innerHTML =
          '<div style="color:var(--muted); font-size:0.86rem">Sin mensajes en este hilo.</div>';
        return;
      }

      adminSupportMessages.innerHTML = messages
        .map((m) => {
          const isAdmin = m.sender_role === 'ADMIN';
          const cls = isAdmin ? 's-bubble s-bubble-admin' : 's-bubble s-bubble-user';
          const who = isAdmin ? 'Tú (Soporte)' : thread?.fullName || 'Usuario';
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
      adminSupportMessages.scrollTop = adminSupportMessages.scrollHeight;
    } catch {
      // noop
    }
  }

  adminSupportThreads?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-support-user]');
    if (!btn) return;
    const uid = btn.getAttribute('data-support-user');
    if (uid) {
      void openAdminSupportThread(uid).then(() => loadAdminSupportThreads());
    }
  });

  refreshAdminSupportBtn?.addEventListener('click', () => void loadAdminSupportThreads());

  adminSupportSuggestBtn?.addEventListener('click', async () => {
    if (!selectedSupportUserId) return;
    const prevText = adminSupportSuggestBtn.textContent;
    adminSupportSuggestBtn.disabled = true;
    adminSupportSuggestBtn.textContent = '✨ Generando…';
    try {
      const res = await fetch('/api/admin/ai/suggest-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'SUPPORT', userId: selectedSupportUserId }),
      });
      const data = await res.json();
      if (!res.ok) {
        showFeedback(data.error || 'No se pudo generar la respuesta sugerida.', true);
      } else if (data.suggestion && adminSupportReplyInput) {
        adminSupportReplyInput.value = data.suggestion;
        adminSupportReplyInput.focus();
        showFeedback(
          data.source === 'AI'
            ? 'Respuesta sugerida con IA lista. Revísala y haz clic en Responder.'
            : 'Borrador base generado. Revísalo antes de responder.',
          false
        );
      }
    } catch {
      showFeedback('Error de red al generar respuesta sugerida.', true);
    } finally {
      adminSupportSuggestBtn.disabled = false;
      adminSupportSuggestBtn.textContent = prevText;
    }
  });

  adminSupportReplyForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!selectedSupportUserId) return;
    const message = (adminSupportReplyInput?.value || '').trim();
    if (!message) return;

    if (adminSupportReplyBtn) adminSupportReplyBtn.disabled = true;
    try {
      const res = await fetch(
        `/api/admin/support/threads/${encodeURIComponent(selectedSupportUserId)}/reply`,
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
        if (adminSupportReplyInput) adminSupportReplyInput.value = '';
        await openAdminSupportThread(selectedSupportUserId);
        await loadAdminSupportThreads();
        showFeedback('Respuesta enviada al perfil del usuario.', false);
      }
    } catch {
      showFeedback('Error de red al responder soporte.', true);
    } finally {
      if (adminSupportReplyBtn) adminSupportReplyBtn.disabled = false;
    }
  });

  previewInactiveBtn?.addEventListener('click', () => void runInactivityCheck(true));
  sendInactiveNowBtn?.addEventListener('click', () => void runInactivityCheck(false));

  void refreshAll();
})();
