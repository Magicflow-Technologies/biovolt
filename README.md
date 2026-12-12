# BioVolt — Backend SaaS de Acompañamiento Nutricional y Hábitos por WhatsApp

Backend conversacional en **TypeScript + Node.js 24 + Fastify + DeepSeek API + Supabase (PostgreSQL con RLS)** para acompañamiento educativo nutricional y de hábitos por WhatsApp (100 % marca blanca, adaptado a la gastronomía y contexto del Perú).

## Arquitectura clave

- **Cero RAG vectorial:** toda la base de conocimiento vive en archivos Markdown completos bajo `agent/` (`instructions.md` + 12 skills `00`–`11`), cargados íntegramente en RAM al arranque sin troceado ni embeddings.
- **Enrutador de 3 capas:**
  - **Capa 0 (siempre cargada):** `agent/instructions.md`.
  - **Capa 1 (máx. 2 por turno):** `agent/skills/00..09.md` con *overrides* deterministas para seguridad clínica/exámenes multimedia (`08`), `LEAD` (`00`) y `ONBOARDING` (`01`), y clasificación semántica ligera en JSON vía DeepSeek (`temperature: 0.3`).
  - **Capa 2 (máx. 1 bajo demanda):** `10-profundizacion-fisiologica.md` y `11-sueno-ritmos-e-insomnio.md`, invocables solo cuando aplica desde sus skills primarios compatibles.
- **DeepSeek Context Caching:** orden estricto `system` estático (Capa 0 + skills ordenados) → `system` dinámico (ficha biológica, `user_lab_flags`, fases y candados) → ventana deslizante de los últimos 10–12 mensajes.
- **Seguridad clínica *hardcoded*:**
  - `trasplante_inmunosupresores` → semáforo `ROJO` y `BLOQUEADO_ROJO` automático.
  - `hipertension`, `enfermedad_renal`, `FLAG_BP_HIGH`, `FLAG_RENAL_ALERT` → bloqueo total de cargas altas de sal, suero hipertónico y bicarbonato.
  - `calculos_vesicula` → bloqueo total de hierbas colagogas y grasas bruscas.
  - `embarazo_lactancia` / menores de 2 años → bloqueo de ayunos/protocolos restrictivos.
  - `diabetes_medicada` / somníferos / benzodiacepinas → prohibido sugerir cambios de dosis o suspender medicación.
- **Protocolo RF-05:** ninguna nueva condición ni código de laboratorio se persiste sin confirmación expresa del titular (`pending_profile_confirmations`).
- **Procesamiento efímero de exámenes (RAM-Only):** los PDFs/imágenes se procesan en `Buffer` en memoria y se purgan en el bloque `finally` (`buffer.fill(0)`), sin tocar disco ni Supabase Storage.
- **WhatsApp desacoplado (`WhatsAppProvider`):** soporte para Meta Cloud API (con verificación HMAC-SHA256 y HTTP 200 inmediato) y Evolution API, con *debouncing* de 3–5 s y control de cuotas mensuales.

## Estructura del proyecto

```text
agent/                     # Base de conocimiento Markdown (Capa 0, Capa 1 y Capa 2)
supabase/migrations/       # Esquema SQL completo, RLS, triggers y seed de 16 lab_flag_catalog
src/
  config/                  # Variables de entorno (Zod) y constantes de dominio
  db/                      # Cliente Supabase, tipos y repositorios
  agent/                   # SkillLoader, Router, Guardrails, RF-05, Context Caching, RAM Lab Processor
  whatsapp/                # Providers (Meta/Evolution), Debouncer, Voice Transcriber y Webhook Fastify
tests/                     # Suite de pruebas críticas (Vitest)
```

## Puesta en marcha

1. **Instalar dependencias:**
   ```bash
   npm install
   ```
2. **Aplicar migración en Supabase:**
   Ejecuta `supabase/migrations/0001_initial_schema.sql` en el SQL Editor de tu proyecto Supabase.
3. **Configurar variables de entorno:**
   ```bash
   cp .env.example .env
   ```
   Completa las credenciales de DeepSeek, Supabase y tu proveedor de WhatsApp.
4. **Verificar tipos y pruebas:**
   ```bash
   npm run typecheck
   npm test
   ```
5. **Iniciar servidor en desarrollo:**
   ```bash
   npm run dev
   ```
   Healthcheck disponible en `GET http://localhost:3000/health`.

## Despliegue en VPS (Docker Compose)

Pensado para comenzar en un VPS de pruebas compartido y luego migrar a un VPS dedicado sin cambios de código:

```bash
git clone https://github.com/Magicflow-Technologies/biovolt.git
cd biovolt
cp .env.example .env
# Edita .env con tus credenciales y elige HOST_PORT (por defecto 3010)
docker compose up -d --build
```

Verificación local en el VPS:
```bash
curl http://127.0.0.1:3010/health
```

Luego expón `http://127.0.0.1:3010` con tu reverse proxy HTTPS (Nginx, Caddy o Traefik) en un subdominio (ej. `https://bot.tudominio.com`) y configura el webhook de WhatsApp en:
`https://bot.tudominio.com/webhook/whatsapp`

