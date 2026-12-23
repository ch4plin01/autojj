# AutoJJ Home Server Deployment

## Active LAN stack

The default Compose deployment uses the frontend's current working API contract:

- Next.js web: `http://192.168.18.3:3000`
- Rust API: `http://192.168.18.3:5001`
- PostgreSQL: internal-only on the Docker Compose network (no host port published, avoiding host port 5432 conflicts)
- Uploaded media and rendered MP4 files: persistent Docker volume `autojj_data`
- PostgreSQL state: persistent Docker volume `autojj_postgres_data`
- FFmpeg and ffprobe: installed in the Rust API image

The browser talks directly to the Rust API via `NEXT_PUBLIC_API_URL`, and `/api/*` requests hitting Next.js are also rewritten to `rust-api` via `RUST_API_URL`. Its CORS allow-list is restricted to the AutoJJ web origin. The Rust API uses local persistent storage; MinIO is not enabled in this active path because the current Rust render pipeline reads media from its local data directory.

The first deployment is LAN-only HTTP. Do not configure router port forwarding until TLS, external authentication hardening, and operational backups have been reviewed.

## Experimental legacy services

Redis, MinIO, ASP.NET API, and Python worker are retained under the `experimental-dotnet-worker` profile. They are not started by the default deployment. Their database schema, Hangfire processor implementation, and end-to-end API contract need separate integration work before enabling this profile.

## Operations

```bash
docker compose -p autojj --env-file .env ps
docker compose -p autojj --env-file .env logs --tail=100 web rust-api
docker compose -p autojj --env-file .env restart web rust-api
```

Never run `down -v` on a deployment containing user media or project data.
