package events

import (
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Handler maps HTTP to the events service.
type Handler struct {
	svc Service
}

// NewHandler builds the events HTTP handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// Routes mounts the events endpoints.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	read := auth.RequirePermission(PermRead)
	write := auth.RequirePermission(PermWrite)

	r.Group(func(r chi.Router) {
		r.Use(authn)
		r.Route("/events", func(r chi.Router) {
			r.With(read).Get("/", h.list)
			r.With(write).Post("/", h.create)
			r.With(read).Get("/upcoming", h.upcoming)
			r.With(read).Get("/{id}", h.get)
			r.With(write).Put("/{id}", h.update)
			r.With(write).Delete("/{id}", h.remove)
		})
	})
}

// list: GET /events?from=YYYY-MM-DD&to=YYYY-MM-DD[&category=]. Not paged:
// a calendar shows every event of the range at once (at most MaxListed).
func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := ListFilter{Category: q.Get("category")}
	d := map[string]any{}
	for name, dst := range map[string]*time.Time{"from": &f.From, "to": &f.To} {
		if v := q.Get(name); v != "" {
			t, err := time.Parse(time.DateOnly, v)
			if err != nil {
				d[name] = "must be a date like 2026-03-01"
				continue
			}
			*dst = t
		}
	}
	if len(d) > 0 {
		httpx.Error(w, r, errInvalid(d))
		return
	}
	list, err := h.svc.ListEvents(r.Context(), f)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"data": ToResponses(list)})
}

// upcoming: GET /events/upcoming[?limit=5], today's and later events.
func (h *Handler) upcoming(w http.ResponseWriter, r *http.Request) {
	limit := 5
	if v := r.URL.Query().Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 50 {
			httpx.Error(w, r, errInvalid(map[string]any{"limit": "must be a number from 1 to 50"}))
			return
		}
		limit = n
	}
	list, err := h.svc.Upcoming(r.Context(), limit)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"data": ToResponses(list)})
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	in, ok := decodeInput(w, r)
	if !ok {
		return
	}
	e, err := h.svc.CreateEvent(r.Context(), in)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, ToResponse(e))
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	e, err := h.svc.GetEvent(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, ToResponse(e))
}

func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	in, ok := decodeInput(w, r)
	if !ok {
		return
	}
	e, err := h.svc.UpdateEvent(r.Context(), id, in)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, ToResponse(e))
}

func (h *Handler) remove(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteEvent(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// decodeInput reads and converts the request body; on failure it has
// already written the error response.
func decodeInput(w http.ResponseWriter, r *http.Request) (Input, bool) {
	var req eventRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return Input{}, false
	}
	in, err := req.input()
	if err != nil {
		httpx.Error(w, r, err)
		return Input{}, false
	}
	return in, true
}
