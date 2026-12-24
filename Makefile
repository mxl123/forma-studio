.PHONY: build web binaries rooms test run bench
build: web binaries

web:
	cd web && npm ci --no-fund --no-audit && npm run build

binaries: | web/dist/index.html
	mkdir -p bin
	CGO_ENABLED=1 go build -tags production -trimpath -ldflags="-s -w" -o bin/forma .
	CGO_ENABLED=1 go build -trimpath -ldflags="-s -w" -o bin/forma-admin ./cmd/forma-admin

rooms:
	mkdir -p bin
	CGO_ENABLED=1 go build -trimpath -ldflags="-s -w" -o bin/rooms ./cmd/rooms

web/dist/index.html:
	@test -f $@ || $(MAKE) web

test:
	go mod verify
	go vet ./...
	go test -race ./...
	cd web && npm test

bench:
	go test -run '^$$' -bench BenchmarkAPIProject -benchmem -benchtime=2s -count=3

run: build
	./bin/forma
