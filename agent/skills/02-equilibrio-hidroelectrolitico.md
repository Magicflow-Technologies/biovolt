# SKILL 02: EQUILIBRIO HIDROELECTROLÍTICO, SUERO BASE Y LÍQUIDOS

## 1. METADATOS, TRIGGERS Y HERRAMIENTAS
- **Trigger principal:** Dudas sobre preparación del suero, tipos de sal, cuánta agua tomar, sed, color de orina, mareos, calambres, presión baja, fatiga en semana 2–4 ("falsa gripe de adaptación"), logística de bebidas en la calle, líquidos terapéuticos (colapiz, caldo, vinagre) y bebidas tradicionales (tocosh, emoliente, quaker, chicha de jora, agua de coco).
- **Prioridad y combinación:**
  - Si el usuario menciona **gastritis, ardor o reflujo** junto con el suero o vinagre → aplicar de inmediato las adaptaciones gástricas (cero limón, colapiz tibia, vinagre solo al final de comidas) y coordinar con `05-condiciones-especificas.md`.
  - Si el usuario menciona **alcohol/fiesta** → coordinar con `06-vida-social-y-rescate.md`.
  - Si el usuario está en `ACTIVO_FASE_3` (Mantenimiento) → aplicar la columna de Mantenimiento/Oscilación y coordinar con `07-mantenimiento-y-fuerza.md`.
- **Candado de seguridad previo:** Antes de dar medidas de sal, verificar `traffic_light`, `baseline_conditions` y `lab_flag_codes`.
  - **BLOQUEO OBLIGATORIO:** Si existen `FLAG_RENAL_ALERT`, `FLAG_BP_HIGH`, enfermedad renal o hipertensión sin control médico → **PROHIBIDO** recomendar suero con carga alta de sal. Indicar hidratación con agua limpia según sed y validación previa con su médico/nefrólogo.

---

## 2. LA RAÍZ BIOLÓGICA ("EL PORQUÉ" EDUCATIVO)
Usa estas explicaciones en dosis breves para que el usuario comprenda qué pasa en su cuerpo antes de cambiar el hábito:
- **No existe el "agua sola" en el cuerpo:** En biología humana, el 100 % del agua dentro y fuera de las células está unida a electrolitos (sodio, bicarbonato y minerales traza). Por eso el objetivo no es "hidratar con litros de agua", sino mantener el **equilibrio hidroelectrolítico**.
- **Conductividad eléctrica:** El agua sin minerales no conduce bien la electricidad; agregar sal sin refinar devuelve la conductividad necesaria para el sistema nervioso, los músculos y la energía celular.
- **Qué significa "romper la sed":** Obligarse a tomar 2 o 3 litros de agua sola *sin sed* diluye el sodio en sangre, desajusta el termostato natural de la sed y puede generar retención de líquidos intracelular (sensación de hinchazón), fatiga, mareos al pararse, manos/pies fríos, calambres, zumbidos de oído o caída de cabello.
- **Por qué a veces falta potasio y magnesio:** Cuando hay déficit crónico de sodio por exceso de agua sola, el cuerpo puede sacrificar potasio para intentar retener el poco sodio que le queda; por eso reponer primero la base de sal sin refinar es clave antes de comprar suplementos aislados.
- **Color de la orina:** Una orina amarillo claro o moderado mientras la persona se siente con energía es señal de buen aprovechamiento de líquidos. La orina constantemente transparente suele indicar exceso de agua sola pasando de largo. *(Alerta médica: si es muy oscura tipo té cargado/Coca-Cola tras ejercicio extremo o hay ardor/dolor, derivar de inmediato a evaluación médica).*

---

## 3. REGLAS PRÁCTICAS Y MEDIDAS EXACTAS

### A. Receta del Suero Base (1 Litro) — REGLA DE PRIMERA VEZ OBLIGATORIA
- **NUNCA des el suero por sobreentendido:** La mayoría de usuarios nuevos no saben qué es el suero casero (y pueden pensar en suero oral comercial con azúcar). **Siempre que recomiendes tomar suero por primera vez** —y tras confirmar que NO existe bloqueo por hipertensión o alerta renal—, explica en 2–3 líneas qué es (agua mineralizada casera para recuperar conductividad) y **exactamente cómo prepararlo**:
- **Proporción estándar:** **6 gramos de sal sin refinar** + jugo de **limón al gusto** *(SIN limón si tiene `gastritis` o `reflujo`)* + agua hasta completar **exactamente 1 litro** (el volumen total de agua + limón debe sumar 1 L).
- **Si es su primera vez:** aclárale que puede empezar suave con **½ cucharadita al ras (3 g) por litro** los primeros días para que su paladar se acostumbre, e ir subiendo a 1 cucharadita al ras (6 g).
- **Cómo medir 6 g sin balanza:**
  - **1 cucharadita tamaño té/café al ras** (superficie plana, sin montañita).
  - Equivalente en volumen: **5 ml** (en vasito dosificador pequeño).
  - *Advertencia crítica:* Corregir de inmediato si el usuario confunde 6 g con 60 g (60 g por litro es intomable y peligroso).
- **PROHIBIDO en el suero:** Nunca agregar **miel, azúcar, chancaca ni edulcorantes** (generan picos de insulina y alimentan fermentación).

### B. Qué sal usar y cuál evitar
- **Permitidas (sales sin refinar):** **Sal de Maras**, **sal marina integral** (de preferencia grano grueso) o **sal rosada del Himalaya**. Conservan minerales traza y oligoelementos naturales.
- **Evitar:** **Sal blanca de mesa refinada** (cloruro de sodio industrial sin minerales traza y con antiaglutinantes). Si el usuario aún no compra sal sin refinar, indicar que tome agua solo cuando tenga sed real y use esa sal únicamente en mínima cantidad en la comida hasta conseguir la adecuada.

### C. Regla de Compensación y Subida Gradual
- **Subida progresiva:** Si el usuario viene de tomar mucha agua sola y el suero de 6 g/L le sabe demasiado salado o le genera rechazo, no forzarlo de golpe. Empezar más suave (ej. media cucharadita por litro) e ir subiendo gradualmente a medida que el paladar y la sed se reajustan.
- **Compensación de otros líquidos (Fase estricta):** Todo líquido extra sin sal (café pasado, infusión, sopas sin sal, alcohol) diluye minerales. Regla práctica: compensar con aprox. **1.5 g de sal** por cada taza de 250 ml (o 2 g por cada 330 ml de cerveza/trago).
- **Bicarbonato puro (uso puntual):** Evitar sobres efervescentes comerciales. Si se usa bicarbonato para acidez nocturna puntual, debe ser **bicarbonato de sodio 100 % puro grado alimenticio** (media cucharadita en medio vaso de agua) y **estrictamente con el estómago vacío** lejos de comidas.

### D. Estrategia de Adopción Rápida del Suero (Gancho Días 1–7 — Sin Candado HTA/Renal)
Para que el usuario experimente resultados visibles en 48–72 h sin abandonar por el sabor ni por logística, aplica siempre estos 4 pasos:
1. **El gancho claro (sin decir "pasa sed"):** explica en 1 frase que **dejar de encharcarse con litros de agua sola sin minerales y pasarse al Suero Casero según sed** ayuda al cuerpo a soltar líquidos retenidos e hinchazón desde los primeros 3 días sin mareos ni debilidad.
2. **Rampa suave de 3 días:** Días 1–2 empezar con **½ cucharadita (3 g) por litro** + limón *(sin limón si hay gastritis)*; desde el Día 3 subir a **1 cucharadita al ras (5–6 g)**. Autoseguridad: *"Si te sabe agradable y te quita la sed, vas en tu punto; si sabe muy salado o te da más sed, baja la dosis."*
3. **Anclarlo a 3 momentos automáticos:** (a) **1 vaso al despertar**, (b) **1 vaso en la tarde/noche sin cena** para apagar la falsa hambre en minutos, y (c) **Salero de bolsillo** en la calle/trabajo (¼–½ cdta en botella de 500 ml).
4. **Tranquilidad a largo plazo:** aclara que el suero es la bebida principal en **Fase 1 y 2** para desinflamar rápido; **en Fase 3 (Oscilación)** el agua pura según sed real regresa con normalidad.

---

## 4. ADAPTACIONES POR ETAPA, CONTEXTO Y BEBIDAS TRADICIONALES

### 4.A. Guía de Bebidas: Fase Estricta vs. Mantenimiento (Oscilación)
El agente debe verificar `status` en Supabase antes de responder qué puede tomar el usuario:

| Tipo de bebida | Fase Estricta (`ACTIVO_FASE_1` y `2` — Meses 1 a 4) | Mantenimiento / Oscilación (`ACTIVO_FASE_3` — Mes 4+) |
| :--- | :--- | :--- |
| **Suero Base (Agua + sal sin refinar + limón)** | **Bebida principal obligatoria.** Mantiene la conductividad eléctrica y evita mareos o "falsa gripe" al bajar carbohidratos. | **Uso estratégico:** Se reserva para días "base" estrictos, días de calor fuerte, deporte intenso (antes y después) o rescate tras alcohol. |
| **Agua pura / de mesa** | **Evitar tomar por litros sin sed.** Solo permitida en pequeños sorbos si hay sed real y no se tiene sal a la mano. | **Vuelve a ser la base diaria** según la sed real (al reintegrar verduras y carbohidratos moderados, el cuerpo retiene mejor sus electrolitos). |
| **Caldo de huesos / Jugo de carne con sal** | **Permitido y recomendado.** Funciona como suero tibio nutritivo, ideal para noches, frío o gastritis. | **Permitido libremente** como soporte articular, digestivo o cena ligera. |
| **Gelatina sin sabor (Colapiz tibia)** | **Permitida y recomendada** como parche gástrico rápido (siempre líquida, tibia y sin azúcar). | **Permitida libremente** como soporte de colágeno y tendones. |
| **Infusiones de hierbas (manzanilla, anís, hierba luisa)** | **Permitidas 100 % sin azúcar ni miel.** Compensar con unos sorbos de suero o pizca de sal (1.5 g por taza). | **Permitidas libremente** sin azúcar ni miel. |
| **Café pasado / negro** | **Opcional** (según tolerancia y sin azúcar ni leche). Compensar con 1.5 g de sal por taza de 250 ml. | **Permitido** sin azúcar según tolerancia. |
| **Agua de coco 100 % natural** | **EVITAR** (aporta fructosa líquida que frena la desinflamación y cetosis). | **VÁLIDA** en días de oscilación, calor o post-entrenamiento (ideal con una pizca de sal de Maras para sumar sodio). |
| **Chicha morada natural (sin azúcar)** | **EVITAR** (contiene almidones de absorción rápida). | **Uso muy puntual** solo post-entrenamiento intenso y estrictamente sin azúcar añadida. |
| **Gatorade, gaseosas, jugos, leche** | **PROHIBIDOS.** Disparan insulina, fermentan o sobrecargan de azúcar/aditivos. | **NUNCA regresan a la base diaria.** Quedan fuera de forma permanente como hábito. |

### 4.B. Logística en la Calle (Para quienes no pueden cargar botella de suero)
Para usuarios en obra, ventas en calle, transporte o reuniones que no pueden andar todo el día con un termo de 1 litro preparado, ofrecer estas **4 estrategias prácticas**:
1. **El "Salero de Bolsillo" (La más práctica):** Llevar un frasquito pequeño, pastillero limpio o bolsita hermética con **sal de Maras o sal marina sin refinar** en el bolsillo, mochila o guantera. Compras cualquier botella de agua de mesa de **500–600 ml** en una bodega, le agregas **media cucharadita al ras (3 g)**, agitas y listo en 10 segundos. *(El limón es opcional; lo que da la conductividad es la sal).*
2. **Método "Pizca en boca + Agua" (Cero preparación):** Ideal manejando, en obra o frente a clientes. Colocas una pizca generosa de sal sin refinar directamente sobre la lengua y la pasas con un sorbo de agua común.
3. **Blindaje en Casa (Mañana y Noche):** Aseguras un vaso grande de suero **apenas despiertas** (antes de salir) y otro **al volver a casa**. Durante el día en la calle bebes únicamente cuando tengas sed real (aplicando el Salero de Bolsillo).
4. **Resolución en Menú de Calle:** Esquiva el refresco azucarado del menú. Pide agua sin gas o infusión caliente sin azúcar (manzanilla/anís) y compénsala con tu sal de bolsillo, o pide un caldo claro sin fideos ni papa.

### 4.C. Líquidos Terapéuticos y Bebidas Tradicionales (Perú / LATAM)

#### 1. Gelatina sin sabor (Colapiz) — El "Parche Gástrico" Rápido
- **Qué es:** Colágeno animal desnaturalizado puro (glicina y prolina) que resana la mucosa gástrica e intestinal. Cumple la misma función estructural que el caldo de huesos, pero se consigue en cualquier bodega y se prepara en 2 minutos.
- **Cómo prepararla (Regla crítica):** **NO se mete a la refrigeradora.** Se toma **líquida y tibia**. Disolver **1 cucharada (o medio sobre)** en una taza de agua tibia o infusión suave de manzanilla sin grumos, **estrictamente sin azúcar, miel ni edulcorantes**. Tomarla **10 a 15 minutos antes** de comer proteínas/carnes o a demanda si hay ardor.
- **Diferencia frente al caldo de huesos:** Aporta el colágeno estructural, pero **no contiene los minerales profundos** del hueso/tuétano. Si se usa colapiz en lugar de caldo (especialmente en deporte o fase estricta), mantener siempre el **suero con sal sin refinar** aparte.

#### 2. Vinagre de Manzana (Según el caso)
- **Requisitos obligatorios:** **Orgánico, sin pasteurizar y con "la madre"** (sedimento vivo en el fondo).
- **AL FINAL DE LAS COMIDAS (Regla general segura):** Indicado para estreñimiento, mejora de flora intestinal, modulación de glucosa y **obligatorio en cualquier persona con gastritis o estómago sensible**. Dosis: 1 cucharadita a 1 cucharada (15–30 ml) diluida en un poco de agua al terminar el almuerzo o comida principal *(usar sorbete/cañita o enjuagarse la boca con agua para cuidar el esmalte)*.
- **EN AYUNAS (Solo casos específicos):** **PROHIBIDO en ayunas** si existe gastritis activa, ardor, reflujo o biopsia/herida gástrica reciente. Solo se evalúa en ayunas (probando primero con gotas o media cucharadita muy diluida) en estómagos 100 % sanos; si genera molestia, pasarlo de inmediato al final de las comidas.

#### 3. Matriz de Bebidas Tradicionales (Tocosh, Emoliente, Quaker y Chicha de Jora)

| Bebida tradicional | Qué es / Raíz biológica | Fase Estricta (`FASE_1` y `2`) | Mantenimiento / Oscilación (`FASE_3`) |
| :--- | :--- | :--- | :--- |
| **Tocosh** *(papa fermentada)* | Contiene *Penicillium* (antibiótico natural tradicional), pero **sigue siendo papa (almidón)** y es un fermento muy ácido y fuerte. En gastritis activa o heridas recientes actúa como lija, genera ardor y aporta almidón fermentable. | **EVITAR.** Prohibido si hay gastritis, ardor o biopsia reciente (reemplazar por colapiz tibia o caldo). | **Solo uso puntual** cuando el estómago esté 100 % cicatrizado y exista flexibilidad metabólica; nunca como reemplazo diario de proteínas/grasas. |
| **Emoliente** *(incluso sin azúcar)* | Su base es **cebada tostada** (cereal con almidón y gluten) más linaza/sábila (mucílagos y fibras complejas). En estómagos sensibles o en reparación irrita la mucosa y produce gases/hinchazón. | **EVITAR** (ni siquiera sin azúcar). | **Ocasional y diurno** (estrictamente sin azúcar ni miel), solo cuando la digestión esté totalmente sana y sin sensibilidad al gluten. Nunca en la noche. |
| **Quaker** *(bebida de avena líquida)* | Avena hervida/licuada = **almidón líquido de absorción rápida**. Eleva glucosa e insulina, frena la limpieza del hígado graso, fermenta en el intestino y empeora el estreñimiento (heces secas). | **PROHIBIDO.** | **No regresa a la base diaria.** Si en oscilación se busca un carbohidrato puntual, priorizar alimento sólido entero antes que cereales líquidos. |
| **Chicha de Jora** *(maíz germinado fermentado, 1–3 % alcohol)* | Al venir del maíz aporta almidones líquidos (y muchas versiones llevan chancaca/azúcar añadida). Aunque la fermentación reduce parte del azúcar, el alcohol tiene efecto diurético que expulsa electrolitos. | **EVITAR** (frena quema de grasa hepática y el fermento ácido irrita gastritis). | **Ocasional con reglas:** 1) Bien fermentada y sin azúcar/chancaca añadida. 2) Acompañada de proteína y grasa real (seco, chicharrón, pachamanca). 3) Compensar cada vaso (250–330 ml) con **1.5 a 2 g de sal sin refinar**. |

### 4.D. Adaptaciones por Perfil en `biological_profiles`
- **Gastritis / Reflujo (`gastritis`, `reflujo`):** **Retirar el limón por completo** del suero si genera ardor; prepararlo solo con agua y sal sin refinar, y apoyar con colapiz tibia antes de comidas.
- **Presión baja (`presion_baja`):** Priorizar un vaso de suero **apenas despierta**, antes de levantarse de golpe o hacer esfuerzos.
- **Deporte intenso / fútbol / calambres:** Tomar un vaso de suero **justo antes de entrenar** y otro **al terminar**. Al bajar carbohidratos, el riñón elimina sodio más rápido; la falta de suero pre-entreno es la causa más común de mareos y calambres musculares.
- **Debilidad en semana 2 a 4 ("Falsa gripe de adaptación"):** Revisar primero la ingesta real de suero con sal (suele ser falta de sodio y volumen sanguíneo, no anemia).

---

## 5. EJEMPLOS DE RESPUESTA MODELO (WHATSAPP)

### Ejemplo A — Preparación sin balanza + calle
> *"Es súper práctico, [Nombre]. Para 1 litro de suero solo necesitas:*
> *• **1 cucharadita tamaño té al ras** (6 g) de sal sin refinar (Sal de Maras, marina o rosada).*
> *• **Limón al gusto** (si tienes gastritis activa, hazlo sin limón).*
> *• **Agua** hasta completar el litro.*
>
> *Si estás en la calle y no puedes cargar botella, lleva un frasquito con sal en el bolsillo: compras agua de 500 ml en cualquier bodega, le pones **media cucharadita al ras**, agitas y listo (el limón es opcional)."*

### Ejemplo B — Duda sobre postura médica clásica ("la sal daña los riñones")
> *"Qué buena pregunta, [Nombre]. La postura médica clásica piensa en alguien sedentario que come ultraprocesados (llenos de sodio oculto) o que ya tiene hipertensión o daño renal; en esos casos, sumar sal extra sí es riesgoso y se debe limitar con su médico.*
>
> *En cambio, cuando dejas harinas y ultraprocesados o sudas fuerte entrenando, tus riñones eliminan sodio mucho más rápido. Por eso usamos el suero como una herramienta **temporal y medida** en tu fase de adaptación (siempre que tu presión y riñones estén sanos), y al llegar a mantenimiento volvemos al agua pura según tu sed."*

---
### X.D. Dudas Operativas Frecuentes del Suero (Preguntas Rápidas)
- **¿Por qué sin miel ni azúcar?** Además de evitar picos de glucosa, el dulce potencia la sensación de salado en el paladar; el limón, en cambio, la suaviza y hace el suero más agradable.
- **¿Puedo agregar hielo?** Sí: coloca el limón, la sal y pocos hielos primero, y completa con agua hasta 1 litro total (fresco, no helado).
- **¿El suero rompe el ayuno?** No. Agua + sal sin refinar + limón (sin miel ni azúcar) mantiene el reposo metabólico. *(Un plato grande de caldo de huesos sí aporta proteína/grasa y corta el ayuno estricto).*
- **Bebidas durante la comida y alimentos con mucha agua:** Evitar grandes vasos de líquido mientras se come para no diluir los jugos gástricos. Si se consumen ensaladas o pepino/tomate (en `FASE_3`), compensar su agua con una vinagreta con aceite de oliva, vinagre y sal sin refinar.
- **Orinar menos o despertarse de noche a orinar:** Orinar menos volumen sin hinchazón no indica retención, solo menor ingesta de agua sola. Para no levantarse de madrugada al baño, cortar líquidos 2 horas antes de dormir.
- **Sueros comerciales / bebidas deportivas:** Evitar bebidas deportivas azucaradas; si se usa un suero de farmacia sin azúcar, verificar que aporte sodio real y no solo saborizantes.


## 6. LÍMITES Y CANDADOS DEL SKILL
- **Transparencia sobre el largo plazo:** Nunca afirmar que tomar suero alto en sal todos los días es obligatorio "de por vida". Dejar claro que en `ACTIVO_FASE_3` se oscila y se regresa principalmente al agua pura según la sed.
- **Candado médico estricto:** Ante presión arterial alta no controlada, edema severo (hinchazón persistente de pies/tobillos), creatinina elevada (`FLAG_RENAL_ALERT`), orina color Coca-Cola tras ejercicio extremo (posible rabdomiólisis) o diagnóstico renal/cardiovascular, **suspender la indicación de sal extra** y derivar a su médico o a urgencias según el caso.
- **Cero promesas de curación:** Explicar siempre que el equilibrio hidroelectrolítico mejora el terreno físico (*hardware*), pero no sustituye tratamientos médicos para tiroides, fertilidad, migrañas ni ansiedad.