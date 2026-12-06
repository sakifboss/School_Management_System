package activity

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Handler maps HTTP to the activity service.
type Handler struct {
	svc Service
}

// NewHandler builds the activity HTTP handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// Routes mounts GET /activity.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	r.Group(func(r chi.Router) {
		r.Use(authn)
		r.With(auth.RequirePermission(PermRead)).Get("/activity", h.list)
	})
}

// list: GET /activity?entity=&page=&page_size=, newest first.
func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	p := httpx.ParsePage(r)
	items, total, err := h.svc.List(r.Context(), Filter{Entity: r.URL.Query().Get("entity")}, p)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, httpx.NewList(ToResponses(items), p, total))
}

// ItemResponse is the JSON form of an activity item (exported for the
// dashboard).
type ItemResponse struct {
	ID        uuid.UUID      `json:"id"`
	Action    string         `json:"action"`
	Entity    string         `json:"entity"`
	EntityID  *uuid.UUID     `json:"entity_id"`
	Actor     *actorRef      `json:"actor"` // null = the system
	Details   map[string]any `json:"details"`
	CreatedAt time.Time      `json:"created_at"`
}

type actorRef struct {
	ID       uuid.UUID `json:"id"`
	FullName string    `json:"full_name"`
}

// ToResponses maps items to their JSON form.
func ToResponses(items []Item) []ItemResponse {
	out := make([]ItemResponse, len(items))
	for i, it := range items {
		out[i] = ItemResponse{
			ID: it.ID, Action: it.Action, Entity: it.Entity, EntityID: it.EntityID, Details: it.Details, CreatedAt: it.CreatedAt,
		}
		if it.ActorID != nil {
			out[i].Actor = &actorRef{ID: *it.ActorID, FullName: it.ActorName}
		}
		if out[i].Details == nil {
			out[i].Details = map[string]any{}
		}
	}
	return out
}
