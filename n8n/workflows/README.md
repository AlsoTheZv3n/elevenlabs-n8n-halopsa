# Workflow — ElevenLabs Call → HaloPSA Ticket

Accepts an ElevenLabs post-call transcription webhook, verifies the HMAC
signature, extracts structured fields from the transcript with an LLM,
looks the caller up in HaloPSA, opens a ticket and attaches the full
transcript as a private action. If either HaloPSA call fails the transcript
is emailed to a fallback inbox so nothing is lost.

## Node map

```
Webhook (rawBody)
 ├─► Ack 202 (respond early so ElevenLabs doesn't retry)
 └─► Verify HMAC + Parse
      └─► Extract Transcript
           └─► LLM Extract (Anthropic Messages API)
                └─► Parse LLM + Map (priority 1-4 → priority_id)
                     └─► Client Lookup (GET /api/Client?search={email})
                          └─► Resolve Client (email match → id, else -1)
                               └─► Build Ticket Body
                                    └─► Create Ticket (POST /api/Tickets)
                                         ├─(ok)─► Build Action Body
                                         │        └─► Create Action (POST /api/Actions)
                                         │             └─(err)─► Build Fallback Mail ─► Fallback Email
                                         └─(err)─► Build Fallback Mail ─► Fallback Email
```

## Import

1. In n8n: **Workflows → Import from File** → pick
   `call-to-ticket.json`.
2. n8n will flag missing credentials on the affected nodes — expected.
   See the next section.
3. **Activate** the workflow (top right toggle) once credentials are
   in place.

## Credentials to re-link after import

Credential IDs in the JSON are placeholders (`REPLACE_*_CRED_ID`). n8n
does **not** export credential values — you have to recreate them once
per n8n instance. Open each affected node and click the credential
dropdown to attach.

| Node(s)                              | Credential type       | Fields                                                                                                                                                                                                                      |
|--------------------------------------|-----------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **LLM Extract**                      | **Header Auth**       | Name: `x-api-key`  ·  Value: your Anthropic API key                                                                                                                                                                         |
| **Client Lookup**, **Create Ticket**, **Create Action** | **OAuth2 API** | Grant Type: `Client Credentials` · Access Token URL: `{HALO_AUTH_URL}?tenant={HALO_TENANT}` · Client ID / Client Secret: from HaloPSA → Config → Integrations → Halo API Applications · Scope: `all` · Auth: `Send as Body` |
| **Fallback Email**                   | **SMTP**              | Host/Port/User/Pass of any SMTP inbox you own                                                                                                                                                                               |

> All three HaloPSA nodes share the **same** OAuth2 credential — create it once, select it on every HaloPSA request node.

## Environment variables

These are read from n8n via `{{ $env.* }}` — set them on the n8n
container (already wired up in `docker/docker-compose.yml` via the
`docker/.env` file):

| Variable                        | Purpose                                                                                                       |
|---------------------------------|---------------------------------------------------------------------------------------------------------------|
| `ELEVENLABS_WEBHOOK_SECRET`     | Shared secret for the `elevenlabs-signature` HMAC                                                             |
| `HALO_RESOURCE_URL`             | Base URL of your HaloPSA API, e.g. `https://acme.halopsa.com`                                                 |
| `HALO_TICKETTYPE_ID`            | Numeric ticket type id to use (Config → Ticket Types)                                                         |
| `HALO_OUTCOME_PRIVATENOTE_ID`   | Numeric outcome id for private notes (Config → Actions → Outcomes)                                            |
| `HALO_AGENT_ID_SYSTEM`          | Numeric agent id that the automation should post actions as                                                   |
| `FALLBACK_EMAIL`                | Inbox that receives transcripts when ticket creation fails                                                    |

`HALO_AUTH_URL` and `HALO_TENANT` are used **inside the OAuth2 credential
config** (above), not in node expressions.

## ElevenLabs webhook config

1. ElevenLabs dashboard → **Conversational AI → Settings → Post-call
   webhooks**.
2. URL: `https://<your-tunnel-host>/webhook/elevenlabs-postcall`
3. Secret: copy the value of `ELEVENLABS_WEBHOOK_SECRET`.
4. Select **Transcription** as event type.
5. Attach it to the agent created by `agent/create-agent.ts`.

While iterating, use the n8n UI button "Listen for test event" and the
URL `/webhook-test/elevenlabs-postcall` so you can inspect the incoming
data without activating the workflow.

## Test without making a real call

The `tools/` folder ships a helper that signs a fake payload and POSTs
it to the webhook. You can also do it by hand:

```bash
#!/usr/bin/env bash
set -euo pipefail

WEBHOOK_URL="http://localhost:5678/webhook-test/elevenlabs-postcall"
SECRET="${ELEVENLABS_WEBHOOK_SECRET:?set me}"

BODY=$(cat <<'JSON'
{
  "type": "post_call_transcription",
  "event_timestamp": 0,
  "data": {
    "agent_id": "agent_test_123",
    "conversation_id": "conv_test_456",
    "status": "done",
    "metadata": { "start_time_unix_secs": 0, "call_duration_secs": 42 },
    "analysis": {
      "call_successful": "success",
      "transcript_summary": "Kunde kann sich nicht ins VPN einloggen."
    },
    "transcript": [
      { "role": "agent",  "message": "Guten Tag, mein Name ist Halo. Wie kann ich Ihnen helfen?" },
      { "role": "user",   "message": "Hallo, hier Anna Muster von der Firma Beispiel AG. Ich komme seit heute Morgen nicht mehr ins VPN." },
      { "role": "agent",  "message": "Verstehe. Unter welcher E-Mail sind Sie bei uns registriert?" },
      { "role": "user",   "message": "anna.muster at beispiel punkt ag" },
      { "role": "agent",  "message": "Und wie dringend ist das fuer Sie?" },
      { "role": "user",   "message": "Ich kann nicht arbeiten, das ist schon ziemlich dringend." },
      { "role": "agent",  "message": "Alles klar, ich erstelle ein Ticket. Ein Techniker meldet sich per E-Mail." }
    ]
  }
}
JSON
)

TS=$(date +%s)
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$SECRET" -hex | awk '{print $2}')

curl -v -X POST "$WEBHOOK_URL" \
  -H "Content-Type: application/json" \
  -H "elevenlabs-signature: t=${TS},v0=${SIG}" \
  --data-binary "$BODY"
```

If the workflow is in **test** mode click *Listen for test event* first
in the n8n UI, then send the request. For the **production** webhook
path replace `/webhook-test/` with `/webhook/`.

## Portability notes

- No hardcoded credential IDs survive export — after import you relink
  three credentials and set the env vars, nothing else.
- `ELEVENLABS_WEBHOOK_SECRET` is **never** logged or persisted — it
  only lives on `$env` inside the Code node that verifies the signature.
- The HMAC check uses the **raw** webhook body (`options.rawBody: true`
  on the Webhook node) — re-serializing parsed JSON would drop byte-for-byte
  fidelity and fail the signature.
- Transcript content is only retained inside the ticket/action and the
  fallback email. n8n's execution data view is set to `saveDataErrorExecution=all`
  so debugging a failed run shows the transcript. If your n8n instance is
  shared, you may want to change that to `none`.
