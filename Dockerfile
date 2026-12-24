FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS frontend-dependencies
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM frontend-dependencies AS web
COPY web/index.html web/tsconfig.json web/vite.config.ts ./
COPY web/src/ ./src/
COPY web/public/ ./public/
RUN npm run build

FROM golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e AS dependencies
WORKDIR /src
ENV CGO_ENABLED=1
COPY go.mod go.sum ./
RUN go mod download && go mod verify

FROM dependencies AS build
COPY *.go schema.sql ./
COPY docs/design.md ./docs/
COPY cmd/ ./cmd/
COPY --from=web /src/web/dist ./web/dist
RUN --mount=type=cache,target=/root/.cache/go-build go build -trimpath -tags production -ldflags="-s -w" -o /out/forma . \
 && go build -trimpath -ldflags="-s -w" -o /out/forma-admin ./cmd/forma-admin

FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c
RUN install -d -o 65532 -g 65532 -m 0700 /data
COPY --from=build /out/ /app/
WORKDIR /app
USER 65532:65532
ENV FORMA_ADDR=0.0.0.0:7821 FORMA_DB=/data/forma.db
EXPOSE 7821
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["/app/forma-admin","health"]
ENTRYPOINT ["/app/forma"]
