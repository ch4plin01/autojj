# AutoJJ

Open-source, self-hosted beat-synced short-form video editor and FFmpeg render orchestrator.

## Architecture

- **`apps/web`** — Next.js, TypeScript, and Tailwind CSS editor featuring an interactive timeline, waveform viewer, audio trim modal, clip inspector, template panel, and export modal.
- **`apps/rust-api`** — Rust / Axum Core API with pure-Rust DSP beat analysis (`rustfft` + `symphonia` with FFmpeg fallback), JWT/Argon2 authentication, PostgreSQL (`sqlx`) or local atomic JSON dev storage, and concurrent FFmpeg/ffprobe video rendering.
- **`docker-compose.yml` & `DEPLOYMENT.md`** — Self-hosted Docker Compose stack running `postgres`, `rust-api`, and `web`. Legacy services (Redis, MinIO, ASP.NET API, Python worker) are isolated under the optional `experimental-dotnet-worker` profile.

## Quick Start

### Docker Compose (Self-Hosted)

```bash
cp .env.example .env
# Edit .env and fill required secrets (POSTGRES_PASSWORD, JWT_SECRET, AUTOJJ_BIND_IP, etc.)
docker compose -p autojj --env-file .env up -d --build
```

See [DEPLOYMENT.md](DEPLOYMENT.md) for active LAN stack details and operational commands.

### Local Development & Tests

```bash
# Web app (Next.js)
pnpm dev
pnpm test

# Rust Core API (Axum + DSP + FFmpeg orchestrator)
pnpm dev:rust
pnpm test:rust
```

Requires Node.js >= 20, pnpm >= 9, Rust toolchain, and FFmpeg/ffprobe installed locally.

## License

Licensed under the [MIT License](LICENSE).
