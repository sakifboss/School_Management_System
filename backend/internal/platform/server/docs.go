package server

import (
	"net/http"

	"github.com/sakifboss/School_Management_System/backend/api"
)

// swaggerHTML loads Swagger UI from a CDN and points it at our spec.
// Only mounted when APP_ENV=dev.
const swaggerHTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>School Management API</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({ url: "/docs/openapi.yaml", dom_id: "#swagger-ui", withCredentials: true });
  </script>
</body>
</html>`

func docsPage(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write([]byte(swaggerHTML))
}

func docsSpec(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/yaml")
	_, _ = w.Write(api.OpenAPISpec)
}
