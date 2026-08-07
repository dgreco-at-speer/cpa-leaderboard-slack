# cpa-leaderboard-slack

A self-hosted Slack reporter that reports the **top token consumers** from a
[CPA-Manager-Plus](https://github.com/seakee/CPA-Manager-Plus) instance as a **one-shot job** — with
each consumer's estimated **electricity and water** footprint.

Each run queries your CPAMP Manager Server for usage over the preceding look-back window, ranks
**API keys by total tokens**, resolves each key's friendly name, and posts a Block Kit message to
Slack. It exits when done (0 on success, 1 on failure) — drive it from **cron**, a systemd timer, or
a scheduled container run.

## Example output

```
🏆 Token Leaderboard

Top 3 by tokens across API key usage over the last 7d
Jul 31, 4:14 PM UTC → Aug 7, 4:14 PM UTC
─────────────────────────────────────────
🥇 Alice
1.7B tokens  ·  ⚡ ≈3.41 MWh  ·  💧 ≈6.81 m³

🥈 Bob
1.02B tokens  ·  ⚡ ≈2.04 MWh  ·  💧 ≈4.08 m³

🥉 Carol
9.94M tokens  ·  ⚡ ≈20 kWh  ·  💧 ≈40 L
─────────────────────────────────────────
Total: 2.73B tokens · ⚡ ≈5.46 MWh · 💧 ≈10.93 m³ · source: https://cpa.example · generated Aug 7, 4:14 PM UTC
```

## Configuration

Everything is per-install via environment variables (or a `.env` file — see `.env.example`):

| Variable                  | Required       | Default   | Description                                             |
| ------------------------- | -------------- | --------- | ------------------------------------------------------- |
| `CPA_BASE_URL`            | yes            |           | Manager Server base URL (e.g. `http://host:18317`)      |
| `CPA_MANAGEMENT_KEY`      | yes            |           | CPAMP admin key you log into `management.html` with     |
| `REPORT_INTERVAL`         | yes            |           | Look-back window: `1h`, `6h`, `7d`, `2h15m`, or seconds |
| `SLACK_BOT_TOKEN`         | one of         |           | `xoxb-...` bot token                                    |
| `SLACK_CHANNEL`           | with bot token |           | Channel ID or `#name`                                   |
| `SLACK_WEBHOOK_URL`       | or webhook     |           | Incoming webhook URL                                    |
| `LEADERBOARD_BY`          | no             | `api_key` | `api_key` \| `model` \| `account`                       |
| `LEADERBOARD_SIZE`        | no             | `3`       | Entries to report (1..20)                               |
| `IMPACT_KWH_PER_M_TOKENS` | no             | `2`       | kWh of electricity per 1M tokens                        |
| `IMPACT_L_WATER_PER_KWH`  | no             | `2`       | Liters of water per kWh                                 |

### Slack setup (bot token)

1. Create a private app at <https://api.slack.com/apps> → **From scratch**.
2. **OAuth & Permissions** → add Bot Token Scopes: `chat:write` (add `chat:write.public` for public
   channels, `groups:write` for private).
3. **Install to Workspace** → copy the **xoxb-** token.
4. Invite the bot to the target channel: `/invite @your-bot`.

Prefer webhooks? Set `SLACK_WEBHOOK_URL` instead (channel is bound to the hook).

## Run

The app is **one-shot**: each invocation fetches the past `REPORT_INTERVAL` and posts, then exits.
Schedule it with cron (or a systemd timer / scheduled Docker run).

### Nix / Deno

```bash
nix develop                 # provides Deno + tooling (dangreco/flakes#deno)
cp .env.example .env        # fill in
deno task start             # one report, then exit
```

Example crontab (every 30 minutes, reporting the preceding 30 minutes):

```
*/30 * * * * cd /path/to/cpa-leaderboard-slack && deno task start >> /var/log/cpa-leaderboard.log 2>&1
```

### Docker

A prebuilt image is published to the GitHub Container Registry on every push to `main` and on `v*`
release tags:

```bash
docker run --rm \
  -e CPA_BASE_URL=http://host:18317 \
  -e CPA_MANAGEMENT_KEY=cpamp_... \
  -e REPORT_INTERVAL=1h \
  -e SLACK_BOT_TOKEN=xoxb-... \
  -e SLACK_CHANNEL=#token-leaderboard \
  ghcr.io/<owner>/cpa-leaderboard-slack:latest
```

The container exits after posting, so a `docker run` is itself one-shot. Example crontab:

```
0 * * * * docker run --rm -e CPA_BASE_URL=... -e CPA_MANAGEMENT_KEY=... -e REPORT_INTERVAL=1h \
  -e SLACK_BOT_TOKEN=... -e SLACK_CHANNEL=... ghcr.io/<owner>/cpa-leaderboard-slack:latest
```

## Environmental-impact estimates

The ⚡ electricity and 💧 water figures are **approximate, order-of-magnitude** averages for
frontier-model inference; real values vary by model, provider, and region. Defaults and sources:

- **Electricity** ~2 kWh per 1M tokens — within the ~1.0–2.5 Wh/token range from Jegham et al. 2025,
  _"How Hungry is AI?"_ ([arXiv:2505.09598](https://arxiv.org/abs/2505.09598)).
- **Water** ~2 L per kWh (on-site + off-site) — consistent with the
  [EcoLogits](https://ecologits.ai/latest/methodology/llm_inference/) WCF model and the
  [OECD](https://oecd.ai/en/wonk/how-much-water-does-ai-consume) 1.8–12 L/kWh range.

Tune both via `IMPACT_KWH_PER_M_TOKENS` / `IMPACT_L_WATER_PER_KWH`.

## How it works

- Queries `POST /v0/management/monitoring/analytics` (`Authorization: Bearer
  <management key>`)
  for the preceding interval.
- Resolves API-key friendly names from `/v0/management/api-key-aliases`.
- Posts Block Kit via `chat.postMessage` (bot token) or an incoming webhook.

## Develop

```bash
nix develop
task check   # deno lint + format + YAML lint
task test    # deno test
```
