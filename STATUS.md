# Projekt-Status

Stand: 2026-04-21 · Umgebung: Dev-Setup auf Laptop (Windows 11, Docker
Desktop, n8n 2.16.1) mit Cloudflare Quick Tunnel.

## Kurzfassung

| Bereich | Stand |
|---|---|
| **Rahmen-Pipeline (Webhook → n8n → Ticket-Assembly)** | echt getestet, funktioniert |
| **HMAC-Signaturprüfung** | echt getestet mit dem produktiven Secret |
| **Unknown-Caller-Fallback + Error-Branch** | indirekt getestet weil in diesem Test beide ausgelöst wurden |
| **Echte LLM-Extraktion** | noch nicht getestet — aktuell **Mock** im Workflow |
| **HaloPSA-Calls (OAuth, Ticket, Action)** | Payloads strukturell korrekt, aber kein echter HaloPSA-Roundtrip gemacht |
| **SMTP-Fallback-Versand** | Logik validiert, echte Mail noch nie verschickt |
| **Produktion** | nicht ready — Abhängigkeiten unten |

---

## Was aktuell end-to-end funktioniert

Getestet durch manuelles POSTen eines HMAC-signierten, ElevenLabs-förmigen
Fake-Payloads gegen die öffentliche Tunnel-URL (Cloudflare Quick Tunnel,
ephemeral). Die letzte Test-Execution lief komplett durch.

1. Externe POST kommt über den Cloudflare Quick Tunnel bei n8n an
2. Webhook-Node triggert innerhalb von ~270ms eine **202-Response** an den
   Caller (ElevenLabs-kompatibel, kein Retry-Risiko)
3. Verify-HMAC-Node liest den rohen Body, reconstruiert die Signatur mit
   `ELEVENLABS_WEBHOOK_SECRET` und verifiziert via `crypto.timingSafeEqual`
4. Transcript wird zu `role: message\n…` formatiert
5. Felder werden extrahiert (aktuell mocked → Namensmapping funktioniert
   trotzdem, Priority 1–4 wird auf `priority_id` gemappt)
6. Email-Lookup in HaloPSA läuft gegen die (noch nicht existierende)
   OAuth2-Credential, Fehler wird via `onError: continueRegularOutput`
   abgefangen, Workflow läuft mit `client_id=-1` / "Unknown Caller" weiter
7. Ticket-Payload wird korrekt als JSON-Array gebaut, Suffix
   `[Unknown Caller]` hängt sauber dran
8. Ticket-Create-Call scheitert (keine Credential/URL), `onError:
   continueErrorOutput` routet in den Fallback-Pfad
9. Fallback-Mail-Body wird zusammengebaut mit Conversation-Id, Anrufer,
   Transcript, Fehlerdetails
10. Fallback-Email-Node ist aktuell disabled — kein realer Mailversand

## Test-Artefakte

- Fake-Payload mit realistischer ElevenLabs-Struktur (
  `type: post_call_transcription`, `data.transcript`, `data.metadata`,
  `data.analysis` etc.)
- HMAC-Signatur berechnet identisch zum ElevenLabs-Format
  (`t=<unix>,v0=<hmac-sha256-hex>` über `timestamp + "." + body`)
- Execution-Details per n8n Public API (`X-N8N-API-KEY`) ausgelesen und
  pro Node validiert

Der Assembly-Output für das Beispiel-Ticket:

```json
{
  "summary": "VPN-Zugang funktioniert nicht, Arbeit ist blockiert. (Tel-Anruf) [Unknown Caller]",
  "details": "Anruferin Anna Muster von Beispiel AG kann seit heute Morgen nicht mehr ins VPN. Sie ist dadurch an der Arbeit gehindert.",
  "client_id": -1,
  "priority_id": 2,
  "tickettype_id": 1,
  "category_1": "VPN",
  "impact": 2,
  "urgency": 2,
  "source": "Phone",
  "customfields": [
    { "name": "CF_CallerName",     "value": "Anna Muster" },
    { "name": "CF_CallerEmail",    "value": "anna.muster@beispiel-ag.ch" },
    { "name": "CF_CallerCompany",  "value": "Beispiel AG" },
    { "name": "CF_ConversationId", "value": "conv_test_mocked" },
    { "name": "CF_AgentId",        "value": "agent_test_001" }
  ]
}
```

---

## Was noch fehlt (geordnet nach Dringlichkeit)

### 1. ElevenLabs-Webhook-URL korrigieren
Aktuell ist im ElevenLabs-Dashboard `https://n8n.example.com/...`
eingetragen — ein Platzhalter, der nicht existiert. **Muss ersetzt werden
durch** die echte Tunnel-URL, sonst fliegt jeder Call ins Leere.

### 2. Anthropic-Credential anlegen und LLM-Mock entfernen
- In n8n-UI: **Credentials → New → Header Auth**, Name `x-api-key`,
  Wert = Anthropic-API-Key
- Im Workflow: LLM-Extract-Node wurde für den Test zu einem Code-Node
  umgebaut, der eine hardcoded Anna-Muster-Antwort ausspuckt. Muss zurück
  auf `n8n-nodes-base.httpRequest` mit den Anthropic-Parametern gebaut
  werden. Die Original-Konfiguration liegt im Repo unter
  [n8n/workflows/call-to-ticket.json](n8n/workflows/call-to-ticket.json).

### 3. HaloPSA-Credential + Env-Vars
- `docker/.env` bisher leer an diesen Stellen:
  `HALO_AUTH_URL`, `HALO_RESOURCE_URL`, `HALO_TENANT`
  (`HALO_TICKETTYPE_ID`, `HALO_OUTCOME_PRIVATENOTE_ID`,
  `HALO_AGENT_ID_SYSTEM` haben Default `1` — müssen an die
  HaloPSA-Instanz angepasst werden)
- In n8n-UI: **Credentials → New → OAuth2 API**, Grant Type
  `Client Credentials`, Access Token URL `<HALO_AUTH_URL>?tenant=<HALO_TENANT>`,
  Client ID/Secret aus Halo, Scope `all`, Auth `Send as Body`
- Credential an die drei HaloPSA-HTTP-Nodes hängen (Client Lookup,
  Create Ticket, Create Action)
- Nach `.env`-Anpassung: `docker compose up -d n8n --force-recreate`

### 4. SMTP für Fallback
- SMTP-Credential in n8n anlegen
- Fallback-Email-Node wieder enablen (aktuell `disabled: true`)
- Erst dann wird der Fallback-Branch auch wirklich Mails rausschicken.
  Ohne SMTP läuft der Branch durch, aber verschickt nichts.

### 5. Workflow-Hardenings, die noch fehlen
- Der **Name** des HaloPSA-Outcomes für private Call-Notes muss verifiziert
  werden (`HALO_OUTCOME_PRIVATENOTE_ID=1` ist ein Placeholder, der
  höchstwahrscheinlich falsch ist — die ID kommt aus Halo unter
  *Config → Tickets → Actions → Outcomes*)
- **Duplicate-Detection**: wenn ElevenLabs den Webhook retrien sollte
  (z. B. weil n8n mal nicht antwortet), legen wir das Ticket zweimal an.
  Aktuell keine Idempotenz-Prüfung. Lösungsoption: vor dem Ticket-Create
  noch ein `GET /api/Tickets?search=conversation_id` und skip bei Treffer.
- **Datenschutz**: aktuell läuft n8n mit
  `saveDataSuccessExecution=all`/`saveDataErrorExecution=all` — d. h.
  **Transcripts landen in der n8n-Execution-Datenbank**. Vor
  Produktivgang: auf `saveDataSuccessExecution=none` drehen oder die
  Transcripts vor dem Save maskieren. Aktuell OK fürs Debugging,
  nicht OK für produktive Kundendaten.
- **Rate-Limit / Backoff** bei HaloPSA: HTTP-Request-Nodes haben aktuell
  Timeout 30s, aber keinen Retry. Wenn Halo mal kurz hängt, fliegt der
  Call in den Fallback-Branch. Retry mit Backoff im HTTP-Node aktivieren
  sobald Credential steht.

### 6. Infrastruktur-Verlagerung (Produktionsvoraussetzung)
Der Quick Tunnel (`*.trycloudflare.com`) ist ausdrücklich nicht für
Produktion gedacht:
- URL ändert sich bei jedem Container-Restart → ElevenLabs bekommt 404
- Kein SLA, kann jederzeit weg sein
- Cloudflare behält sich Terms-Prüfungen vor

Für Produktion eine der drei Varianten umsetzen:
- **Cloudflare Named Tunnel** mit eigener Domain (stabile URL, kostenlos)
- **n8n Cloud** (~24 USD/Monat, null Eigen-Infra)
- **n8n auf einem VPS** (Hetzner, DigitalOcean …) mit Caddy/Traefik als
  TLS-Reverse-Proxy

In allen drei Fällen bleibt der exportierte Workflow-JSON identisch —
nur die öffentliche URL ändert sich.

### 7. ElevenLabs-Agent selbst
- Agent wurde im ElevenLabs-Dashboard bereits angelegt und an den
  Webhook gebunden (laut User, 2026-04-21)
- Der `agent/create-agent.ts` wurde nicht ausgeführt — die Prompts
  (`system-prompt.de.md` / `system-prompt.ch.md`) sind bisher **nur im
  Repo**, nicht im ElevenLabs-Agent
- Vor Produktion: entscheiden, ob der Agent per Script gemanagt wird
  (`npm run create` / `npm run update`) oder manuell im Dashboard
  konfiguriert bleibt. Wenn Script-Pfad: die Dashboard-Konfig mit
  `update-agent.ts` überschreiben

---

## Was die Lösung können muss, bevor sie produktiv gehen darf

Muss-Kriterien vor Freigabe für echte Kundenanrufe:

- [ ] Stabile, dokumentierte öffentliche Webhook-URL (Named Tunnel / VPS / n8n Cloud)
- [ ] Echte Anthropic-Credential, Mock entfernt
- [ ] Echte HaloPSA-Credentials, alle `HALO_*` Env-Vars gefüllt mit
      verifizierten IDs für Ticket-Type, Outcome, System-Agent
- [ ] End-to-End-Testlauf mit **echtem** Call, der tatsächlich ein Ticket
      in HaloPSA anlegt (Ticket-ID dokumentiert)
- [ ] Zweiter End-to-End-Testlauf, bei dem ein Halo-Fehler absichtlich
      erzeugt wird → Fallback-Mail landet im Postfach
- [ ] Idempotenz-Check implementiert (Duplicate-Detection)
- [ ] `saveDataSuccessExecution` auf `none` oder Transcript-Felder vor
      Save maskiert (DSGVO/Datenschutz)
- [ ] Retry/Backoff an den HaloPSA-HTTP-Nodes aktiviert
- [ ] Monitoring: eine einfache Möglichkeit mitzubekommen, wenn der
      Workflow scheitert (E-Mail-Alert bei n8n-Errors, oder
      Uptime-Monitor auf die Webhook-URL)
- [ ] Dokumentierter Incident-Runbook: was tut man, wenn der Workflow
      steht (Fallback-Postfach leeren, Transcripts manuell in Halo
      einpflegen)

Sollte-Kriterien fürs Launch-Fenster:

- [ ] Deutsch + Schweizerdeutsch Prompts beide im Agent testweise
      aktiviert und live-evaluiert (welche Variante wird produktiv genutzt?)
- [ ] Customer-Matching robuster: zusätzlich zu E-Mail auch Telefonnummer
      aus `metadata.phone_call.caller_id` als Fallback-Lookup
- [ ] HaloPSA-seitige Custom-Fields `CF_CallerName`, `CF_CallerEmail`,
      `CF_CallerCompany`, `CF_ConversationId`, `CF_AgentId` in Halo
      tatsächlich angelegt (sonst ignoriert Halo sie stillschweigend)

Nice-to-haves für später:

- [ ] Transkript-Audio als Datei am Action anhängen
      (`post_call_audio`-Webhook von ElevenLabs zusätzlich abgreifen)
- [ ] Statistiken: wieviele Calls/Tag, durchschnittliche Ticket-Priority,
      Unknown-Caller-Rate (n8n hat keine built-in Analytics — wäre eine
      separate Sache)
- [ ] Zweisprachigkeit des LLM-Extract-Prompts, falls Anrufe auch mal
      auf Englisch oder Französisch kommen

---

## Known Issues / Beobachtungen aus den Tests

- **n8n Code-Nodes blockieren `require('crypto')` und `$env.*` by
  default.** Gelöst via `NODE_FUNCTION_ALLOW_BUILTIN=crypto` und
  `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` in `docker-compose.yml`. Wichtig
  wenn der Stack auf einer anderen Umgebung neu aufgesetzt wird.
- **Webhook `rawBody: true`** ist zwingend — ohne den Rohbody können wir
  die HMAC-Signatur nicht prüfen (JSON-Reserialisierung würde Zeichen
  verändern).
- **Public API von n8n schreibt keine Credential-Values durch den
  Workflow-PUT.** Credentials müssen über die UI oder via
  `POST /credentials` einzeln angelegt werden. Keine automatisierbare
  Migration von einer n8n-Instanz zur anderen ohne manuellen Zwischenschritt.
- **Quick Tunnel hat eine QUIC-Buffer-Warning.** Bei lokalem Dev-Testing
  irrelevant, aber ein Grund mehr für einen Named Tunnel in Produktion.
