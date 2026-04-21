# AI Call Agent für First-Level-Support

## Ziel
Baue ein System, das eingehende Support-Anrufe über einen ElevenLabs Conversational AI Agent entgegennimmt, das Transkript via n8n-Workflow verarbeitet und automatisch ein Ticket + Action in HaloPSA erstellt.

## Architektur
```
[Anrufer] → [ElevenLabs Agent] → [Post-Call Webhook]
                                        ↓
                                  [n8n Workflow]
                                        ↓
                            [LLM: Anliegen extrahieren]
                                        ↓
                         [HaloPSA: Ticket + Action anlegen]
```

## Stack
- Node.js + TypeScript für Agent-Setup (`@elevenlabs/elevenlabs-js`)
- n8n lokal via Docker Compose (zum Entwickeln & Testen)
- HaloPSA REST API (OAuth2 Client Credentials)

## Komponenten & Anforderungen

### 1. Lokales n8n Test-Setup (`docker/docker-compose.yml`)
- Docker Compose Stack mit:
  - `n8n` (Image: `n8nio/n8n:latest`), Port `5678`
  - Persistentes Volume für `/home/node/.n8n` (damit Workflow beim Restart erhalten bleibt)
  - Basic Auth aktiviert (user/pass via .env)
  - Environment: `N8N_HOST`, `WEBHOOK_URL` (für Tunnel bzw. lokale Tests), `GENERIC_TIMEZONE=Europe/Zurich`
- Optional: `ngrok` oder `cloudflared` Service für öffentliche Webhook-URL während Tests (damit ElevenLabs den Webhook erreichen kann)
- `docker/.env.example` mit allen benötigten Variablen
- README-Abschnitt mit `docker compose up -d` Anleitung

### 2. Workflow-Export (`n8n/workflows/`)
- Nach dem lokalen Aufbau + Testen den fertigen n8n-Workflow als JSON exportieren (über n8n UI: "Download" auf Workflow)
- Ablegen unter `n8n/workflows/call-to-ticket.json`
- Zusätzlich ein `n8n/workflows/README.md` mit:
  - Kurzer Beschreibung des Workflows
  - Import-Anleitung (n8n → Workflows → Import from File)
  - Liste aller benötigten Credentials, die nach Import neu gesetzt werden müssen (ElevenLabs, OpenAI/Anthropic, HaloPSA OAuth)
  - Liste aller Environment-Variablen / Webhook-URLs, die angepasst werden müssen
- Wichtig: Credentials werden von n8n beim Export **nicht** mitgespeichert — darauf im README explizit hinweisen

### 3. ElevenLabs Agent (`agent/create-agent.ts`)
- Conversational AI Agent via SDK erstellen (siehe Beispiel-Code unten)
- System-Prompt auf Deutsch/Schweizerdeutsch für First-Level-Support:
  - höflich, strukturiert, klärt Identität + Anliegen
  - erfasst: Name, Firma, E-Mail, Problem-Beschreibung, Dringlichkeit
  - informiert Anrufer am Ende, dass ein Ticket erstellt wird
- Post-Call Webhook konfigurieren, der Transcript an die lokale n8n-Instanz sendet (via ngrok/cloudflared-URL während Dev)
- Env: `ELEVENLABS_API_KEY`, `N8N_WEBHOOK_URL`

```typescript
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import "dotenv/config";

const elevenlabs = new ElevenLabsClient();
const agent = await elevenlabs.conversationalAi.agents.create({
  name: "First Level Support Agent",
  conversationConfig: {
    agent: { prompt: { prompt: "..." } },
  },
});
```

Docs: https://elevenlabs.io/docs/api-reference/introduction

### 4. n8n Workflow (in der lokalen Instanz aufbauen, dann exportieren)
Nodes:
- **Webhook** — empfängt ElevenLabs Post-Call Payload (Transcript + Metadaten)
- **AI-Node** (OpenAI/Anthropic) — extrahiert strukturiertes JSON:
```json
  {
    "summary": "kurze Zusammenfassung (1 Satz)",
    "customer_name": "...",
    "customer_email": "...",
    "customer_company": "...",
    "priority": 1-4,
    "category": "...",
    "full_description": "ausformuliertes Anliegen"
  }
```
- **HaloPSA OAuth** — Token holen via Client Credentials
- **Customer Lookup** — Kunde per E-Mail suchen; falls nicht vorhanden, als "Unknown Caller" markieren
- **Ticket erstellen** — `POST /api/Tickets` mit summary, details, client_id, priority
- **Action posten** — `POST /api/Actions` mit ticket_id und vollem Transcript als Notiz
- **Error-Branch** — bei Fehlern Fallback-Mail mit Transcript an Support-Postfach

### 5. HaloPSA Integration
- OAuth2 Client Credentials Flow (Token-Endpunkt aus Tenant-URL)
- Env: `HALO_TENANT`, `HALO_CLIENT_ID`, `HALO_CLIENT_SECRET`, `HALO_SCOPE=all`
- Docs:
  - Tickets: https://haloitsm.com/apidoc/resources/tickets
  - Actions: https://haloitsm.com/apidoc/resources/actions

## Projekt-Struktur (Vorschlag)
```
.
├── agent/
│   ├── create-agent.ts
│   ├── system-prompt.md
│   └── .env.example
├── docker/
│   ├── docker-compose.yml
│   └── .env.example
├── n8n/
│   └── workflows/
│       ├── call-to-ticket.json       ← exportierter Workflow
│       └── README.md                 ← Import-Anleitung
└── README.md
```

## Deliverables
- `docker/docker-compose.yml` + `.env.example` für lokale n8n-Instanz
- `agent/create-agent.ts` — Agent-Setup-Script
- `agent/system-prompt.md` — separat gepflegter DE Support-Prompt
- `agent/.env.example`
- `n8n/workflows/call-to-ticket.json` — exportierter, funktionierender Workflow
- `n8n/workflows/README.md` — Import-Anleitung für andere n8n-Instanzen
- `README.md` — End-to-End Setup-Anleitung

## Wichtige Hinweise
- **Workflow-JSON muss importfähig sein** in beliebige andere n8n-Instanzen → keine hartcodierten Credential-IDs, alles über Credential-Placeholder; nach Import müssen Credentials nur neu verknüpft werden
- **Datenschutz**: Transcript enthält Kundendaten — kein Logging des Vollinhalts, nur IDs/Metadaten
- **Customer Matching**: zuerst E-Mail-Lookup in HaloPSA; fehlt der Kunde, als "Unknown Caller" kennzeichnen statt automatisch anzulegen
- **Fallback**: wenn Ticket-Erstellung fehlschlägt, Transcript in eine separate Mail/Queue legen
- **Sprache**: Agent-Prompt auf DE, interne Feldnamen/Code auf EN

## Vorgehen
1. Lies zuerst die ElevenLabs Conversational AI Docs (insbesondere Post-Call Webhook-Format) und die HaloPSA API Docs für Tickets + Actions.
2. Schlage die konkrete Ordnerstruktur + das HaloPSA-Payload-Mapping vor.
3. Warte auf mein OK.
4. Implementiere zuerst das Docker-Setup + Agent-Script, dann baue den Workflow in der lokalen n8n-Instanz auf.
5. Exportiere den getesteten Workflow als JSON nach `n8n/workflows/call-to-ticket.json` und schreibe das Import-README.