# ---- build stage: full Go toolchain ----
FROM golang:1.26-alpine AS build
WORKDIR /src

# Download modules first so this layer is cached when only code changes.
COPY go.mod go.sum ./
RUN go mod download

COPY . .
# CGO off -> fully static binary that runs on a distroless image.
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api \
 && CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/seed ./cmd/seed

# ---- runtime stage: tiny image, no shell, runs as non-root ----
FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=build /out/api /app/api
COPY --from=build /out/seed /app/seed
ENV TZ=Asia/Dhaka
EXPOSE 8080
USER nonroot:nonroot
ENTRYPOINT ["/app/api"]
