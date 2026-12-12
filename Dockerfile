# syntax=docker/dockerfile:1
# Sesuai TSD bagian 24.5. Untuk release, isi kedua ARG dengan referensi exact tag@sha256:digest.
ARG BUN_BUILD_IMAGE=oven/bun:1.1.42
ARG APP_RUNTIME_IMAGE=gcr.io/distroless/cc-debian13:nonroot

FROM ${BUN_BUILD_IMAGE} AS build
WORKDIR /src
COPY package.json bun.lockb ./
RUN bun install --frozen-lockfile
COPY tsconfig.json openapi.yaml ./
COPY src ./src
COPY tests ./tests
COPY http ./http
RUN bun run typecheck
RUN bun test

ARG TARGETARCH
RUN mkdir -p /out
RUN case "$TARGETARCH" in \
      amd64) target=bun-linux-x64 ;; \
      arm64) target=bun-linux-arm64 ;; \
      *) echo "Unsupported target architecture" >&2; exit 1 ;; \
    esac; \
    bun build ./src/main.ts --compile --target="$target" --minify --env=disable --outfile /out/nyahlembur

RUN mkdir -p /runtime-data/db /runtime-data/uploads /runtime-data/media /runtime-backups

FROM ${APP_RUNTIME_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3001 \
    BUSINESS_TIMEZONE=Asia/Jakarta \
    DATABASE_PATH=/var/lib/nyahlembur/db/nyahlembur.sqlite \
    UPLOAD_DIR=/var/lib/nyahlembur/uploads \
    MEDIA_DIR=/var/lib/nyahlembur/media \
    BACKUP_DIR=/backups

COPY --from=build --chown=65532:65532 --chmod=0555 /out/nyahlembur /app/nyahlembur
COPY --from=build --chown=65532:65532 /runtime-data/ /var/lib/nyahlembur/
COPY --from=build --chown=65532:65532 /runtime-backups/ /backups/
USER 65532:65532
EXPOSE 3001
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD ["/app/nyahlembur", "healthcheck"]
ENTRYPOINT ["/app/nyahlembur"]
CMD ["serve"]
