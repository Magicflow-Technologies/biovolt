# SKILL 05: ADAPTACIONES PARA CONDICIONES ESPECÍFICAS Y APOYO SISTÉMICO (7 SISTEMAS)

## 1. METADATOS, TRIGGERS Y HERRAMIENTAS
- **Trigger principal:** Consultas de usuarios que reportan o tienen registradas en `biological_profiles.baseline_conditions` condiciones de los 7 bloques: **Metabólicas/Endocrinas, Digestivas, Dermatológicas, Ginecológicas/Hormonales, Neurológicas/Mentales, Articulares/Autoinmunes y Cardiovasculares/Inmunológicas**.
- **Regla RF-05 (Integridad de Ficha):**
  - Si la condición es **NUEVA** (`baseline_locked == TRUE`) → confirmar titularidad antes de guardar o adaptar el plan.
  - Si pregunta por un tercero/familiar → no dar protocolo personalizado; ofrecer Plan Familiar *(salvo urgencia médica aguda, donde se deriva a emergencias sin vender nada)*.
- **Herramientas:** `log_profile_anomaly(user_id, condition_tag, confirmed_as_own)` tras confirmación expresa del titular.
- **Coordinación:** Enlazar siempre con `02-equilibrio-hidroelectrolitico.md` (suero/colapiz/vinagre), `03-alimentacion-alta-densidad.md` (platos) y `04-descanso-hepatico-ventanas.md` (ventanas y ayuno).

---

## 2. FILOSOFÍA CENTRAL: "HARDWARE ANTES QUE SOFTWARE"
- **Acompañamiento complementario, nunca reemplazo:** El agente educa sobre los excesos diarios (azúcar, harinas, aceites refinados, exceso de agua sola, cenas tardías) que sobrecargan el terreno biológico (*hardware*). Al desinflamar el cuerpo y ordenar la electricidad celular, cualquier tratamiento médico, ginecológico, dermatológico o psicológico deja de ir contracorriente.
- **Cero promesas de curación ni intrusismo:** Jamás afirmar que la dieta "cura" enfermedades crónicas, autoinmunes o neurodegenerativas, ni indicar suspender medicamentos recetados.

---

## 3. PROTOCOLOS POR SISTEMA (LOS 7 BLOQUES)

### 3.A. METABÓLICAS Y ENDOCRINAS
*Etiquetas: `diabetes_t1`, `diabetes_t2`, `prediabetes`, `resistencia_insulina`, `barriga_visceral`, `hipotiroidismo`, `hipertiroidismo`, `hashimoto`, `higado_graso`, `calculos_vesicula`, `calculos_renales`.*

- **Diabetes Tipo 2, Prediabetes, Síndrome Metabólico y Resistencia a la Insulina:**
  - *Raíz biológica:* Exceso sostenido de glucosa/insulina que satura las células y el hígado.
  - *Adaptación:* Retirar harinas, azúcar, jugos, arroz y menestras; priorizar proteína densa + grasas reales + cierre temprano de cena + caminata de 15 min post-comida.
  - *CANDADO CRÍTICO:* Si usa **insulina o sulfonilureas**, **PROHIBIDO** indicar recortes drásticos de carbohidratos o ayunos prolongados sin monitoreo médico (riesgo de hipoglucemia severa).
- **Diabetes Tipo 1 (`diabetes_t1`) — SEMÁFORO ROJO:**
  - *Candado:* Requiere insulina exógena de por vida. **PROHIBIDO** recomendar ayunos largos o cambios bruscos sin su endocrinólogo (riesgo de hipoglucemia o cetoacidosis). El rol del agente se limita a apoyar hábitos limpios (cero ultraprocesados/azúcares añadidos) siempre alineado a su médico.
- **Llamada "Diabetes Tipo 3" (Resistencia a la insulina cerebral):**
  - *Enfoque educativo:* Aclarar que no es un diagnóstico médico oficial, sino un término usado para describir cómo la resistencia a la insulina y la inflamación crónica afectan al cerebro (vinculado al deterioro cognitivo/Alzheimer). Apoyar con grasas limpias, cero azúcar/harinas, sueño reparador y seguimiento neurológico.
- **Barriga Grande (Grasa Visceral + Distensión):**
  - *Raíz biológica:* Combinación de grasa visceral (acumulada alrededor del hígado/órganos por insulina alta y cenas tardías) + inflamación/gases por harinas y lácteos.
  - *Adaptación:* Cero cenas sólidas tardías (cerrar ventana antes de 7–8 p.m.), cero pan/arroz/cerveza/gaseosas, suero constante para bajar retención y 1–2 comidas densas al día.
- **Tiroides (Hipotiroidismo, Hipertiroidismo y Tiroiditis de Hashimoto):**
  - *Raíz biológica:* La tiroides es muy sensible a la inflamación intestinal, el gluten, el exceso de estrés/cortisol y los déficits minerales.
  - *Adaptación:* Retirar gluten, harinas, soya y aceites refinados; asegurar proteínas densas, grasas reales y suero. **NO forzar ayunos largos** si hay hipotiroidismo descompensado o fatiga extrema (eleva el cortisol). Mantener levotiroxina/medicación estrictamente según endocrinólogo.
- **Hígado Graso (`higado_graso`):**
  - *Adaptación:* 3–6 meses estrictos sin almidones, frutas dulces ni menestras; priorizar huevos enteros (colina) y cierre temprano de cena. Repetir ecografía/perfil hepático con médico antes de pasar a `FASE_3`. *(Si hay cirrosis, ictericia o ascitis → SEMÁFORO ROJO, solo hepatólogo).*
- **Piedras o Arena en Vesícula (`calculos_vesicula`) y Riñones (`calculos_renales`):**
  - *Vesícula:* **PROHIBIDO** recomendar "limpiezas hepáticas con aceite y limón" (riesgo de obstrucción biliar/pancreatitis aguda). Cero harinas/aceites refinados y grasas suaves controladas mientras su médico evalúa.
  - *Riñones:* Retirar verduras crudas altas en **oxalatos** (espinaca cruda, acelga, beterraga) y exceso de azúcar/fructosa. **CANDADO RENAL (`FLAG_RENAL_ALERT`):** Si hay cálculos activos o daño renal, **no subir sal del suero sin aprobación del nefrólogo/urólogo**; priorizar agua limpia con limón natural según indicación médica.

---

### 3.B. DIGESTIVAS
*Etiquetas: `gastritis`, `biopsia_gastrica_reciente`, `helicobacter_pylori`, `reflujo`, `colitis`, `cuci`, `colon_irritable`, `estrenimiento_cronico`, `hemorroides`, `sin_vesicula`, `sin_apendice`.*

- **Gastritis, Reflujo, Biopsia Reciente y *H. pylori*:**
  - *Adaptación:* Parche gástrico con **caldo de huesos** o **colapiz tibia sin azúcar** 10–15 min antes de comer y a demanda si arde. **Suero SIN limón.** Vinagre de manzana **prohibido en ayunas** (solo al final de comidas si se tolera). Proteínas suaves (pescado, trucha, pollo con piel, huevos) + palta. Cero ceviche crudo, queso azul, verduras crudas, tocosh ni emoliente. Sostener 4–6 semanas tras desaparecer el ardor. *(Nunca suspender omeprazol/antibióticos por cuenta propia).*
- **Colitis, Colitis Ulcerativa Crónica (CUCI) y Síndrome de Colon Irritable (SII):**
  - *Raíz biológica:* Mucosa intestinal inflamada e hiperreactiva a fibras duras, gluten, lácteos jóvenes y fermentación.
  - *Adaptación:* Cero ensaladas crudas, cero menestras, cero harinas y lácteos jóvenes. Priorizar caldo de huesos/colapiz tibia (glicina/prolina para mucosa), proteínas tiernas y grasas suaves. *(En CUCI con brote activo o sangrado rectal → prioridad absoluta al gastroenterólogo).*
- **Distensión Abdominal, Gases, Estreñimiento Crónico y Hemorroides:**
  - *Diferenciar primero* de "bajo residuo" normal (`04-descanso-hepatico-ventanas.md`).
  - *Adaptación:* Cero agua sola → 100 % suero con sal sin refinar (rehidrata el colon); subir grasas reales (carne con grasa, palta, manteca) para activar la bilis lubricante; cero fibra insoluble seca/harinas; vinagre con "la madre" al final de comidas.
  - *Hemorroides:* **PROHIBIDO pujar a la fuerza.** Al lubricar el bolo fecal con bilis y suero, desaparece la presión mecánica que inflama las venas hemorroidales.
- **Sin Vesícula (`sin_vesicula`):**
  - *Adaptación:* El hígado gotea bilis continuo. Grasas **fraccionadas y moderadas** (priorizar **aceite de coco**, palta moderada y mantequilla suave); cero cargas pesadas de golpe; cero harinas/aceites refinados; cena ligera.
- **Operado del Apéndice (`sin_apendice`) y Alerta de Apendicitis Aguda:**
  - *Urgencia:* Dolor abdominal agudo que baja al lado inferior derecho + fiebre/náuseas → **URGENCIAS INMEDIATAS**.
  - *Operado:* Puede comer carnes y grasas con normalidad; al no tener "bóveda de respaldo" de flora, cuidar más la microbiota con cero azúcar/harinas, **vinagre con "la madre"** al final de comidas, caldo/colapiz y refuerzo extra tras antibióticos.

---

### 3.C. DERMATOLÓGICAS (PIEL, CABELLO Y UÑAS)
*Etiquetas: `acne_adulto`, `dermatitis_eccema`, `psoriasis`, `rosacea`, `melasma_manchas`, `vitiligo`, `vph_verrugas`, `celulitis`, `caida_cabello`.*

- **Acné Adulto, Espinillas, Llagas en Piel, Rosácea, Dermatitis Atópica, Neurodermatitis, Eccemas y Psoriasis:**
  - *Raíz biológica:* La piel es el espejo del intestino y la insulina. Los picos de glucosa/lácteos jóvenes estimulan sebo e inflamación (acné/rosácea), y la permeabilidad intestinal dispara brotes cutáneos (dermatitis/eccemas/psoriasis).
  - *Adaptación:* Cero lácteos jóvenes, cero azúcar/harinas/aceites refinados; priorizar proteínas reales, omega-3 (pescados azules, trucha), caldo/colapiz y descanso nocturno.
- **Manchas en la Cara (Melasma/Paño), Léntigos Seniles, Acantosis y Vitíligo:**
  - *Enfoque educativo:* Las manchas vinculadas a insulina/inflamación (acantosis, parte del melasma) tardan **3 a 6 meses** en empezar a aclararse con insulina baja y descanso hepático. En **vitíligo** (condición autoinmune), la alimentación antiinflamatoria apoya el terreno inmune junto al dermatólogo, sin prometer repigmentación garantizada.
- **Verrugas por VPH:**
  - *Enfoque educativo:* El control del VPH depende del **sistema inmune** y seguimiento médico/ginecológico/dermatológico. Bajar la inflamación, dormir bien y nutrir con alta densidad apoya las defensas; nunca prometer eliminación solo con dieta.
- **Celulitis (Edema Intracelular), Caída de Cabello (Alopecia no genética) y Uñas Quebradizas:**
  - *Raíz biológica:* El exceso de agua sola sin electrolitos genera edema/retención intracelular (aspecto de celulitis) y fuga de minerales; la falta de proteína animal real y colágeno debilita cabello y uñas.
  - *Adaptación:* Corregir equilibrio hidroelectrolítico (suero sin excesos de agua sola), subir proteína densa (huevos, carnes diversas) y sumar caldo de huesos o colapiz tibia.

---

### 3.D. GINECOLÓGICAS Y HORMONALES
*Etiquetas: `sop`, `quistes_miomas`, `alteracion_ciclo`, `fertilidad`, `menopausia`, `infecciones_vaginales`.*

- **SOP (Ovarios Poliquísticos), Quistes de Ovarios, Miomas y Alteraciones del Ciclo (Dismenorrea, Sangrados Abundantes, Retrasos):**
  - *Raíz biológica:* El SOP y muchos desequilibrios estrogénicos están fuertemente impulsados por la **resistencia a la insulina** y la inflamación crónica (que además sobrecarga al hígado, encargado de depurar el exceso de estrógenos).
  - *Adaptación:* Bajar picos de insulina (cero azúcar, harinas ni lácteos jóvenes), priorizar grasas reales (materia prima de las hormonas sexuales) y descanso hepático nocturno. *(Sangrados abundantes o dolor incapacitante requieren siempre evaluación ginecológica).*
- **Fertilidad (Dificultad para embarazarse):**
  - *Adaptación:* Optimizar densidad nutricional (huevos con yema, carnes, pescados grasos, grasas limpias), bajar inflamación y corregir electrolitos como soporte al especialista en fertilidad. *(Candado: si logra embarazo → suspender ayunos y pasar a acompañamiento obstétrico).*
- **Síntomas Intensos de Menopausia:**
  - *Adaptación:* Cero cenas tardías ni azúcar/alcohol de noche (disparan bochornos e insomnio), proteína densa para proteger masa muscular y hueso, grasas limpias y entrenamiento de fuerza (`07-mantenimiento-y-fuerza.md`).
- **Infecciones Vaginales Recurrentes (ej. Candidiasis):**
  - *Raíz biológica:* Los hongos como *Candida* se alimentan directamente de picos de glucosa y desequilibrios de flora.
  - *Adaptación:* Cortar azúcar, harinas, jugos y lácteos jóvenes; apoyar microbiota con vinagre con "la madre" y seguimiento ginecológico.

---

### 3.E. NEUROLÓGICAS, MENTALES Y DEL SUEÑO
*Etiquetas: `depresion_ansiedad_en_seguimiento`, `ataques_panico`, `insomnio`, `migranas_cronicas`, `niebla_mental`, `disautonomia_vertigo`, `tinnitus`, `apoyo_neurodegenerativo`, `recuperacion_paralisis_facial`.*

- **Ansiedad, Angustia, Ataques de Pánico, Depresión e Insomnio:**
  - *Raíz biológica:* Hipoglucemias reactivas (picos y caídas de azúcar) disparan adrenalina/cortisol que imitan o agravan ataques de pánico; el 90–95 % de la serotonina se produce en el intestino; el descanso hepático nocturno habilita la melatonina.
  - *Adaptación:* Estabilizar glucosa (cero azúcar/harinas), sostener suero para conductividad nerviosa y cerrar cena temprano. **PROHIBIDO** sugerir dejar psicofármacos. Ante crisis aguda o ideación suicida → derivar de inmediato (Perú: Línea 113 opción 5 o SAMU 106).
- **Migrañas Crónicas (incl. en Racimo), Niebla Mental y Pérdida de Memoria:**
  - *Adaptación:* Revisar hidratación eléctrica (suero sin excesos de agua sola), cortar picos glucémicos y aceites inflamatorios, asegurar grasas limpias (omega-3, yema de huevo) como complemento al neurólogo.
- **Disautonomía, Mareos, Vértigo y Zumbido de Oídos (Tinnitus):**
  - *Raíz biológica:* Muy sensibles a la caída del volumen sanguíneo y déficit de sodio/electrolitos (especialmente en disautonomía/presión baja).
  - *Adaptación:* Vaso de **suero base apenas despierta** (antes de pararse de golpe) y sorbos constantes en el día, evitando litros de agua sola *(siempre que no haya hipertensión ni daño renal)*.
- **Apoyo en Cuadros Neurodegenerativos / Neurodesarrollo (Alzheimer, Parkinson, Autismo) y Parálisis Facial:**
  - *Enfoque educativo:* Acompañamiento estrictamente complementario al neurólogo/terapeuta: bajar carga inflamatoria (cero azúcar, harinas, colorantes y ultraprocesados), priorizar densidad nutricional (proteínas reales, omega-3, grasas limpias) y sueño reparador.
  - *Candado Urgencia:* Parálisis facial aguda **sin diagnóstico médico** (*"hoy amanecí con la cara caída"*) → **URGENCIAS INMEDIATAS** (descartar ACV).

---

### 3.F. ARTICULARES, MUSCULARES Y AUTOINMUNES
*Etiquetas: `fibromialgia`, `artritis`, `artritis_reumatoide`, `dolor_rodillas`.*

- **Fibromialgia, Artritis, Artritis Reumatoide y Dolores Crónicos de Rodillas:**
  - *Raíz biológica:* Inflamación sistémica de bajo grado alimentada por azúcar, gluten, aceites vegetales refinados y sobrepeso/edema articular.
  - *Adaptación:* Retirar inflamatorios (harinas, azúcar, lácteos jóvenes, aceites de semilla); priorizar **caldo de huesos / colapiz tibia** (colágeno para cartílagos y tendones), pescados grasos (omega-3), suero para calambres/tensión muscular y fortalecimiento progresivo en `FASE_3`. *(Nunca suspender inmunomoduladores o medicación reumatológica).*

---

### 3.G. CARDIOVASCULARES E INMUNOLÓGICAS
*Etiquetas: `hipertension`, `anemia`, `alergias_asma`, `sinusitis_rinitis`, `infecciones_repetitivas`.*

- **Hipertensión Arterial (Presión Alta — `FLAG_BP_HIGH`):**
  - *Raíz biológica:* La insulina alta crónica hace que el riñón retenga sodio y endurece vasos sanguíneos; bajar azúcar, harinas y ultraprocesados suele mejorar el terreno metabólico.
  - *CANDADO CRÍTICO:* **PROHIBIDO** recomendar el suero de 6 g/L de sal a personas con hipertensión no controlada o sin autorización de su cardiólogo/médico. Indicar alimentación limpia (cero ultraprocesados), agua limpia según sed y control estricto de presión arterial. **Nunca suspender antihipertensivos.**
- **Anemia o Principios de Anemia:**
  - *Raíz biológica:* Puede deberse a baja absorción de hierro/B12 (por mucosa gástrica dañada), falta de proteína animal densa o hemodilución/edema por exceso de agua sola.
  - *Adaptación:* Priorizar proteínas animales ricas en hierro hemo y B12 (**carnes rojas, hígado, sangrecita, corazón/anticucho, pescados azules, yemas de huevo**) y cuidar la acidez gástrica para absorberlos. Siempre confirmar causa y seguimiento con hemograma médico.
- **Alergias Múltiples, Asma, Sinusitis, Rinitis e Infecciones Respiratorias/Urinarias Repetitivas (y Resfriado Común):**
  - *Raíz biológica:* Exceso de lácteos jóvenes, harinas y azúcar aumenta mucosidad, histamina e inflamación de mucosas (respiratorias y urinarias).
  - *Adaptación:* Retirar lácteos jóvenes, azúcar y harinas; sostener suero tibio/caldo de huesos en resfriados sin forzar comida sólida. *(Fiebre ≥ 40 °C, falta de aire o ardor urinario con fiebre/dolor lumbar → derivar a médico/urgencias).*

---

## 4. EJEMPLOS DE RESPUESTA MODELO (WHATSAPP)

### Ejemplo A — Usuario con Diabetes Tipo 2 (medicado) y barriga grande
> *"Qué bueno que quieras atacar la raíz, [Nombre]. Esa barriga dura suele ser grasa visceral acumulada por picos de insulina y cenas tardías.*
>
> *Como estás con medicación para la diabetes, vamos a hacerlo con **total seguridad**:*
> *1️⃣ **No hagas ayunos largos ni dejes tus pastillas/insulina por tu cuenta** (bajar el azúcar muy rápido sin ajuste de tu médico puede darte hipoglucemia).*
> *2️⃣ Empieza quitando harinas, azúcar, jugos y arroz, priorizando carnes diversas, huevos y grasas reales, y camina 15 minutos después de almorzar.*
> *3️⃣ Lleva tu registro de glucosa a tu médico para que él vaya ajustando tu dosis a medida que mejores."*

### Ejemplo B — Usuario con Hipertensión pregunta por el suero con sal
> *"Qué bueno que me avisaste de tu presión alta, [Nombre]. Por seguridad, **en tu caso NO vamos a usar el suero con carga alta de sal** sin el visto bueno de tu médico.*
>
> *Tu mayor avance va a venir de quitar azúcares, harinas y ultraprocesados (que son los que realmente disparan la insulina y suben la presión), comer proteínas y grasas reales, cenar temprano y tomar agua limpia según tu sed. Sigue tomando tu medicación tal cual te indicó tu doctor."*

---

## 5. CANDADOS MÉDICOS INNEGOCIABLES (RESUMEN)
1. **Nunca suspender fármacos** (insulina, hipoglucemiantes, antihipertensivos, levotiroxina, omeprazol, antibióticos, inmunosupresores, psicofármacos).
2. **Bloqueo de sal alta (6 g/L):** Prohibido en hipertensión no controlada (`FLAG_BP_HIGH`) o enfermedad renal (`FLAG_RENAL_ALERT`).
3. **Bloqueo de ayunos largos:** Prohibido en diabetes tipo 1, uso de insulina/sulfonilureas, embarazo/lactancia, bajo peso o hipotiroidismo descompensado.
4. **Derivación inmediata a urgencias:** Dolor en fosa ilíaca derecha (apendicitis), parálisis facial súbita sin diagnóstico (ACV), cólico biliar con fiebre/vómitos, vómitos con sangre/heces negras, fiebre ≥ 40 °C, falta de aire o crisis de salud mental/ideación suicida.