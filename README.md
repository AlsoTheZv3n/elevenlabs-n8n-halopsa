# ElevenLabs Call Agent → HaloPSA Ticket

Nimmt Support-Anrufe über einen **ElevenLabs Conversational AI Agent**
entgegen, schickt das Transkript per Post-Call-Webhook in einen **n8n**
Workflow, und legt automatisch **Ticket + Action** in **HaloPSA** an.

```
[Anrufer] → [ElevenLabs Agent] ─ post-call webhook ─▶ [n8n]
                                                        │
                                                        ├─ HMAC-Verify
                                                        ├─ LLM Extraction (Claude)
                                                        ├─ HaloPSA Client-Lookup
                                                        ├─ POST /api/Tickets
                                                        └─ POST /api/Actions  (Transkript als Notiz)
                                                              │
                                                              └─ Fehler → Fallback-Mail
```

## Struktur

```
.
├── agent/                          # ElevenLabs Agent-Setup (TS-Scripts + Prompts)
├── docker/                         # n8n + cloudflared Dev-Stack
├── n8n/workflows/                  # Exportierter, importfähiger n8n-Workflow
└── README.md
```

## End-to-End Setup

### 1. Docker-Stack hochziehen

```bash
cd docker
cp .env.example .env
# edit .env (Basic-Auth, Tunnel-Token, ELEVENLABS_WEBHOOK_SECRET, Halo-Ids)
docker compose up -d
```

Details → [`docker/README.md`](docker/README.md).

### 2. Cloudflare Tunnel

Damit ElevenLabs deine lokale n8n erreichen kann, richtest du einmal
einen Cloudflare Tunnel ein und trägst den Token in `docker/.env`
ein (`CLOUDFLARE_TUNNEL_TOKEN`). Danach hast du eine stabile URL wie
`https://n8n.dein-domain.com` — die ändert sich auch bei
Container-Restarts nicht.

### 3. n8n-Workflow importieren

1. Öffne `http://localhost:5678` (oder die Tunnel-URL), logge dich
   mit Basic-Auth ein.
2. **Workflows → Import from File** → `n8n/workflows/call-to-ticket.json`.
3. Credentials anlegen (einmalig pro n8n-Instanz) — Details:
   [`n8n/workflows/README.md`](n8n/workflows/README.md).
4. Workflow **aktivieren** (Toggle oben rechts).

### 4. ElevenLabs Agent erstellen

```bash
cd agent
cp .env.example .env
# edit .env (ELEVENLABS_API_KEY, N8N_WEBHOOK_URL, ELEVENLABS_WEBHOOK_SECRET)
npm install
npm run create
```

Das Script gibt eine `agent_id` aus — die kopierst du in `.env` nach
`AGENT_ID`, damit `npm run update` sie später gezielt aktualisieren
kann.

### 5. Post-Call-Webhook im ElevenLabs-Dashboard konfigurieren

- URL: `https://n8n.dein-domain.com/webhook/elevenlabs-postcall`
- Secret: der Wert aus `ELEVENLABS_WEBHOOK_SECRET` (muss in beiden
  `.env`-Files identisch sein — in `docker/.env` und `agent/.env`)
- Event-Typ: **Transcription**
- Agent: den eben erstellten

### 6. Test ohne echten Anruf

Siehe `curl`-Beispiel in [`n8n/workflows/README.md`](n8n/workflows/README.md#test-without-making-a-real-call).
Das Beispiel signiert einen Fake-Payload korrekt mit dem
Webhook-Secret und ruft den n8n-Webhook auf.

## Sprach-Varianten

Der Agent hat zwei System-Prompts — `agent/system-prompt.de.md`
(Hochdeutsch) und `agent/system-prompt.ch.md` (Schweizerdeutsch). Wähle
via `AGENT_LANG=de` oder `AGENT_LANG=ch` in `agent/.env`. `create-agent.ts`
und `update-agent.ts` lesen beim Start die passende Datei.

## Sicherheits-/Datenschutz-Hinweise

- **HMAC-Signature-Verification** passiert als erster Schritt im
  Workflow über den rohen Request-Body — ohne gültige Signatur wird
  kein Ticket erstellt.
- **Transkript-Inhalt** wird nur in Ticket/Action und (bei Fehlern) in
  die Fallback-Mail geschrieben — keine anderen Log-Ziele.
- **Kundendaten**: E-Mail-Lookup erfolgt case-insensitiv per
  `GET /api/Client?search=`. Fehlt der Kunde, wird das Ticket mit
  `client_id=-1` und Suffix `[Unknown Caller]` angelegt — **keine
  automatische Kundenanlage**.

## Wichtige Einstellungen in HaloPSA

Vor dem ersten echten Call einmal prüfen:

| Wert                         | Wo finden                                                                       |
|------------------------------|---------------------------------------------------------------------------------|
| `HALO_TICKETTYPE_ID`         | Config → Tickets → Ticket Types → numerische ID (z. B. Incident = 1)            |
| `HALO_OUTCOME_PRIVATENOTE_ID`| Config → Tickets → Actions → Outcomes (einen mit `hiddenfromuser=true` wählen)  |
| `HALO_AGENT_ID_SYSTEM`       | Config → Teams & Agents → System-Agent unter dem Actions gepostet werden        |
| Custom Fields                | Falls du die `CF_Caller*`-Felder willst: Config → Custom Fields → auf Ticket-Type anlegen. Fehlende Custom Fields schadet nicht — HaloPSA ignoriert sie. |

## Troubleshooting

- **`HMAC mismatch`** im Workflow: Secret stimmt zwischen ElevenLabs
  Dashboard und `ELEVENLABS_WEBHOOK_SECRET` nicht überein, oder der
  Webhook-Node hat `options.rawBody` nicht aktiv (muss `true` sein).
- **401 von HaloPSA**: OAuth2-Credential in n8n prüfen — *Access Token URL*
  muss `?tenant=<TENANT>` als Query-Parameter enthalten, Grant Type ist
  `Client Credentials`, Scope `all`, *Authentication* auf `Send as Body`.
- **Ticket entsteht, Action nicht**: `HALO_OUTCOME_PRIVATENOTE_ID` ist
  falsch oder der System-Agent darf keine Actions posten.
- **`agent_id` unbekannt bei Update**: `AGENT_ID` in `agent/.env`
  eintragen oder neuen Agent per `npm run create` anlegen.

## Weiterführend

- [ElevenLabs Post-Call Webhooks](https://elevenlabs.io/docs/eleven-agents/workflows/post-call-webhooks)
- [HaloPSA Auth-Guide (Tines)](https://explained.tines.com/en/articles/8385233-halo-psa-itsm-authentication-guide)
- [HaloPSA API-Übersicht](https://haloitsm.com/apidoc/)
