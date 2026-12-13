(() => {
  const loginView = document.getElementById('loginView');
  const dashboardView = document.getElementById('dashboardView');
  const logoutBtn = document.getElementById('logoutBtn');

  const portalLoginForm = document.getElementById('portalLoginForm');
  const loginBtn = document.getElementById('loginBtn');
  const authMsg = document.getElementById('authMsg');
  const forgotSupportLink = document.getElementById('forgotSupportLink');

  // Cargar número de soporte dinámico desde el servidor
  fetch('/api/portal/support-info')
    .then((res) => (res.ok ? res.json() : null))
    .then((info) => {
      if (info && info.supportWhatsappUrl && forgotSupportLink) {
        forgotSupportLink.href = info.supportWhatsappUrl;
      }
    })
    .catch(() => {
      // Mantener enlace por defecto en el HTML
    });

  function showAuthError(text) {
    authMsg.textContent = text;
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
      data.user.email ? data.user.email : null,
      data.profile.age ? `${data.profile.age} años` : null,
      data.profile.regionPeru ? `Región ${data.profile.regionPeru}` : null,
      `WhatsApp +${data.user.phoneNumber}`,
    ].filter(Boolean);
    document.getElementById('profileSummary').textContent = profileBits.join(' · ');

    const bodyMetricsEl = document.getElementById('bodyMetricsTags');
    const metricBadges = [];
    if (data.profile.weightKg) {
      metricBadges.push(`<span class="tag tag-mint">Peso aprox.: ${escapeHtml(data.profile.weightKg)} kg</span>`);
    }
    if (data.profile.waistReference) {
      metricBadges.push(`<span class="tag tag-mint">Cintura: ${escapeHtml(data.profile.waistReference)}</span>`);
    }
    if (data.profile.dietIntensity) {
      metricBadges.push(`<span class="tag">Nivel: ${escapeHtml(data.profile.dietIntensity)}</span>`);
    }
    if (data.profile.workRoutine) {
      metricBadges.push(`<span class="tag">Rutina: ${escapeHtml(data.profile.workRoutine.replace(/_/g, ' '))}</span>`);
    }
    bodyMetricsEl.innerHTML =
      metricBadges.length > 0
        ? metricBadges.join('')
        : '<span class="tag">Completa tu Día 1 en WhatsApp para ver tu peso, cintura y nivel aquí</span>';

    const threadEl = document.getElementById('threadSummaryText');
    threadEl.textContent =
      data.profile.conversationSummary ||
      'Apenas empieces a armar tus comidas o avances en WhatsApp, aquí verás en qué nos quedamos para nunca perder el hilo.';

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

  portalLoginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authMsg.hidden = true;
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;

    loginBtn.disabled = true;
    loginBtn.textContent = 'Verificando…';
    try {
      const res = await fetch('/api/portal/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        showAuthError(data.error || 'Correo o contraseña incorrectos.');
      } else {
        document.getElementById('loginPassword').value = '';
        await loadMe();
      }
    } catch {
      showAuthError('Error de conexión. Intenta nuevamente.');
    } finally {
      loginBtn.disabled = false;
      loginBtn.textContent = 'Entrar a mi perfil';
    }
  });

  logoutBtn.addEventListener('click', async () => {
    await fetch('/api/portal/logout', { method: 'POST' });
    location.reload();
  });

  void loadMe();
})();
