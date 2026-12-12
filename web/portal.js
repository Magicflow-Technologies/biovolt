(() => {
  const loginView = document.getElementById('loginView');
  const dashboardView = document.getElementById('dashboardView');
  const logoutBtn = document.getElementById('logoutBtn');

  const otpRequestForm = document.getElementById('otpRequestForm');
  const otpVerifyForm = document.getElementById('otpVerifyForm');
  const requestOtpBtn = document.getElementById('requestOtpBtn');
  const verifyOtpBtn = document.getElementById('verifyOtpBtn');
  const authMsg = document.getElementById('authMsg');

  let activePhone = '';

  function showAuthMsg(text, isError) {
    authMsg.textContent = text;
    authMsg.className = `alert ${isError ? 'alert-error' : ''}`;
    if (!isError) {
      authMsg.style.background = 'var(--green-bg)';
      authMsg.style.color = 'var(--green-ink)';
    } else {
      authMsg.style.background = '';
      authMsg.style.color = '';
    }
    authMsg.hidden = false;
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function formatStatus(status) {
    const map = {
      LEAD: 'Diagnóstico Inicial',
      ONBOARDING: 'Día 1 (Onboarding)',
      ACTIVO_FASE_1: 'Fase 1 · Base',
      ACTIVO_FASE_2: 'Fase 2 · Ritmo',
      ACTIVO_FASE_3: 'Fase 3 · Fuerza',
      PAUSADO: 'Pausado',
      BLOQUEADO_ROJO: 'En pausa médica',
    };
    return map[status] || status;
  }

  function formatDateShort(iso) {
    if (!iso) return 'Pendiente';
    const d = new Date(iso);
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function renderDashboard(data) {
    loginView.hidden = true;
    dashboardView.hidden = false;
    logoutBtn.hidden = false;

    const badge = document.getElementById('trafficBadge');
    badge.className = `traffic-badge traffic-${data.user.trafficLight}`;
    badge.textContent = `Semáforo ${data.user.trafficLight}`;

    document.getElementById('welcomeHeading').textContent = `Hola, ${data.user.fullName}`;
    document.getElementById('goalSubtext').textContent = data.profile.currentGoals
      ? `Objetivo actual: ${data.profile.currentGoals}`
      : 'Tu acompañamiento biológico diario está activo.';

    const waBtn = document.getElementById('openWaBtn');
    if (data.whatsappUrl) {
      waBtn.href = data.whatsappUrl;
      waBtn.hidden = false;
    } else {
      waBtn.hidden = true;
    }

    document.getElementById('kpiStatus').textContent = formatStatus(data.user.status);
    document.getElementById('kpiPhaseDays').textContent = data.user.daysInPhase
      ? `Día ${data.user.daysInPhase} en esta fase`
      : 'Fase por iniciar';

    document.getElementById('kpiUsage').textContent = `${data.usage.used} / ${data.usage.limit}`;
    const bar = document.getElementById('usageBar');
    bar.style.width = `${data.usage.percent}%`;
    bar.className = `progress-fill ${
      data.usage.percent >= 90 ? 'danger' : data.usage.percent >= 75 ? 'warn' : ''
    }`;
    document.getElementById('kpiReset').textContent = data.usage.isLeadCap
      ? 'Mensajes de diagnóstico inicial'
      : `Renueva el ${formatDateShort(data.usage.quotaResetAt)}`;

    document.getElementById('kpiEval').textContent =
      data.user.daysUntilEvaluation !== null ? `En ${data.user.daysUntilEvaluation} días` : 'Por definir';
    document.getElementById('kpiPlan').textContent = `Plan: ${data.user.planType.replace(/_/g, ' ')}`;

    document.getElementById('kpiTurns').textContent = `${data.usage.totalTurns} turnos`;
    document.getElementById('kpiLastSeen').textContent = data.usage.lastInteractionAt
      ? `Último chat: ${formatDateShort(data.usage.lastInteractionAt)}`
      : 'Sin chats registrados aún';

    const profileBits = [
      data.profile.age ? `${data.profile.age} años` : null,
      data.profile.regionPeru ? `Región ${data.profile.regionPeru}` : null,
      `WhatsApp +${data.user.phoneNumber}`,
    ].filter(Boolean);
    document.getElementById('profileSummary').textContent = profileBits.join(' · ');

    const condEl = document.getElementById('conditionsTags');
    condEl.innerHTML =
      data.profile.baselineConditions.length > 0
        ? data.profile.baselineConditions
            .map((c) => `<span class="tag">${escapeHtml(c.replace(/_/g, ' '))}</span>`)
            .join('')
        : '<span class="tag tag-mint">Sin condiciones especiales registradas</span>';

    const labEl = document.getElementById('labFlagsTags');
    labEl.innerHTML =
      data.profile.confirmedLabFlags.length > 0
        ? data.profile.confirmedLabFlags
            .map((f) => `<span class="tag tag-warn">${escapeHtml(f)}</span>`)
            .join('')
        : '<span class="tag tag-mint">Sin alertas de laboratorio confirmadas</span>';

    const guardEl = document.getElementById('guardrailsList');
    guardEl.innerHTML =
      data.guardrails.length > 0
        ? data.guardrails
            .map((g) => `<span class="tag tag-warn">${escapeHtml(g.label)}</span>`)
            .join('')
        : '<span class="tag tag-mint">Sin bloqueos especiales activos</span>';

    const topicsEl = document.getElementById('topicsList');
    topicsEl.innerHTML =
      data.usage.topTopics.length > 0
        ? data.usage.topTopics
            .map((t) => `<span class="tag">${escapeHtml(t.label)} (${t.count})</span>`)
            .join('')
        : '<span class="tag">Escribe en WhatsApp para ver tus temas frecuentes</span>';

    const factsEl = document.getElementById('factsGrid');
    factsEl.innerHTML = data.curiousFacts
      .map(
        (fact) => `
          <article class="fact-card">
            <span class="fact-cat">${escapeHtml(fact.category)}</span>
            <h4>${escapeHtml(fact.title)}</h4>
            <p>${escapeHtml(fact.body)}</p>
          </article>
        `
      )
      .join('');
  }

  async function loadMe() {
    const res = await fetch('/api/portal/me');
    if (res.ok) {
      const data = await res.json();
      renderDashboard(data);
    } else {
      loginView.hidden = false;
      dashboardView.hidden = true;
      logoutBtn.hidden = true;
    }
  }

  otpRequestForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authMsg.hidden = true;
    activePhone = document.getElementById('loginPhone').value.trim();

    requestOtpBtn.disabled = true;
    requestOtpBtn.textContent = 'Enviando código…';
    try {
      const res = await fetch('/api/portal/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: activePhone }),
      });
      const data = await res.json();
      if (!res.ok) {
        showAuthMsg(data.error || 'No se pudo enviar el código.', true);
      } else {
        showAuthMsg(data.message, false);
        otpVerifyForm.hidden = false;
        document.getElementById('otpCode').focus();
      }
    } catch {
      showAuthMsg('Error de conexión. Intenta nuevamente.', true);
    } finally {
      requestOtpBtn.disabled = false;
      requestOtpBtn.textContent = 'Reenviar código por WhatsApp';
    }
  });

  otpVerifyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authMsg.hidden = true;
    const code = document.getElementById('otpCode').value.trim();

    verifyOtpBtn.disabled = true;
    verifyOtpBtn.textContent = 'Verificando…';
    try {
      const res = await fetch('/api/portal/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: activePhone, code }),
      });
      const data = await res.json();
      if (!res.ok) {
        showAuthMsg(data.error || 'Código inválido.', true);
      } else {
        await loadMe();
      }
    } catch {
      showAuthMsg('Error de conexión.', true);
    } finally {
      verifyOtpBtn.disabled = false;
      verifyOtpBtn.textContent = 'Entrar a mi perfil';
    }
  });

  logoutBtn.addEventListener('click', async () => {
    await fetch('/api/portal/logout', { method: 'POST' });
    location.reload();
  });

  void loadMe();
})();
