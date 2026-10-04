// Package api exposes the OpenAPI contract so the server can serve it.
package api

import _ "embed"

// OpenAPISpec is openapi.yaml baked into the binary at build time.
// The embed directive can only reach files in this directory or below,
// which is why this tiny package lives next to the spec.
//
//go:embed openapi.yaml
var OpenAPISpec []byte
