(() => {
  const loginView = document.getElementById('loginView');
  const dashboardView = document.getElementById('dashboardView');
  const mobileBottomNav = document.getElementById('mobileBottomNav');
  const logoutBtn = document.getElementById('logoutBtn');

  const portalLoginForm = document.getElementById('portalLoginForm');
  const loginBtn = document.getElementById('loginBtn');
  const authMsg = document.getElementById('authMsg');
  const forgotSupportLink = document.getElementById('forgotSupportLink');
  const billingSection = document.getElementById('billingSection');
  const redBlockBillingNotice = document.getElementById('redBlockBillingNotice');
  const billingError = document.getElementById('billingError');
  const paymentBanner = document.getElementById('paymentBanner');
  const familyGroupSection = document.getElementById('familyGroupSection');
  const familySectionTitle = document.getElementById('familySectionTitle');
  const familyRoleBadge = document.getElementById('familyRoleBadge');
  const familySeatsContainer = document.getElementById('familySeatsContainer');
  const familyFeedback = document.getElementById('familyFeedback');
  const changePhoneForm = document.getElementById('changePhoneForm');
  const changePhoneBtn = document.getElementById('changePhoneBtn');
  const changePhoneFeedback = document.getElementById('changePhoneFeedback');
  const upgradeStrip = document.getElementById('upgradeStrip');
  const supportMessagesBox = document.getElementById('supportMessagesBox');
  const supportChatForm = document.getElementById('supportChatForm');
  const supportMessageInput = document.getElementById('supportMessageInput');
  const supportSendBtn = document.getElementById('supportSendBtn');
  const supportFeedback = document.getElementById('supportFeedback');
  const supportFabWrap = document.getElementById('supportFabWrap');
  const supportFabBtn = document.getElementById('supportFabBtn');
  const supportWidget = document.getElementById('supportWidget');
  const supportWidgetClose = document.getElementById('supportWidgetClose');
  const supportUnreadBadge = document.getElementById('supportUnreadBadge');

  const VALID_TABS = ['panel', 'ficha', 'capsulas', 'pagos'];
  let isSupportOpen = false;
  let supportPollTimer = null;

  function setSupportUnreadBadge(count) {
    const num = Number(count || 0);
    if (!supportUnreadBadge) return;
    supportUnreadBadge.textContent = String(num);
    supportUnreadBadge.hidden = num <= 0;
  }

  function openSupportWidget() {
    if (!supportWidget) return;
    isSupportOpen = true;
    supportWidget.hidden = false;
    void loadSupportMessages();
    if (supportPollTimer) window.clearInterval(supportPollTimer);
    supportPollTimer = window.setInterval(() => {
      if (isSupportOpen) void loadSupportMessages();
    }, 12000);
    setTimeout(() => supportMessageInput?.focus(), 100);
  }

  function closeSupportWidget() {
    if (!supportWidget) return;
    isSupportOpen = false;
    supportWidget.hidden = true;
    if (supportPollTimer) {
      window.clearInterval(supportPollTimer);
      supportPollTimer = null;
    }
  }

  function formatDateTimeShort(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('es-PE', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  async function loadSupportMessages() {
    if (!supportMessagesBox) return;
    try {
      const res = await fetch('/api/portal/support/messages');
      if (!res.ok) return;
      const { messages } = await res.json();
      setSupportUnreadBadge(0);

      if (!Array.isArray(messages) || messages.length === 0) {
        supportMessagesBox.innerHTML =
          '<div style="color:var(--muted); font-size:0.84rem; text-align:center; padding:24px 10px">¡Hola! Escribe tu consulta sobre tu cuenta, pagos o Plan Familiar y te responderemos aquí mismo.</div>';
        return;
      }

      supportMessagesBox.innerHTML = messages
        .map((m) => {
          const isUser = m.sender_role === 'USER';
          const cls = isUser ? 'support-msg support-msg-user' : 'support-msg support-msg-admin';
          const author = isUser ? 'Tú' : 'Soporte BioVolt';
          return `
            <div class="${cls}">
              <div>${escapeHtml(m.message)}</div>
              <div class="support-msg-meta">${author} · ${escapeHtml(formatDateTimeShort(m.created_at))}</div>
            </div>
          `;
        })
        .join('');
      supportMessagesBox.scrollTop = supportMessagesBox.scrollHeight;
    } catch {
      // noop
    }
  }

  function switchTab(tabName) {
    const target = VALID_TABS.includes(tabName) ? tabName : 'panel';

    for (const id of VALID_TABS) {
      const section = document.getElementById(`section-${id}`);
      if (section) section.hidden = id !== target;
    }

    document.querySelectorAll('[data-tab]').forEach((btn) => {
      const isMatch = btn.getAttribute('data-tab') === target;
      btn.classList.toggle('active', isMatch);
    });

    if (window.location.hash !== `#${target}`) {
      history.replaceState(null, '', `#${target}`);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resolveInitialTab() {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('payment')) {
      return 'pagos';
    }
    const rawHash = window.location.hash.replace(/^#/, '').toLowerCase();
    if (rawHash === 'billingsection' || rawHash === 'pagos') {
      return 'pagos';
    }
    if (VALID_TABS.includes(rawHash)) {
      return rawHash;
    }
    return 'panel';
  }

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

  // Mostrar aviso al regresar desde Mercado Pago Checkout Pro
  const urlParams = new URLSearchParams(window.location.search);
  const paymentState = urlParams.get('payment');
  if (paymentState && paymentBanner) {
    if (paymentState === 'success') {
      paymentBanner.textContent =
        '¡Pago aprobado con Mercado Pago! Tu plan se está activando automáticamente (si aún no se refleja, recarga en unos segundos).';
      paymentBanner.style.background = 'var(--green-bg)';
      paymentBanner.style.color = 'var(--green-ink)';
      paymentBanner.hidden = false;
    } else if (paymentState === 'pending') {
      paymentBanner.textContent =
        'Tu pago está en proceso de confirmación en Mercado Pago. Apenas se apruebe, activaremos tu plan y te avisaremos por WhatsApp.';
      paymentBanner.style.background = 'var(--amber-bg)';
      paymentBanner.style.color = 'var(--amber-ink)';
      paymentBanner.hidden = false;
    } else if (paymentState === 'failure') {
      paymentBanner.textContent =
        'El pago no pudo completarse en Mercado Pago. Puedes volver a intentarlo con Yape u otra tarjeta cuando desees.';
      paymentBanner.className = 'alert alert-error';
      paymentBanner.hidden = false;
    }
  }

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
      LEAD: 'Prueba Inicial',
      ONBOARDING: 'Día 1 (Onboarding)',
      ACTIVO_FASE_1: 'Fase 1 · Base',
      ACTIVO_FASE_2: 'Fase 2 · Ritmo',
      ACTIVO_FASE_3: 'Fase 3 · Fuerza',
      PAUSADO: 'Pausado',
      BLOQUEADO_ROJO: 'Pausa médica',
    };
    return map[status] || status;
  }

  function formatPlanCode(code) {
    const map = {
      BASICO_MENSUAL: 'Básico Mensual (30 días)',
      BASICO_TRIMESTRAL: 'Básico Trimestral (90 días)',
      FAMILIAR_MENSUAL: 'Familiar Mensual (30 días)',
      PLAN_BASICO: 'Plan Básico',
      PLAN_FAMILIAR: 'Plan Familiar',
      LEAD_FREE: 'Prueba Gratuita (5 mensajes)',
    };
    return map[code] || code;
  }

  function formatDateShort(iso) {
    if (!iso) return 'Pendiente';
    const d = new Date(iso);
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function renderDashboard(data) {
    loginView.hidden = true;
    dashboardView.hidden = false;
    mobileBottomNav.hidden = false;
    logoutBtn.hidden = false;

    const badge = document.getElementById('trafficBadge');
    badge.className = `traffic-badge traffic-${data.user.trafficLight}`;
    badge.textContent = `Semáforo ${data.user.trafficLight}`;

    document.getElementById('welcomeHeading').textContent = `Hola, ${data.user.fullName}`;
    document.getElementById('goalSubtext').textContent = data.profile.currentGoals
      ? `Objetivo: ${data.profile.currentGoals}`
      : 'Tu acompañamiento biológico diario.';

    const waBtn = document.getElementById('openWaBtn');
    if (data.whatsappUrl) {
      waBtn.href = data.whatsappUrl;
      waBtn.hidden = false;
    } else {
      waBtn.hidden = true;
    }

    // Mostrar franja de aviso en Panel si aún es LEAD o PAUSADO (y no es ROJO)
    if (upgradeStrip) {
      const needsUpgrade =
        (data.user.status === 'LEAD' || data.user.status === 'PAUSADO') &&
        data.user.trafficLight !== 'ROJO';
      upgradeStrip.hidden = !needsUpgrade;
    }

    document.getElementById('kpiStatus').textContent = formatStatus(data.user.status);
    document.getElementById('kpiPhaseDays').textContent = data.user.daysInPhase
      ? `Día ${data.user.daysInPhase} en fase`
      : 'Por iniciar';

    document.getElementById('kpiUsage').textContent = `${data.usage.used} / ${data.usage.limit}`;
    const bar = document.getElementById('usageBar');
    bar.style.width = `${data.usage.percent}%`;
    bar.className = `progress-fill ${
      data.usage.percent >= 90 ? 'danger' : data.usage.percent >= 75 ? 'warn' : ''
    }`;
    document.getElementById('kpiReset').textContent = data.usage.isLeadCap
      ? 'Mensajes de prueba'
      : `Renueva ${formatDateShort(data.usage.quotaResetAt)}`;

    document.getElementById('kpiEval').textContent =
      data.user.daysUntilEvaluation !== null ? `${data.user.daysUntilEvaluation} días` : 'Por definir';
    document.getElementById('kpiPlan').textContent = formatPlanCode(data.user.planType);

    document.getElementById('kpiTurns').textContent = `${data.usage.totalTurns}`;
    document.getElementById('kpiLastSeen').textContent = data.usage.lastInteractionAt
      ? `Último: ${formatDateShort(data.usage.lastInteractionAt)}`
      : 'Sin chats aún';

    // Ficha biológica
    const profileBits = [
      data.user.email ? data.user.email : null,
      data.profile.age ? `${data.profile.age} años` : null,
      data.profile.country
        ? data.profile.regionPeru
          ? `${data.profile.country} (${data.profile.regionPeru})`
          : data.profile.country
        : data.profile.regionPeru
          ? `Zona ${data.profile.regionPeru}`
          : null,
      `+${data.user.phoneNumber}`,
    ].filter(Boolean);
    document.getElementById('profileSummary').textContent = profileBits.join(' · ');

    const bodyMetricsEl = document.getElementById('bodyMetricsTags');
    const metricBadges = [];
    if (data.profile.weightKg) {
      metricBadges.push(`<span class="tag tag-mint">Peso: ${escapeHtml(data.profile.weightKg)} kg</span>`);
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
    if (data.profile.cookingMode) {
      const cookingLabels = {
        OLLA_FAMILIAR: 'Cocina: Olla familiar',
        COCINA_SEPARADA: 'Cocina: Por separado',
        MENU_CALLE: 'Cocina: Menú en la calle',
      };
      metricBadges.push(
        `<span class="tag tag-mint">${escapeHtml(cookingLabels[data.profile.cookingMode] || data.profile.cookingMode)}</span>`
      );
    }
    bodyMetricsEl.innerHTML =
      metricBadges.length > 0
        ? metricBadges.join('')
        : '<span class="tag">Completa tu Día 1 en WhatsApp para ver peso, cintura y nivel aquí</span>';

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

    // Cápsulas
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

    // Sección Pagos y Facturación
    document.getElementById('billingPlanTitle').textContent = formatPlanCode(data.user.planType);
    const expInfo = data.user.subscriptionExpiresAt
      ? `Vigente hasta el ${formatDateShort(data.user.subscriptionExpiresAt)}`
      : 'Sin suscripción paga activa todavía';
    document.getElementById('billingPlanMeta').textContent = expInfo;

    const subBadge = document.getElementById('billingStatusBadge');
    const isActiveSub = data.user.subscriptionStatus === 'ACTIVE';
    subBadge.className = `tag ${isActiveSub ? 'tag-mint' : 'tag-warn'}`;
    subBadge.textContent = isActiveSub ? 'ACTIVO' : 'PENDIENTE DE PAGO';

    const isRedBlocked = data.user.trafficLight === 'ROJO';
    if (billingSection) billingSection.hidden = isRedBlocked;
    if (redBlockBillingNotice) redBlockBillingNotice.hidden = !isRedBlocked;

    const historyEl = document.getElementById('paymentHistoryList');
    const payments = Array.isArray(data.payments) ? data.payments : [];
    if (payments.length === 0) {
      historyEl.innerHTML =
        '<div class="payment-row" style="color: var(--muted)">Aún no tienes pagos registrados en tu cuenta.</div>';
    } else {
      historyEl.innerHTML = payments
        .map((p) => {
          const statusClass =
            p.status === 'APPROVED' ? 'tag-mint' : p.status === 'PENDING' ? 'tag-warn' : 'tag';
          const amountLabel =
            p.currency === 'USD'
              ? `$${Number(p.amountUsd ?? 0).toFixed(2)} USD`
              : `S/ ${Number(p.amountPen ?? 0).toFixed(2)}`;
          return `
            <div class="payment-row">
              <div>
                <strong>${escapeHtml(formatPlanCode(p.planCode))}</strong>
                <div style="font-size: 0.78rem; color: var(--muted)">
                  ${escapeHtml(formatDateShort(p.approvedAt || p.createdAt))}${
                    p.paymentMethod ? ` · ${escapeHtml(p.paymentMethod.toUpperCase())}` : ''
                  }
                </div>
              </div>
              <div style="text-align: right">
                <strong>${amountLabel}</strong>
                <div style="margin-top: 3px"><span class="tag ${statusClass}">${escapeHtml(p.status)}</span></div>
              </div>
            </div>
          `;
        })
        .join('');
    }

    renderPortalPricing(data.pricing);
    renderFamilySection(data.family);
    if (supportFabWrap) supportFabWrap.hidden = false;
    setSupportUnreadBadge(data.supportUnreadCount || 0);

    const openHashSupport = window.location.hash.replace(/^#/, '').toLowerCase() === 'soporte';
    switchTab(resolveInitialTab());
    if (openHashSupport) {
      openSupportWidget();
    }
  }

  function renderPortalPricing(pricing) {
    if (!pricing || !Array.isArray(pricing.plans) || pricing.plans.length === 0) return;
    const eyebrow = document.getElementById('billingProviderEyebrow');
    if (eyebrow) {
      eyebrow.textContent =
        pricing.provider === 'PAYPAL'
          ? 'PayPal · Pago internacional en USD'
          : 'Mercado Pago · Tarjetas · Billeteras digitales';
    }
    const grid = document.getElementById('portalPricingGrid');
    if (!grid) return;

    grid.innerHTML = pricing.plans
      .map((plan) => {
        const featuredCls = plan.recommended ? 'price-card price-featured' : 'price-card';
        const btnCls = plan.recommended ? 'btn btn-primary btn-block mp-pay-btn' : 'btn btn-outline btn-block mp-pay-btn';
        const badgeCls = plan.recommended
          ? ''
          : plan.originalPriceDisplay
            ? 'price-badge-promo'
            : 'price-badge-soft';
        const badgeHtml = plan.savingsBadge
          ? `<div class="price-badge ${badgeCls}">${escapeHtml(plan.savingsBadge)}</div>`
          : '';
        const oldRowHtml = plan.originalPriceDisplay
          ? `<div class="price-old-row"><span class="price-strike">Antes ${escapeHtml(plan.originalPriceDisplay)}</span>${plan.discountTag ? `<span class="price-off-pill">${escapeHtml(plan.discountTag)}</span>` : ''}</div>`
          : '';
        return `
          <article class="${featuredCls}" style="padding: 20px; transform: none">
            ${badgeHtml}
            <div class="price-kicker">${escapeHtml(plan.scopeLabel)}</div>
            <h4 style="margin: 0 0 6px; font-size: 1.06rem">${escapeHtml(plan.title)}</h4>
            ${oldRowHtml}
            <div class="price-amount" style="font-size: 1.48rem">
              <strong>${escapeHtml(plan.priceDisplay)}</strong><span class="price-unit">${escapeHtml(plan.unitDisplay)}</span>
            </div>
            <p class="price-desc" style="margin-bottom: 14px">${escapeHtml(plan.subnote)}</p>
            <button type="button" class="${btnCls}" data-plan="${escapeHtml(plan.code)}">
              ${escapeHtml(plan.buttonLabel)}
            </button>
          </article>
        `;
      })
      .join('');
  }

  function showFamilyMsg(text, isError) {
    if (!familyFeedback) return;
    familyFeedback.textContent = text;
    familyFeedback.className = `alert ${isError ? 'alert-error' : ''}`;
    if (!isError) {
      familyFeedback.style.background = 'var(--green-bg)';
      familyFeedback.style.color = 'var(--green-ink)';
    } else {
      familyFeedback.style.background = '';
      familyFeedback.style.color = '';
    }
    familyFeedback.hidden = false;
  }

  function renderFamilySection(family) {
    if (!familyGroupSection || !familySeatsContainer) return;
    if (!family || !family.hasFamilyGroup) {
      familyGroupSection.hidden = true;
      return;
    }

    familyGroupSection.hidden = false;
    if (family.role === 'MEMBER') {
      if (familySectionTitle) familySectionTitle.textContent = 'Tu acceso es parte de un Plan Familiar';
      if (familyRoleBadge) familyRoleBadge.textContent = `Integrante · Cupo ${family.mySeatNumber || ''}`;
      familySeatsContainer.innerHTML = `
        <div style="background: var(--surface-alt); border: 1px solid var(--border); border-radius: 12px; padding: 14px; font-size: 0.9rem">
          <strong>Titular de pagos:</strong> ${escapeHtml(family.ownerDisplayName || 'Titular del grupo')}<br />
          <strong>Vigencia del grupo:</strong> ${escapeHtml(formatDateShort(family.subscriptionExpiresAt))}<br />
          <span style="color: var(--muted); font-size: 0.84rem">
            Tu chat de WhatsApp, tu ficha biológica y tus avances son 100 % privados.
          </span>
        </div>
      `;
      return;
    }

    if (familySectionTitle) familySectionTitle.textContent = 'Gestiona tus 3 cupos del Plan Familiar';
    if (familyRoleBadge) familyRoleBadge.textContent = 'Titular de pagos';

    const seats = Array.isArray(family.seats) ? family.seats : [];
    familySeatsContainer.innerHTML = seats
      .map((seat) => {
        if (seat.seatNumber === 1 || seat.role === 'OWNER') {
          return `
            <div style="background: var(--surface-alt); border: 1.5px solid var(--border); border-radius: 14px; padding: 14px">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap">
                <strong>Cupo ${seat.seatNumber} — ${escapeHtml(seat.displayName || 'Tú')} (Titular)</strong>
                <span class="tag tag-mint">Activo</span>
              </div>
              <div style="font-size:0.84rem; color: var(--muted); margin-top:4px">
                WhatsApp: +${escapeHtml(seat.phoneNumber || '')} · Responsable de la renovación mensual
              </div>
            </div>
          `;
        }

        const statusBadge =
          seat.status === 'ACTIVE'
            ? '<span class="tag tag-mint">Activo</span>'
            : seat.status === 'INVITED'
              ? '<span class="tag tag-warn">Invitado (pendiente registro)</span>'
              : '<span class="tag">Cupo libre</span>';

        const cooldownNote =
          seat.cooldownDaysRemaining > 0
            ? `<div style="font-size:0.8rem; color: var(--amber-ink); margin-top:6px">⏳ Este cupo ya fue cambiado recientemente. Próximo cambio disponible en ${seat.cooldownDaysRemaining} día(s).</div>`
            : '';

        const safetyNote = seat.lastSafetyBlockedNote
          ? `<div style="font-size:0.8rem; color: var(--amber-ink); margin-top:6px">ℹ️ El invitado anterior no pudo activarse por filtro de seguridad clínica. Puedes reasignar este cupo sin consumir tu cambio mensual.</div>`
          : '';

        const inviteActions =
          seat.status === 'INVITED' && seat.inviteUrl
            ? `
              <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:8px">
                ${
                  seat.whatsappShareUrl
                    ? `<a href="${escapeHtml(seat.whatsappShareUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-wa btn-sm">Enviar invitación por WhatsApp</a>`
                    : ''
                }
                <button type="button" class="btn btn-ghost btn-sm copy-invite-btn" data-url="${escapeHtml(seat.inviteUrl)}">
                  Copiar enlace privado
                </button>
              </div>
            `
            : '';

        const canEdit = seat.cooldownDaysRemaining === 0;
        const btnLabel = seat.status === 'EMPTY' ? 'Asignar cupo' : 'Cambiar integrante';

        return `
          <div style="background: var(--surface); border: 1.5px solid var(--border); border-radius: 14px; padding: 14px">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:6px">
              <strong>Cupo ${seat.seatNumber} — ${escapeHtml(seat.displayName || 'Disponible')}</strong>
              ${statusBadge}
            </div>
            ${
              seat.phoneNumber
                ? `<div style="font-size:0.84rem; color: var(--muted)">WhatsApp actual: +${escapeHtml(seat.phoneNumber)}</div>`
                : '<div style="font-size:0.84rem; color: var(--muted)">Asigna aquí a un familiar o amigo (tendrá su propio chat privado).</div>'
            }
            ${inviteActions}
            ${cooldownNote}
            ${safetyNote}
            ${
              canEdit
                ? `
              <form class="family-seat-form" data-seat="${seat.seatNumber}" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-top:10px">
                <input type="text" name="memberName" required placeholder="Nombre del familiar" style="padding:8px 10px; border-radius:10px; border:1.5px solid var(--border); font-family:inherit" />
                <input type="tel" name="memberPhone" required placeholder="WhatsApp (ej. +51 900 123 456)" style="padding:8px 10px; border-radius:10px; border:1.5px solid var(--border); font-family:inherit" />
                <button type="submit" class="btn btn-outline btn-sm">${btnLabel}</button>
              </form>
            `
                : ''
            }
          </div>
        `;
      })
      .join('');
  }

  // Navegación por pestañas (desktop + móvil + botones internos)
  document.addEventListener('click', (event) => {
    const tabBtn = event.target.closest('[data-tab]');
    if (tabBtn) {
      switchTab(tabBtn.getAttribute('data-tab'));
      return;
    }

    const gotoBtn = event.target.closest('[data-goto-tab]');
    if (gotoBtn) {
      switchTab(gotoBtn.getAttribute('data-goto-tab'));
      return;
    }

    const payBtn = event.target.closest('button.mp-pay-btn');
    if (payBtn) {
      void startMercadoPagoCheckout(payBtn);
      return;
    }

    const copyBtn = event.target.closest('button.copy-invite-btn');
    if (copyBtn) {
      const url = copyBtn.getAttribute('data-url') || '';
      if (url && navigator.clipboard) {
        void navigator.clipboard.writeText(url);
        showFamilyMsg('Enlace privado copiado. Compártelo por WhatsApp a tu familiar.', false);
      }
    }
  });

  // Enviar asignación / reemplazo de cupo familiar
  document.addEventListener('submit', async (event) => {
    const seatForm = event.target.closest('form.family-seat-form');
    if (!seatForm) return;
    event.preventDefault();
    if (familyFeedback) familyFeedback.hidden = true;

    const seatNumber = Number(seatForm.getAttribute('data-seat'));
    const memberName = seatForm.querySelector('input[name="memberName"]')?.value.trim() || '';
    const memberPhone = seatForm.querySelector('input[name="memberPhone"]')?.value.trim() || '';
    const submitBtn = seatForm.querySelector('button[type="submit"]');

    if (
      !confirm(
        `¿Confirmas asignar el Cupo ${seatNumber} a ${memberName} (${memberPhone})? Si había otro integrante en este cupo, se pausará su acceso conservando su privacidad y se aplicará el límite de 1 cambio cada 30 días.`
      )
    ) {
      return;
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      const res = await fetch('/api/portal/family/assign-seat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seatNumber, memberName, memberPhone }),
      });
      const data = await res.json();
      if (!res.ok) {
        showFamilyMsg(data.error || 'No se pudo asignar el cupo.', true);
      } else {
        showFamilyMsg(data.message || 'Cupo actualizado.', data.mode === 'SAFETY_BLOCKED_NEUTRAL');
        await loadMe();
      }
    } catch {
      showFamilyMsg('Error de conexión al actualizar el cupo familiar.', true);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  supportFabBtn?.addEventListener('click', () => {
    if (isSupportOpen) closeSupportWidget();
    else openSupportWidget();
  });
  supportWidgetClose?.addEventListener('click', closeSupportWidget);

  supportChatForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (supportFeedback) supportFeedback.hidden = true;
    const message = (supportMessageInput?.value || '').trim();
    if (message.length < 2) return;

    if (supportSendBtn) supportSendBtn.disabled = true;
    try {
      const res = await fetch('/api/portal/support/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (supportFeedback) {
          supportFeedback.textContent = data.error || 'No se pudo enviar tu consulta.';
          supportFeedback.hidden = false;
        }
      } else {
        if (supportMessageInput) supportMessageInput.value = '';
        await loadSupportMessages();
      }
    } catch {
      if (supportFeedback) {
        supportFeedback.textContent = 'Error de conexión al enviar tu consulta.';
        supportFeedback.hidden = false;
      }
    } finally {
      if (supportSendBtn) supportSendBtn.disabled = false;
    }
  });

  // Cambio de número de WhatsApp propio (mantiene historial)
  changePhoneForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (changePhoneFeedback) changePhoneFeedback.hidden = true;
    const newPhoneNumber = document.getElementById('newPhoneInput')?.value.trim() || '';
    const currentPassword = document.getElementById('changePhonePassword')?.value || '';

    if (changePhoneBtn) changePhoneBtn.disabled = true;
    try {
      const res = await fetch('/api/portal/change-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPhoneNumber, currentPassword }),
      });
      const data = await res.json();
      if (changePhoneFeedback) {
        changePhoneFeedback.textContent = data.message || data.error || 'Resultado desconocido.';
        changePhoneFeedback.className = `alert ${res.ok ? '' : 'alert-error'}`;
        if (res.ok) {
          changePhoneFeedback.style.background = 'var(--green-bg)';
          changePhoneFeedback.style.color = 'var(--green-ink)';
        } else {
          changePhoneFeedback.style.background = '';
          changePhoneFeedback.style.color = '';
        }
        changePhoneFeedback.hidden = false;
      }
      if (res.ok) {
        document.getElementById('newPhoneInput').value = '';
        document.getElementById('changePhonePassword').value = '';
        await loadMe();
      }
    } catch {
      if (changePhoneFeedback) {
        changePhoneFeedback.textContent = 'Error de conexión al actualizar tu número.';
        changePhoneFeedback.className = 'alert alert-error';
        changePhoneFeedback.hidden = false;
      }
    } finally {
      if (changePhoneBtn) changePhoneBtn.disabled = false;
    }
  });

  async function startMercadoPagoCheckout(btn) {
    const planCode = btn.getAttribute('data-plan');
    if (!planCode) return;

    if (billingError) billingError.hidden = true;
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Abriendo pasarela de pago…';

    try {
      const res = await fetch('/api/payments/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planCode }),
      });
      const data = await res.json();
      if (!res.ok || !data.checkoutUrl) {
        if (billingError) {
          billingError.textContent =
            data.error || 'No se pudo generar el enlace de Mercado Pago en este momento.';
          billingError.hidden = false;
        }
        btn.disabled = false;
        btn.textContent = originalText;
        return;
      }
      window.location.href = data.checkoutUrl;
    } catch {
      if (billingError) {
        billingError.textContent = 'Error de conexión al generar el pago. Intenta nuevamente.';
        billingError.hidden = false;
      }
      btn.disabled = false;
      btn.textContent = originalText;
    }
  }

  async function loadMe() {
    const res = await fetch('/api/portal/me');
    if (res.ok) {
      const data = await res.json();
      renderDashboard(data);
    } else {
      loginView.hidden = false;
      dashboardView.hidden = true;
      mobileBottomNav.hidden = true;
      if (supportFabWrap) supportFabWrap.hidden = true;
      closeSupportWidget();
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
