FROM rust:1-bookworm AS builder
WORKDIR /src
ENV CARGO_BUILD_JOBS=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY apps/rust-api/Cargo.toml apps/rust-api/Cargo.lock ./
COPY apps/rust-api/src ./src
COPY apps/rust-api/tests ./tests
COPY apps/api/src/AutoJJ.API/Data/templates.json /api/src/AutoJJ.API/Data/templates.json

RUN cargo test --locked --jobs 1
RUN cargo build --release --locked --jobs 1

FROM debian:bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 autojj \
    && useradd --system --uid 10001 --gid autojj --home-dir /app --no-create-home autojj \
    && mkdir -p /app /data \
    && chown -R autojj:autojj /app /data

COPY --from=builder /src/target/release/autojj-rust-api /usr/local/bin/autojj-rust-api

ENV HOST=0.0.0.0
ENV PORT=5000
ENV DATA_DIR=/data
ENV FFMPEG_BIN=ffmpeg
ENV FFPROBE_BIN=ffprobe

WORKDIR /app
USER autojj
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=8s --start-period=30s --retries=3 \
    CMD curl -fsS http://127.0.0.1:5000/health >/dev/null && ffmpeg -version >/dev/null 2>&1 && ffprobe -version >/dev/null 2>&1 || exit 1
CMD ["/usr/local/bin/autojj-rust-api"]
