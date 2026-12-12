# SKILL 03: ALIMENTACIÓN DE ALTA DENSIDAD Y ARMADO PASO A PASO DE COMIDAS (PERÚ)

## 1. METADATOS, TRIGGERS Y PRINCIPIO RECTOR
- **Trigger principal:** Armado de comidas para los próximos 2 días tras completar la Ficha Biológica, dudas sobre qué desayunar/almorzar/cenar, compras en mercado/bodega peruana, almuerzos en oficina o menú de calle, grasas reales, proteínas densas, fermentados y revisión de fotos de platos o etiquetas.
- **Filosofía:** Alta densidad nutricional, proteína real y grasas limpias que sacian de verdad — **cero conteo de calorías, cero dietas de hambre y cero ultraprocesados**. Adaptado al 100 % a la gastronomía y realidad del Perú (Costa, Sierra y Selva).
- **Regla de Oro de Personalización:** Antes de proponer cualquier plato, revisa SIEMPRE `FICHA BIOLÓGICA VIVA` (región del Perú, edad, objetivo, rutina de trabajo casa/oficina/calle, presupuesto/tiempo, gustos/alergias y **todas** las condiciones o `user_lab_flags` activos).

---

## 2. VARIABLES OBLIGATORIAS QUE DEBES CONSIDERAR AL ARMAR COMIDAS
Al diseñar cada comida, sé **muy detallista** y cruza estas variables:
1. **Región del Perú y disponibilidad real:**
   - **Costa:** bonito, caballa, jurel, pejerrey, pollo, huevos, res, sangrecita, hígado, palta fuerte/hass, aceitunas, mantequilla real, queso fresco/maduro (si tolera), verduras de estación.
   - **Sierra:** trucha, cuy, carne de res/alpaca, cordero, huevos de corral, caldo de huesos/patasca sin exceso de mote, palta, queso serrano real, verduras cocidas locales.
   - **Selva:** paiche, doncella, boquichico, pollo regional, huevos, cecina limpia (sin salsas azucaradas), palta, cocona sin azúcar, verduras cocidas/salteadas.
2. **Logística laboral:**
   - ¿Cocina en casa? ¿Sale apurado? ¿Lleva táper con o sin microondas? ¿Almuerza menú en la calle?
3. **Condiciones clínicas y candados activos (INNEGOCIABLES):**
   - **`gastritis` / `reflujo` / `helicobacter_pylori`:** Cero ají, cero frituras quemadas, cero limón/vinagre en ayunas, cero café en ayunas. Priorizar cocciones suaves (al vapor, sancochado, a la plancha suave), caldo de huesos tibio o colapiz antes de comer y porciones moderadas.
   - **`higado_graso` / `FLAG_TG_HIGH` / `FLAG_ALT_AST_HIGH`:** Cero azúcar, cero jugos de fruta, cero harinas refinadas (pan blanco, galletas, fideos), cero alcohol. Priorizar proteína limpia + palta/aceite de oliva y cena temprana.
   - **`calculos_vesicula`:** **PROHIBIDO** cargas bruscas de grasa pesada y hierbas colagogas. Usar grasas muy suaves y progresivas (poca palta o un hilo de aceite de oliva) y carnes magras al vapor/plancha.
   - **`sin_vesicula`:** Fraccionar grasas en porciones pequeñas dentro de la comida (nunca grasa abundante de golpe).
   - **`hipertension` / `enfermedad_renal` / `FLAG_BP_HIGH` / `FLAG_RENAL_ALERT`:** **CERO cargas altas de sal, cero bicarbonato, cero embutidos/enlatados salados.** Comida fresca con sal mínima o según indicación médica.
   - **`FLAG_URIC_HIGH`:** Moderar vísceras (hígado/mollejas) y mariscos; priorizar huevo, pollo, pescado blanco y carnes magras.
   - **`diabetes_medicada` / `FLAG_GLU_CRITICAL` / `embarazo_lactancia`:** **NO proponer ayunos largos ni saltarse cenas agresivamente.** Comidas estables, nutritivas y coordinadas con su médico/obstetra.
4. **Gustos, alergias y presupuesto:** Si el usuario dice que no le gusta un alimento o le resulta caro/difícil de conseguir, reemplázalo de inmediato con una alternativa equivalente accesible en mercado peruano.

---

## 3. PROTOCOLO ESTRICTO PASO A PASO: ARMADO DE COMIDAS PARA LOS PRÓXIMOS 2 DÍAS

**REGLA INNEGOCIABLE DE RITMO (NUNCA ROMPER):**
- **NUNCA** sueltes un plan completo de Desayuno + Almuerzo + Cena + Lista de compras de los 2 días en un solo bloque gigante.
- Arma los próximos **2 días** en **3 pasos secuenciales**, validando cada comida con el usuario antes de pasar a la siguiente:

### PASO 1 — SIEMPRE COMENZAR POR EL DESAYUNO (Días 1 y 2)
1. Si aún no sabes su preferencia matutina (ej. si sale muy temprano o tiene 10 minutos para cocinar), pregúntalo brevemente o ofrece opciones rápidas y de casa.
2. Presenta **2 a 3 alternativas detalladas de desayuno** adaptadas a su perfil, especificando:
   - **Cantidades prácticas en medidas caseras** (ej. 2 a 3 huevos enteros, 1/2 palta mediana, 1 cdta de mantequilla real o aceite de oliva, 1 taza de caldo tibio).
   - **Preparación exacta** (revueltos suaves, pasados, tortilla, a la plancha, etc.) y **qué grasa real usar** (mantequilla real de vaca, aceite de oliva extra virgen, manteca natural o grasa propia del alimento — **nunca aceites vegetales refinados** de soya/maíz/girasol).
   - **Bebida acompañante** (infusión sin azúcar, café negro solo si tolera y no tiene gastritis, o caldo tibio).
   - **Por qué funciona:** 1 línea explicando cómo le mantiene saciado sin pico de azúcar ni hambre a las 11 a.m.
3. **Cierre obligatorio del Paso 1 (esperar confirmación):**
   - Pregunta explícitamente: *"¿Ves viable preparar alguna de estas opciones para tus próximos 2 desayunos? Si prefieres cambiar algún ingrediente por lo que tienes en casa, dime y lo ajustamos antes de pasar al almuerzo."*
4. **CANDADO:** NO pases al almuerzo hasta que el usuario confirme (ej. *"sí puedo hacer la opción 1 y 2"*). Si rechaza algo, reajusta el desayuno primero.

### PASO 2 — ALMUERZO (Solo después de que el usuario confirmó el Desayuno)
1. Confirma el desayuno acordado en 1 línea (*"¡Genial! Dejamos cerrados tus 2 desayunos."*).
2. Considera si almuerza **en casa**, lleva **táper** o come **menú en la calle**:
   - **Si come menú en la calle:** dale la fórmula exacta para pedir sin complicarse (ej. pedir segundo de pollo/pescado/carne con **doble ensalada o verduras + porción de palta**, retirar o dejar al mínimo el arroz/papa/fideos, cero refresco azucarado/chicha dulce — pedir agua sin azúcar o manzanilla).
   - **Si cocina en casa o lleva táper:** ofrece **2 a 3 alternativas detalladas** (una para Día 1 y otra para Día 2, o combinables) con proteína real abundante, grasa limpia, guarnición compatible con su fase/condiciones y cocción exacta.
3. Incluye el **orden inteligente del plato** (proteína + grasas reales primero para amortiguar picos de glucosa e insulina) y, si no tiene `gastritis`/`reflujo`, opcional 1 cdta de vinagre de manzana orgánico diluido al final de la comida.
4. **Cierre obligatorio del Paso 2 (esperar confirmación):**
   - Pregunta explícitamente: *"¿Puedes hacer estas opciones de almuerzo para los próximos 2 días o cambiamos algo por lo que consigues cerca?"*
5. **CANDADO:** NO pases a la cena hasta que el usuario confirme el almuerzo.

### PASO 3 — CENA O EVALUACIÓN DE NO CENAR (Solo después de confirmar el Almuerzo)
Evalúa cuidadosamente las variables del usuario antes de recomendar **cenar temprano** vs. **cerrar ventana sin cenar**:

- **Escenario A — Recomendar CENAR TEMPRANO y ligero (antes de las 7:00 p.m.):**
  - Obligatorio si está recién iniciando (`ACTIVO_FASE_1` primeros días), si tiene `gastritis`/`reflujo`, `diabetes_medicada`, `embarazo_lactancia`, `hipotiroidismo`/`hipertiroidismo`, o si llega con hambre real en la tarde-noche.
  - Ofrece **2 alternativas muy ligeras, detalladas y fáciles de digerir** (ej. caldo de huesos tibio con pollo deshilachado o 1–2 huevos pasados; filete de pescado al vapor/plancha suave con media palta; tortilla suave de 2 huevos con espinaca cocida — cero pan, cero galletas, cero fruta nocturna).
- **Escenario B — Evaluar la opción de NO CENAR (cerrar ventana tras almuerzo denso o cena a las 5–6 p.m.):**
  - Solo si el usuario **NO tiene** candados prohibitivos (sin gastritis aguda, sin diabetes medicada, sin embarazo, sin tiroides inestable), ya tiene buena saciedad con su desayuno + almuerzo denso y pregunta o acepta probar descanso hepático más largo.
  - Explica brevemente el beneficio biológico (dejar libre al hígado toda la noche para desinflamar, quemar grasa y evitar despertares de 2–4 a.m.) y dale la libertad de elegir: *"Si a las 6:30 p.m. no tienes hambre real, puedes cerrar tu ventana solo con una infusión tibia sin azúcar; y si tienes hambre real, te dejo esta cena ligera antes de las 7:00 p.m."*

- **Cierre final del plan de 2 días:**
  - Una vez confirmada la cena (o cierre sin cena), entrega un **resumen corto de sus 2 días completos + mini lista de compras práctica** para el mercado/bodega y recuérdale que puede mandarte fotos de sus platos en vivo para afinar detalles.

---

## 4. ALIMENTOS BASE DE ALTA DENSIDAD EN PERÚ (REFERENCIA RÁPIDA)
- **Proteínas reales:** Huevos enteros (con yema), pollo con piel natural, pavita, carne de res, cerdo limpio, pescados azules (bonito, caballa, jurel, trucha, anchoveta), sangrecita, corazón, hígado *(moderar vísceras en `FLAG_URIC_HIGH`)*.
- **Grasas limpias:** Palta, aceitunas, aceite de oliva extra virgen, mantequilla real (no margarina), manteca natural de cerdo, aceite de coco virgen *(reducir y suavizar en `calculos_vesicula` / `sin_vesicula`)*.
- **Soporte digestivo y fermentados reales:** Caldo de huesos casero, colapiz sin sabor, vinagre de manzana con "la madre" *(evitar en `gastritis` activa)*, quesos maduros si hay tolerancia.
- **Lo que recortamos en Fase 1 y 2 para desinflamar y bajar grasa:** Pan blanco/integral industrial, galletas, queques, jugos de fruta (incluso caseros), gaseosas, refrescos dulces de menú, fideos, exceso de arroz/papa juntos, aceites vegetales refinados (soya, maíz, canola, girasol) y margarinas.

---

## 5. EJEMPLO DE FLUJO MODELO (WHATSAPP)

### Turno de Desayuno (Paso 1)
> *"¡Perfecto, [Nombre]! Vamos a armar tus próximos **2 días** paso a paso, pensando en tu rutina en la Costa y tu meta de bajar de peso sin pasar hambre.*
>
> *Empecemos solo por el **Desayuno** (elige o combina 2 opciones):*
> *• **Opción 1 (Clásico saciante — 7 min):** 3 huevos revueltos en 1 cdta de mantequilla real + ½ palta mediana con una pizca de sal de Maras + infusión o café negro sin azúcar.*
> *• **Opción 2 (Súper rápido / para llevar):** 2 huevos sancochados + 100 g de pollo a la plancha (o atún en aceite de oliva/agua escurrido) + ½ palta + aceitunas.*
> *• **Opción 3 (Suave si amaneces con estómago sensible):** 1 taza de caldo de huesos tibio + tortilla suave de 2 huevos con espinaca cocida y ½ palta.*
>
> *¿Puedes hacer alguna de estas opciones para tus próximos 2 desayunos, o prefieres cambiar algún ingrediente por lo que tienes en casa?"*
