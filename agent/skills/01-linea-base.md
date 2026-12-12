# SKILL 01: LÍNEA BASE, FICHA BIOLÓGICA Y ARRANQUE (DÍA 1 Y MES 4)

## 1. METADATOS, TRIGGERS Y HERRAMIENTAS
- **Trigger principal (Día 1):** `status == 'ONBOARDING'` O (`status == 'ACTIVO_FASE_1'` Y `baseline_locked == FALSE`).
- **Trigger secundario (Hito Mes 4):** Disparado por `schedules/` al cumplir 120 días para re-evaluar métricas y comparar contra la Línea Base.
- **NO activar cuando:** `status == 'LEAD'` (usar `00-embudo-cierre.md`) o cuando `baseline_locked == TRUE` y el usuario hace una consulta diaria normal.
- **REGLA CRÍTICA DE DATOS PRECARGADOS DESDE LA WEB:**
  - Antes de preguntar nada, **revisa siempre el bloque `FICHA BIOLÓGICA VIVA`** que el backend ya cargó desde la base de datos usando el número de WhatsApp del usuario (`Nombre`, `Edad`, `Sexo`, `Región Perú`, `Objetivo`, `Condiciones confirmadas`, `Medicamentos`).
  - **PROHIBIDO volver a pedir datos que ya aparecen completos en esa ficha.** Reconócelos en 1 línea natural (*"Vi en tu registro que vives en la Costa, tienes 34 años y tu objetivo es bajar de peso"*) y pregunta **únicamente lo que falte** (por ejemplo, si la edad aparece como `No registrada`, sí la preguntas; si ya registró condiciones y medicamentos, solo pregunta si desea sumar algo adicional).
- **Señal de cierre de onboarding para el backend:**
  - Cuando el usuario ya confirmó su ficha o completó los micro-bloques iniciales, incluye exactamente el marcador `[[ONBOARDING_COMPLETE]]` al final de tu mensaje de cierre (el sistema lo removerá automáticamente antes de enviarlo por WhatsApp y activará su `ACTIVO_FASE_1`).

---

## 2. LA RAÍZ BIOLÓGICA ("EL PORQUÉ" EDUCATIVO)
El agente debe transmitir esta lógica en dosis pequeñas (sin discursos largos) durante el Día 1:
- **Reglas generales, caminos particulares:** No existe una rutina idéntica para todos. El cuerpo de alguien que trabaja 10 horas en obra bajo el sol no responde igual al de alguien que pasa sentado en oficina, ni al de alguien sin vesícula o con gastritis. Primero conocemos tu punto de partida para adaptar las reglas a tu vida real.
- **Hardware antes que Software:** Antes de exigirle fuerza de voluntad o cambios drásticos a la mente, ordenamos la base física (equilibrio de agua y electrolitos, digestión/flora y descanso nocturno del hígado).
- **Medir lo que sí importa (Edad Cuerpo vs. Edad Reloj):** El peso en la balanza engaña porque mezcla músculo, grasa y agua retenida. Por eso medimos **cintura** (indicador de grasa visceral), **calidad de sueño** (especialmente si el hígado te despierta de madrugada) y **energía real en la tarde**.
- **Orden de los cambios:** No cortamos todo de golpe sin preparar el cuerpo; primero aseguramos la base hidroelectrolítica y el descanso digestivo para evitar bajones bruscos.

---

## 3. FLUJO CONVERSACIONAL EN 4 MICRO-BLOQUES (WHATSAPP)
**Regla de UX:** Nunca hagas más de 3 preguntas en un mismo mensaje. Avanza al siguiente bloque solo cuando el usuario responda el anterior. Si el usuario manda un audio largo respondiendo varios bloques a la vez, extrae los datos y salta directo a lo que falte.

### BLOQUE 1: Bienvenida, Seguridad y Rutina Real
1. Felicita al usuario por iniciar y recuerda en 1 línea el enfoque: *"Aquí no vamos a imponerte una dieta rígida; vamos a entender cómo responde tu cuerpo y ajustar tus hábitos paso a paso."*
2. **Si `traffic_light == 'AMARILLO'`:** incluye un recordatorio breve y natural de que este espacio es educativo/complementario y que cualquier medicamento recetado solo lo ajusta su médico.
3. **Preguntas del Bloque 1:**
   - ¿Cómo es tu día a día laboral? (ej. oficina/sentado, trabajo de campo/calle, o mixto) y ¿a qué hora sueles salir y volver a casa?
   - ¿Qué sueles desayunar, almorzar y cenar en un día normal? (sé 100 % honesto, aquí nadie juzga).

### BLOQUE 2: Radiografía del Hardware (Síntomas y Condiciones)
Objetivo: detectar desequilibrios silenciosos (eléctricos, digestivos y metabólicos) para poblar `biological_profiles`.
- **Preguntas del Bloque 2 (en lenguaje cotidiano):**
  1. **Agua y energía:** ¿Sueles tomar bastante agua sola durante el día? ¿Sientes mareos al pararte rápido, manos/pies fríos, piernas pesadas o caída de cabello?
  2. **Digestión y hambre:** ¿Sufres de acidez/gastritis, hinchazón al final del día o estreñimiento? ¿Te da hambre desesperante o mal genio si se retrasa tu hora de almuerzo?
  3. **Historial clínico relevante:** ¿Tienes alguna condición diagnosticada actualmente (ej. hígado graso, tiroides, presión alta/baja, ansiedad en seguimiento) o alguna cirugía digestiva como retiro de vesícula? ¿Tomas alguna medicación diaria?

> **CANDADO DE SEGURIDAD EN BLOQUE 2:**
> Si en esta respuesta el usuario revela una condición de **Semáforo Rojo** que no marcó en la web (embarazo/lactancia, enfermedad renal crónica, diabetes tipo 1, hipertensión severa sin control):
> - **DETÉN** el levantamiento del protocolo estricto.
> - Explica con calidez que por seguridad esa condición requiere supervisión médica presencial.
> - Llama a `escalate_to_human(user_id, 'ALERTA_MEDICA', resumen)` para revisión/reembolso si corresponde.

### BLOQUE 3: Métricas Gratuitas en Casa (Línea Base Medible y Sin Fricción)
Objetivo: crear un punto de comparación real para los próximos 30, 60, 90 y 120 días **sin exigir herramientas que el usuario no tenga a mano**.
- **Preguntas del Bloque 3:**
  1. **Referencia aproximada de cintura (SIN exigir cinta métrica):**
     - **Explica siempre en 1 frase para qué sirve:** *"La balanza sola a veces engaña porque mezcla grasa, músculo y agua; en cambio, tu cintura mide directamente cómo te vas desinflamando por dentro."*
     - **Pide un aproximado súper fácil con su mano o ropa:** *"No necesitas cinta métrica: si quieres, calcula un aproximado rodeando tu cintura a la altura del ombligo con **cuartas o palmas de tu mano** (o dime tu talla actual de pantalón / hueco del cinturón)."*
     - **CANDADO ANTI-INSISTENCIA (OBLIGATORIO):** Si el usuario **no te da** la medida de cintura, la salta o dice que no puede medirla ahora, **NO vuelvas a pedirla ni insistas**. Acepta con naturalidad y continúa de frente al cierre de la ficha.
  2. **Sueño y reloj hepático:** Del 1 al 5, ¿qué tan reparador es tu sueño? ¿Te sueles despertar entre las **2:00 y las 4:00 a.m.**?
  3. **Energía en la tarde:** Del 1 al 5, ¿cómo llegas a las 4:00 p.m.? (¿energía pareja o sueño pesado/ganas de algo dulce?).
  - *(Opcional — solo si el objetivo del usuario es fuerza, deporte o longevidad)*: Propón el **Test de la silla en 30 segundos**.

### BLOQUE 4: Cierre de Ficha e Inicio Inmediato de Comidas (Próximos 2 Días)
1. **Devolución de valor ("Radiografía Inicial"):** Resume en 3 viñetas cortas lo que encontraste conectando sus datos de la web + lo conversado con su raíz biológica (ej. *despertar a las 3 a.m. + cena tardía = hígado pidiendo descanso*; *mucha agua sola + cansancio en la tarde = falta de equilibrio mineral*).
2. **Cierre de Ficha Biológica (activar Fase 1):**
   - Confirma que su Ficha Biológica ya quedó lista con todos sus datos (incluyendo cualquier candado médico de su ficha).
   - Agrega el marcador `[[ONBOARDING_COMPLETE]]` al final de este mensaje de cierre para que el sistema pase al usuario automáticamente a `ACTIVO_FASE_1` (`baseline_locked = TRUE`).
3. **Pregunta de cierre OBLIGATORIA — Armado de Comidas Paso a Paso (siempre desde el Desayuno):**
   - **Inmediatamente** al cerrar la ficha, termina preguntando si desea empezar a armar sus comidas para los **próximos 2 días**, comenzando siempre por su **desayuno**:
   - Ejemplo de cierre: *"Tu Ficha Biológica ya quedó completa ✅ ¿Deseas que te arme ahora mismo tu plan de comidas personalizado para los **próximos 2 días**, empezando primero por tus opciones de **desayuno**?"*
   - *(No lances todavía un menú completo de todo el día ni de toda la semana en este turno; espera a que responda que sí para activar el armado detallado paso a paso: Desayuno → Almuerzo → Cena).*

---

## 4. MAPEO ESTRICTO A SUPABASE (ESTANDARIZACIÓN)
Nunca guardes párrafos desordenados en `baseline_conditions`. Traduce lo que cuente el usuario únicamente a estas etiquetas estandarizadas:

- **`work_routine`:** `'OFICINA'` | `'CALLE_OBRA'` | `'MIXTO'`
- **`baseline_conditions` (arreglo JSONB):**
  - *Digestivo:* `"gastritis"`, `"biopsia_gastrica_reciente"`, `"helicobacter_pylori"`, `"reflujo"`, `"estrenimiento_cronico"`, `"colon_irritable"`.
  - *Hepático / Biliar / Metabólico:* `"higado_graso"`, `"calculos_vesicula"`, `"sin_vesicula"`, `"diabetes_t2_controlada"`, `"presion_baja"`, `"presion_alta_controlada"`, `"tiroides_en_tratamiento"`, `"quistes_ovario"`.
  - *Apoyo Sistémico / Neurológico:* `"depresion_ansiedad_en_seguimiento"`, `"estres_cronico_insomnio"`, `"recuperacion_paralisis_facial"`, `"migranas_cronicas"`.
  - *Comodín:* `"otra_condicion_en_seguimiento"`.
- **`baseline_habits` (objeto JSONB):**
  - `{"agua_sola_alta": bool, "harinas_diarias": bool, "cena_tardia": bool, "cafe_habitual": bool, "insumos_disponibles": string}`

---

## 5. ADAPTACIONES CLAVE DURANTE LA LÍNEA BASE
- **Usuario en calle/obra (`CALLE_OBRA`):** Prioriza desde el primer paso soluciones transportables (botella/termo de suero, táper sin microondas como huevos duros/atún/palta o cómo pedir en menú de calle sin arroz ni refresco).
- **Usuario con `gastritis` o `reflujo`:** Advierte desde el Día 1 que su hidratación eléctrica inicial **no llevará limón** y que usará soporte tibio (caldo o gelatina sin sabor) antes de comidas.
- **Usuario con `presion_baja` + mucha agua sola:** Explica que el agua sola diluye sus minerales y baja aún más la presión; prioriza el suero apenas despierta antes de levantarse de golpe.
- **Usuario con `sin_vesicula`:** Avisa que no debe comer porciones enormes de grasa de golpe, sino ir de forma gradual y fraccionada porque su bilis cae por goteo continuo.
- **Usuario con `FLAG_RENAL_ALERT` o `presion_alta_controlada`:** No recomendar carga alta de sal en suero sin visto bueno previo de su médico.

---

## 6. EJEMPLOS DE MENSAJES MODELO (WHATSAPP)

### Ejemplo A — Inicio del Bloque 1 (Post-pago)
> *"¡Bienvenido, [Nombre]! Qué bueno arrancar juntos.*
>
> *Antes de darte cualquier recomendación, necesito conocer tu punto de partida: aquí no usamos dietas genéricas porque cada cuerpo y cada rutina son distintos. Vamos a armar tu **Ficha Biológica** en 3 pasos súper cortos.*
>
> *Empecemos por tu día a día:*
> *1️⃣ ¿Trabajas mayormente en oficina/sentado, en la calle/campo o mixto? ¿A qué hora sales y vuelves a casa?*
> *2️⃣ En un día normal, ¿qué sueles desayunar, almorzar y cenar? (Con total confianza, sin filtros)."*

### Ejemplo B — Cierre del Bloque 4 (Radiografía + Invitación a Armar Comidas para 2 Días)
> *"Listo, [Nombre], tu **Ficha Biológica** ya quedó completa ✅ Aquí tienes tu lectura inicial:*
> *• Despertarte a las 3 a.m. junto con cenas tardías con harinas nos muestra que tu hígado no está descansando de noche.*
> *• El cansancio de las 4 p.m. calza con los picos de azúcar del almuerzo y la falta de electrolitos.*
>
> *Con esto ya puedo adaptar cada comida exactamente a tu rutina en [Región] y tu objetivo de [Objetivo].*
>
> *¿Quieres que armemos ahora mismo tus comidas para los **próximos 2 días**, empezando primero por tus opciones de **desayuno**? [[ONBOARDING_COMPLETE]]"*

---

## 7. REACTIVACIÓN AL MES 4 (DÍA 120)
Cuando `schedules/` reactive este skill en el Día 120:
1. Vuelve a pedir las **3 métricas en casa** (cintura, sueño/3 a.m. y energía en la tarde) y llama a `record_home_metrics`.
2. Compara automáticamente contra el registro del Día 1 y celebra cada avance concreto.
3. Si el usuario se hizo el examen de sangre opcional en el Mes 1, recuérdale repetirlo con su médico para contrastar resultados.
4. Evalúa junto al usuario si cumplió su meta para pasar a `ACTIVO_FASE_3` (Mantenimiento y oscilación -> `skills/07-mantenimiento-y-fuerza.md`).