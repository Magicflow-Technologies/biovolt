(() => {
  // Carrusel del Hero (autoplay suave + pausa al interactuar + swipe táctil)
  const heroCarousel = document.getElementById('heroCarousel');
  if (heroCarousel) {
    const slides = Array.from(heroCarousel.querySelectorAll('.hero-slide'));
    const dots = Array.from(heroCarousel.querySelectorAll('.hero-dot'));
    const prevBtn = document.getElementById('heroPrev');
    const nextBtn = document.getElementById('heroNext');
    let current = 0;
    let timerId = null;
    let touchStartX = null;

    function goToSlide(index) {
      if (!slides.length) return;
      current = ((index % slides.length) + slides.length) % slides.length;
      slides.forEach((slide, i) => {
        const active = i === current;
        slide.classList.toggle('is-active', active);
        slide.setAttribute('aria-hidden', active ? 'false' : 'true');
      });
      dots.forEach((dot, i) => {
        const active = i === current;
        dot.classList.toggle('is-active', active);
        dot.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }

    function startAutoplay() {
      stopAutoplay();
      timerId = window.setInterval(() => goToSlide(current + 1), 6500);
    }

    function stopAutoplay() {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    }

    prevBtn?.addEventListener('click', () => {
      goToSlide(current - 1);
      startAutoplay();
    });
    nextBtn?.addEventListener('click', () => {
      goToSlide(current + 1);
      startAutoplay();
    });
    dots.forEach((dot) => {
      dot.addEventListener('click', () => {
        const target = Number(dot.getAttribute('data-target') || '0');
        goToSlide(target);
        startAutoplay();
      });
    });

    heroCarousel.addEventListener('mouseenter', stopAutoplay);
    heroCarousel.addEventListener('mouseleave', startAutoplay);
    heroCarousel.addEventListener(
      'touchstart',
      (e) => {
        touchStartX = e.changedTouches[0]?.clientX ?? null;
        stopAutoplay();
      },
      { passive: true }
    );
    heroCarousel.addEventListener(
      'touchend',
      (e) => {
        const endX = e.changedTouches[0]?.clientX ?? null;
        if (touchStartX !== null && endX !== null && Math.abs(endX - touchStartX) > 40) {
          goToSlide(endX < touchStartX ? current + 1 : current - 1);
        }
        touchStartX = null;
        startAutoplay();
      },
      { passive: true }
    );

    startAutoplay();
  }

  const form = document.getElementById('registerForm');
  const submitBtn = document.getElementById('submitBtn');
  const errorBox = document.getElementById('formError');
  const resultPanel = document.getElementById('resultPanel');
  const countrySelect = document.getElementById('country');
  const regionPeruGroup = document.getElementById('regionPeruGroup');
  const regionPeruSelect = document.getElementById('regionPeru');
  const phoneInput = document.getElementById('phoneNumber');
  const urlParams = new URLSearchParams(window.location.search);
  const inviteToken = (urlParams.get('invite') || '').trim();

  const COUNTRY_PHONE_PLACEHOLDERS = {
    'Perú': 'Ej. +51 900 123 456',
    Colombia: 'Ej. +57 300 123 4567',
    'México': 'Ej. +52 55 1234 5678',
    Chile: 'Ej. +56 9 1234 5678',
    Ecuador: 'Ej. +593 99 123 4567',
    Argentina: 'Ej. +54 9 11 1234 5678',
    Bolivia: 'Ej. +591 700 12345',
    Uruguay: 'Ej. +598 99 123 456',
    Paraguay: 'Ej. +595 981 123 456',
    'España': 'Ej. +34 600 123 456',
    'Estados Unidos': 'Ej. +1 305 555 0199',
    'Canadá': 'Ej. +1 416 555 0199',
  };

  // Cargar precios dinámicos según región (LATAM PEN vs EE.UU./Canadá/Europa USD con PayPal)
  async function loadDynamicLandingPricing() {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      const previewTier = urlParams.get('tier') || '';
      const qs = new URLSearchParams();
      if (tz) qs.set('tz', tz);
      if (previewTier) qs.set('tier', previewTier);
      const res = await fetch(`/api/payments/plans?${qs.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.tier !== 'TIER1_USD' || !Array.isArray(data.plans)) return;

      const byCode = Object.fromEntries(data.plans.map((p) => [p.code, p]));
      const basico = byCode.BASICO_MENSUAL;
      const trimestral = byCode.BASICO_TRIMESTRAL;
      const familiar = byCode.FAMILIAR_MENSUAL;

      const setText = (id, txt) => {
        const el = document.getElementById(id);
        if (el && txt) el.textContent = txt;
      };

      const seasonBanner = document.getElementById('seasonPromoBanner');
      if (seasonBanner) seasonBanner.hidden = true;
      const basicoBadge = document.getElementById('planBasicoBadge');
      if (basicoBadge) basicoBadge.hidden = true;
      document.querySelectorAll('.price-old-row').forEach((el) => {
        el.hidden = true;
      });
      const famBadge = document.getElementById('planFamiliarBadge');
      if (famBadge) {
        famBadge.classList.remove('price-badge-promo');
        famBadge.classList.add('price-badge-soft');
      }

      if (basico) {
        setText('heroPlansBtn', `Ver planes desde ${basico.priceDisplay} USD/mes`);
        setText('planBasicoPrice', basico.priceDisplay);
        setText('planBasicoUnit', basico.unitDisplay);
      }
      if (trimestral) {
        setText('planTrimestralBadge', trimestral.savingsBadge);
        setText('planTrimestralPrice', trimestral.priceDisplay);
        setText('planTrimestralUnit', trimestral.unitDisplay);
        setText('planTrimestralSubnote', trimestral.subnote);
        setText('planTrimestralCta', `Empezar Trimestral (${trimestral.priceDisplay} USD)`);
      }
      if (familiar) {
        setText('planFamiliarBadge', familiar.savingsBadge);
        setText('planFamiliarPrice', familiar.priceDisplay);
        setText('planFamiliarUnit', familiar.unitDisplay);
        setText('planFamiliarSubnote', familiar.subnote);
      }
      setText('pricingEyebrow', 'Planes transparentes · Pago seguro en USD con PayPal');
      const trustBar = document.getElementById('paymentTrustBar');
      if (trustBar) {
        trustBar.innerHTML =
          '<span>🔒 Pagos procesados con <strong>PayPal</strong></span><span>·</span><span>Tarjetas internacionales Visa / Mastercard</span><span>·</span><span>Activación automática al instante</span>';
      }
    } catch {
      // Fallback silencioso a los precios por defecto
    }
  }
  void loadDynamicLandingPricing();

  function syncCountryRegionVisibility() {
    if (!countrySelect || !regionPeruGroup || !regionPeruSelect) return;
    const isPeru = countrySelect.value === 'Perú';
    regionPeruGroup.hidden = !isPeru;
    regionPeruSelect.required = isPeru;
    if (!isPeru) {
      regionPeruSelect.value = '';
    }
    if (phoneInput) {
      phoneInput.placeholder =
        COUNTRY_PHONE_PLACEHOLDERS[countrySelect.value] || 'Ej. +51 900 123 456';
    }
  }

  countrySelect?.addEventListener('change', syncCountryRegionVisibility);
  syncCountryRegionVisibility();

  // Si entran directo a /registro o con invitación familiar (?invite=...), desplazar al formulario
  if (window.location.pathname === '/registro' || inviteToken) {
    const regSection = document.getElementById('registro');
    if (regSection) {
      if (inviteToken && form) {
        const notice = document.createElement('div');
        notice.className = 'alert';
        notice.style.background = 'var(--green-bg)';
        notice.style.color = 'var(--green-ink)';
        notice.style.marginBottom = '16px';
        notice.textContent =
          '👨‍👩‍👦 Invitación de Plan Familiar detectada: completa tu ficha privada y tu acceso quedará activo sin pagar nada.';
        form.prepend(notice);
      }
      setTimeout(() => regSection.scrollIntoView({ behavior: 'smooth' }), 120);
    }
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function clearError() {
    errorBox.textContent = '';
    errorBox.hidden = true;
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderResult(data) {
    form.hidden = true;
    resultPanel.hidden = false;

    const badgeTextMap = {
      VERDE: '🟢 Semáforo VERDE — Apto para comenzar',
      AMARILLO: '🟡 Semáforo AMARILLO — Apto con adaptaciones seguras',
      ROJO: '🔴 Semáforo ROJO — Requiere visto bueno médico previo',
    };

    const titleMap = {
      VERDE: '¡Tu registro quedó listo!',
      AMARILLO: '¡Registro completado con adaptaciones de seguridad!',
      ROJO: 'Priorizamos tu seguridad médica',
    };

    const badgeLabel = badgeTextMap[data.trafficLight] || 'Resultado de tu filtro';
    const title = titleMap[data.trafficLight] || 'Registro recibido';

    let actionHtml = '';
    if (data.canProceedToWhatsApp && data.whatsappUrl) {
      actionHtml = `
        <div class="result-actions">
          <a href="${escapeHtml(data.whatsappUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-wa btn-lg btn-block">
            Abrir WhatsApp y comenzar mi diagnóstico ahora →
          </a>
          <a href="/app" class="btn btn-outline btn-block">
            Ir a mi perfil web (con mi correo y contraseña)
          </a>
          <small class="hint">
            Ya guardamos tu perfil para el número <strong>+${escapeHtml(data.normalizedPhone)}</strong>.
            Al abrir WhatsApp solo envía el mensaje sugerido y te responderemos en segundos.
          </small>
        </div>
      `;
    } else {
      actionHtml = `
        <div class="result-actions">
          <p>
            <strong>¿Qué hacer ahora?</strong> Comparte con tu médico tratante o especialista que
            deseas ordenar tus hábitos de alimentación e hidratación. Cuando cuentes con su visto
            bueno expreso, podremos acompañarte con calma y sin riesgos.
          </p>
          <a href="/" class="btn btn-ghost btn-block">Volver al inicio</a>
        </div>
      `;
    }

    resultPanel.innerHTML = `
      <div class="traffic-badge traffic-${escapeHtml(data.trafficLight)}">${escapeHtml(badgeLabel)}</div>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(data.message)}</p>
      ${actionHtml}
    `;

    resultPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // Navegación del Wizard de 3 pasos con validación por paso
  const wizardPanes = Array.from(document.querySelectorAll('.wizard-pane'));
  const wizardIndicators = Array.from(document.querySelectorAll('[data-step-indicator]'));
  let currentWizardStep = 1;

  function showWizardStep(step) {
    currentWizardStep = step;
    clearError();
    wizardPanes.forEach((pane) => {
      pane.hidden = Number(pane.getAttribute('data-step')) !== step;
    });
    wizardIndicators.forEach((ind) => {
      const idx = Number(ind.getAttribute('data-step-indicator'));
      ind.classList.toggle('is-active', idx === step);
      ind.classList.toggle('is-done', idx < step);
    });
    form?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function parseHeightToCm(raw) {
    const clean = String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/m(etros?)?/g, '')
      .replace(/cm/g, '')
      .replace(',', '.')
      .trim();
    const num = Number(clean);
    if (!Number.isFinite(num) || num <= 0) return null;
    // Si escribió en metros (ej. 1.6, 1.65, 1.72) -> convertir a cm
    if (num >= 1.0 && num <= 2.4) {
      return Math.round(num * 100);
    }
    // Si escribió en cm por costumbre (ej. 165) -> aceptar también sin fricción
    if (num >= 100 && num <= 240) {
      return Math.round(num);
    }
    return null;
  }

  function collectPrimaryGoals() {
    const checked = Array.from(form.querySelectorAll('input[name="goals"]:checked')).map((el) =>
      el.value.trim()
    );
    const otherGoal = (document.getElementById('otherGoalText')?.value || '').trim();
    if (otherGoal) {
      checked.push(otherGoal);
    }
    return checked.join(' · ').slice(0, 310);
  }

  function validateStep1() {
    const fullName = document.getElementById('fullName').value.trim();
    const phoneNumber = document.getElementById('phoneNumber').value.trim();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const passwordConfirm = document.getElementById('passwordConfirm').value;
    const birthDate = document.getElementById('birthDate').value.trim();
    const sex = document.getElementById('sex').value;
    const country = document.getElementById('country').value;
    const regionPeru = document.getElementById('regionPeru').value;
    const heightCm = parseHeightToCm(document.getElementById('heightMeters')?.value);
    const weightKg = Number(document.getElementById('weightKg').value);
    const primaryGoal = collectPrimaryGoals();

    if (fullName.length < 2) return 'Por favor ingresa tu nombre completo.';
    if (!phoneNumber) return 'Por favor ingresa tu número de WhatsApp.';
    if (!email || !email.includes('@')) return 'Por favor ingresa un correo electrónico válido.';
    if (password.length < 6) return 'La contraseña debe tener al menos 6 caracteres.';
    if (password !== passwordConfirm) return 'Las contraseñas no coinciden. Verifica ambos campos.';
    if (!birthDate) return 'Por favor ingresa tu fecha de nacimiento.';
    if (!sex || !country) return 'Completa tu sexo y país.';
    if (country === 'Perú' && !regionPeru) return 'Selecciona tu región del Perú (Costa, Sierra o Selva).';
    if (!heightCm) return 'Ingresa tu estatura en metros (ej. 1.60 o 1.65).';
    if (!weightKg || weightKg < 25 || weightKg > 280) return 'Ingresa tu peso aproximado en kilos (ej. 78).';
    if (!primaryGoal) return 'Marca al menos un objetivo o escribe el tuyo en "Otro objetivo".';
    return null;
  }

  function validateStep2() {
    const workRoutine = document.getElementById('workRoutine').value;
    const availableCookingTime = document.getElementById('availableCookingTime').value;
    const breakfastHabit = document.getElementById('breakfastHabit').value;
    const cookingMode = document.getElementById('cookingMode').value;
    const dailyWaterIntake = document.getElementById('dailyWaterIntake').value;
    const mealsPerDay = document.getElementById('mealsPerDay').value;
    const firstMealTime = document.getElementById('firstMealTime').value;
    const lastMealTime = document.getElementById('lastMealTime').value;

    if (!workRoutine || !availableCookingTime) {
      return 'Indica tu rutina laboral y cuánto tiempo dispones para cocinar.';
    }
    if (!breakfastHabit || !cookingMode) {
      return 'Indica cómo resuelves normalmente tu desayuno y tu almuerzo.';
    }
    if (!dailyWaterIntake || !mealsPerDay || !firstMealTime || !lastMealTime) {
      return 'Completa cuánta agua tomas, cuántas veces comes y tus horarios aproximados.';
    }
    return null;
  }

  document.addEventListener('click', (event) => {
    const nextBtn = event.target.closest('[data-wizard-next]');
    if (nextBtn) {
      const targetStep = Number(nextBtn.getAttribute('data-wizard-next'));
      if (currentWizardStep === 1) {
        const err = validateStep1();
        if (err) {
          showError(err);
          return;
        }
      } else if (currentWizardStep === 2) {
        const err = validateStep2();
        if (err) {
          showError(err);
          return;
        }
      }
      showWizardStep(targetStep);
      return;
    }

    const prevBtn = event.target.closest('[data-wizard-prev]');
    if (prevBtn) {
      showWizardStep(Number(prevBtn.getAttribute('data-wizard-prev')));
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearError();

    const err1 = validateStep1();
    if (err1) {
      showWizardStep(1);
      showError(err1);
      return;
    }
    const err2 = validateStep2();
    if (err2) {
      showWizardStep(2);
      showError(err2);
      return;
    }

    const fullName = document.getElementById('fullName').value.trim();
    const phoneNumber = document.getElementById('phoneNumber').value.trim();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const birthDate = document.getElementById('birthDate').value.trim();
    const sex = document.getElementById('sex').value;
    const country = document.getElementById('country').value;
    const regionPeru = document.getElementById('regionPeru').value;
    const isPeru = country === 'Perú';
    const heightCm = parseHeightToCm(document.getElementById('heightMeters')?.value);
    const weightKg = Number(document.getElementById('weightKg').value);
    const primaryGoal = collectPrimaryGoals();

    const workRoutine = document.getElementById('workRoutine').value;
    const availableCookingTime = document.getElementById('availableCookingTime').value;
    const breakfastHabit = document.getElementById('breakfastHabit').value;
    const cookingMode = document.getElementById('cookingMode').value;
    const dailyWaterIntake = document.getElementById('dailyWaterIntake').value;
    const mealsPerDay = Number(document.getElementById('mealsPerDay').value);
    const firstMealTime = document.getElementById('firstMealTime').value;
    const lastMealTime = document.getElementById('lastMealTime').value;
    const mealSchedule = `Primera comida: ${firstMealTime} · Última comida: ${lastMealTime}`;
    const preferredCookingFat = document.getElementById('preferredCookingFat').value;
    const baseStaplesStatus = document.getElementById('baseStaplesStatus').value;
    const priorDietExperience = document.getElementById('priorDietExperience').value;

    const otherConditionsText = document.getElementById('otherConditionsText').value.trim();
    const medicationsRaw = document.getElementById('medications').value.trim();
    const acceptedConsent = document.getElementById('acceptedConsent').checked;

    if (!acceptedConsent) {
      showError('Debes confirmar el consentimiento informado de privacidad para continuar.');
      return;
    }

    const conditions = Array.from(
      form.querySelectorAll('input[name="conditions"]:checked')
    ).map((el) => el.value);

    const medications = medicationsRaw
      ? medicationsRaw
          .split(',')
          .map((m) => m.trim())
          .filter(Boolean)
      : [];

    submitBtn.disabled = true;
    submitBtn.textContent = 'Analizando tu ficha y armando tu Día 1…';

    try {
      const response = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          phoneNumber,
          email,
          password,
          birthDate,
          sex,
          country,
          regionPeru: isPeru ? regionPeru : null,
          heightCm,
          weightKg,
          workRoutine,
          availableCookingTime,
          breakfastHabit,
          cookingMode,
          dailyWaterIntake,
          mealsPerDay,
          mealSchedule,
          preferredCookingFat,
          baseStaplesStatus,
          priorDietExperience,
          primaryGoal,
          conditions,
          otherConditionsText: otherConditionsText || null,
          medications,
          acceptedConsent: true,
          ...(inviteToken ? { inviteToken } : {}),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        showError(data.error || 'No pudimos procesar tu registro. Revisa tus datos e intenta nuevamente.');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Evaluar y generar mi Día 1 →';
        return;
      }

      renderResult(data);
    } catch {
      showError('Error de conexión con el servidor. Intenta nuevamente en unos segundos.');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Evaluar y generar mi Día 1 →';
    }
  });
})();
