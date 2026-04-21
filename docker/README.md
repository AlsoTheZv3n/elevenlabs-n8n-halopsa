# Local n8n stack

Runs n8n + a Cloudflare Tunnel sidecar so ElevenLabs can reach the webhook
without you exposing your laptop directly.

## Setup

```bash
cd docker
cp .env.example .env
# edit .env — see comments inline
docker compose up -d
```

Open http://localhost:5678 and log in with `N8N_BASIC_AUTH_USER` /
`N8N_BASIC_AUTH_PASSWORD`.

## Cloudflare Tunnel

1. Cloudflare dashboard → **Zero Trust** → **Networks** → **Tunnels** →
   **Create a tunnel** → **Cloudflared**.
2. Pick the **Docker** install method, copy the token from the displayed
   command (the long `eyJ…` string), paste into `CLOUDFLARE_TUNNEL_TOKEN`.
3. In the tunnel’s **Public Hostname** tab add a hostname (e.g.
   `n8n.yourdomain.com`) and point its **Service** at `http://n8n:5678`.
4. Set `WEBHOOK_URL=https://n8n.yourdomain.com/` in `.env` and
   `docker compose up -d --force-recreate` so n8n picks up the new URL.

The webhook the ElevenLabs agent calls is then:

```
https://n8n.yourdomain.com/webhook/elevenlabs-postcall
```

(or `/webhook-test/elevenlabs-postcall` while the workflow is in test mode)

## Ngrok alternative

If you’d rather use ngrok, drop the `cloudflared` service and run
`ngrok http 5678` on the host; set `WEBHOOK_URL` to the ngrok URL.

## Housekeeping

```bash
docker compose logs -f n8n
docker compose down            # stop, keep the volume
docker compose down -v         # stop + wipe the n8n workflows volume (!)
```
