# syntax=docker/dockerfile:1
#
# Self-hosted CPA token-leaderboard Slack reporter.
# Config is supplied entirely via environment variables (see .env.example).

FROM denoland/deno:2.9.4
WORKDIR /app

# No external runtime dependencies (only local modules), so just copy sources.
COPY deno.json main.ts ./
COPY src/ ./src/

# Fail the image build early if the app does not type-check.
RUN deno check main.ts

# The denoland/deno image ships a non-root `deno` user.
USER deno

ENTRYPOINT ["deno"]
CMD ["run", "--allow-env", "--allow-net", "main.ts"]
