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

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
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
    const tbody = document.getElementById('usersTableBody');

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

        return `
          <tr>
            <td>
              <strong>${escapeHtml(u.fullName)}</strong>
              <div style="color: var(--muted); font-size:0.82rem">+${escapeHtml(u.phoneNumber)}</div>
              ${u.email ? `<div style="color: var(--primary); font-size:0.78rem">${escapeHtml(u.email)}</div>` : ''}
              <div style="color: var(--muted); font-size:0.78rem">${escapeHtml(u.regionPeru || 'Sin región')}${u.age ? ` · ${u.age} años` : ''}</div>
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
                <button class="btn btn-outline btn-xs" data-action="RESET_QUOTA" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">
                  ↻ Reset cuota
                </button>
                <button class="btn btn-ghost btn-xs" data-action="SET_PASSWORD" data-id="${escapeHtml(u.id)}" data-name="${escapeHtml(u.fullName)}">
                  🔑 Clave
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
      await loadUsers();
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

  void refreshAll();
})();
