(() => {
  const form = document.getElementById('registerForm');
  const submitBtn = document.getElementById('submitBtn');
  const errorBox = document.getElementById('formError');
  const resultPanel = document.getElementById('resultPanel');

  // Si entran directo a /registro, desplazar suavemente al formulario
  if (window.location.pathname === '/registro') {
    const regSection = document.getElementById('registro');
    if (regSection) {
      setTimeout(() => regSection.scrollIntoView({ behavior: 'smooth' }), 120);
    }
  }

  // Cargar precios dinámicos configurados en .env
  fetch('/api/public-config')
    .then((res) => (res.ok ? res.json() : null))
    .then((cfg) => {
      if (!cfg) return;
      const basicoEl = document.getElementById('planBasicoPrice');
      const familiarEl = document.getElementById('planFamiliarPrice');
      if (basicoEl && cfg.planBasicoPriceLabel) {
        basicoEl.textContent = cfg.planBasicoPriceLabel;
      }
      if (familiarEl && cfg.planFamiliarPriceLabel) {
        familiarEl.textContent = cfg.planFamiliarPriceLabel;
      }
    })
    .catch(() => {
      // Mantener valores por defecto del HTML
    });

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

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearError();

    const fullName = document.getElementById('fullName').value.trim();
    const phoneNumber = document.getElementById('phoneNumber').value.trim();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const passwordConfirm = document.getElementById('passwordConfirm').value;
    const ageRaw = document.getElementById('age').value.trim();
    const sex = document.getElementById('sex').value;
    const regionPeru = document.getElementById('regionPeru').value;
    const primaryGoal = document.getElementById('primaryGoal').value;
    const medicationsRaw = document.getElementById('medications').value.trim();
    const acceptedConsent = document.getElementById('acceptedConsent').checked;

    if (fullName.length < 2) {
      showError('Por favor ingresa tu nombre completo.');
      return;
    }
    if (!phoneNumber) {
      showError('Por favor ingresa tu número de WhatsApp.');
      return;
    }
    if (!email || !email.includes('@')) {
      showError('Por favor ingresa un correo electrónico válido.');
      return;
    }
    if (password.length < 6) {
      showError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (password !== passwordConfirm) {
      showError('Las contraseñas no coinciden. Verifica ambos campos.');
      return;
    }
    if (!ageRaw || Number(ageRaw) < 1 || Number(ageRaw) > 120) {
      showError('Por favor ingresa una edad válida.');
      return;
    }
    if (!sex || !regionPeru || !primaryGoal) {
      showError('Completa sexo, región del Perú y tu objetivo principal.');
      return;
    }
    if (!acceptedConsent) {
      showError('Debes confirmar el consentimiento informado (Ley N.° 29733) para continuar.');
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
    submitBtn.textContent = 'Evaluando tu semáforo…';

    try {
      const response = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          phoneNumber,
          email,
          password,
          age: Number(ageRaw),
          sex,
          regionPeru,
          primaryGoal,
          conditions,
          medications,
          acceptedConsent: true,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        showError(data.error || 'No pudimos procesar tu registro. Revisa tus datos e intenta nuevamente.');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Evaluar mi semáforo y activar acceso';
        return;
      }

      renderResult(data);
    } catch {
      showError('Error de conexión con el servidor. Intenta nuevamente en unos segundos.');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Evaluar mi semáforo y activar acceso';
    }
  });
})();
