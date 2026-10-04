# Works with GNU make on Linux/macOS/CI and with mingw32-make on Windows.
# Recipes are single commands on purpose so they run in sh and cmd alike.

-include .env
export

MIGRATIONS_DIR := migrations

.PHONY: help run dev build test test-short test-race lint fmt sqlc migrate-up migrate-down migrate-create seed tidy

help: ## List targets
	@echo "run dev build test test-short lint fmt sqlc migrate-up migrate-down migrate-create name=x seed tidy"

run: ## Run the API
	go run ./cmd/api

dev: ## Run the API with live reload (air)
	air -c .air.toml

build: ## Build the API binary into bin/
	go build -o bin/api ./cmd/api

test: ## All tests, including testcontainers integration tests (needs Docker)
	go test -count=1 ./...

test-short: ## Unit tests only (no Docker)
	go test -short ./...

test-race: ## All tests with the race detector (needs cgo; used in CI)
	go test -race -count=1 ./...

lint: ## golangci-lint
	golangci-lint run ./...

fmt: ## Format code
	golangci-lint fmt ./...

sqlc: ## Generate Go code from SQL queries
	sqlc generate

migrate-up: ## Apply all migrations
	migrate -path $(MIGRATIONS_DIR) -database "$(DATABASE_URL)" up

migrate-down: ## Roll back the last migration
	migrate -path $(MIGRATIONS_DIR) -database "$(DATABASE_URL)" down 1

migrate-create: ## New migration: make migrate-create name=create_students
	migrate create -ext sql -dir $(MIGRATIONS_DIR) -seq $(name)

seed: ## Load demo data
	go run ./cmd/seed

tidy:
	go mod tidy
