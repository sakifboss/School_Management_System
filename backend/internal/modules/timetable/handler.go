package timetable

import (
	"io"
	"mime"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Handler maps HTTP to the timetable service.
type Handler struct {
	svc Service
}

// NewHandler builds the timetable HTTP handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// Routes mounts the timetable endpoints.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	read := auth.RequirePermission(PermRead)
	write := auth.RequirePermission(PermWrite)

	r.Group(func(r chi.Router) {
		r.Use(authn)
		r.Route("/periods", func(r chi.Router) {
			r.With(read).Get("/", h.listPeriods)
			r.With(write).Post("/", h.createPeriod)
			r.With(write).Put("/{id}", h.updatePeriod)
			r.With(write).Delete("/{id}", h.deletePeriod)
		})
		r.Route("/rooms", func(r chi.Router) {
			r.With(read).Get("/", h.listRooms)
			r.With(write).Post("/", h.createRoom)
			r.With(write).Put("/{id}", h.updateRoom)
			r.With(write).Delete("/{id}", h.deleteRoom)
		})
		r.Route("/timetable", func(r chi.Router) {
			r.With(read).Get("/", h.view)
			r.With(read).Get("/pdf", h.pdf)
			r.With(write).Post("/entries", h.createEntry)
			r.With(write).Put("/entries/{id}", h.updateEntry)
			r.With(write).Delete("/entries/{id}", h.deleteEntry)
		})
	})
}

// ---------------------------------------------------------------- periods

func (h *Handler) listPeriods(w http.ResponseWriter, r *http.Request) {
	list, err := h.svc.ListPeriods(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	out := make([]PeriodResponse, len(list))
	for i, p := range list {
		out[i] = toPeriodResponse(p)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"data": out})
}

func (h *Handler) periodInput(w http.ResponseWriter, r *http.Request) (PeriodInput, bool) {
	var req periodRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return PeriodInput{}, false
	}
	in, err := req.input()
	if err != nil {
		httpx.Error(w, r, err)
		return PeriodInput{}, false
	}
	return in, true
}

func (h *Handler) createPeriod(w http.ResponseWriter, r *http.Request) {
	in, ok := h.periodInput(w, r)
	if !ok {
		return
	}
	p, err := h.svc.CreatePeriod(r.Context(), in)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toPeriodResponse(p))
}

func (h *Handler) updatePeriod(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	in, ok := h.periodInput(w, r)
	if !ok {
		return
	}
	p, err := h.svc.UpdatePeriod(r.Context(), id, in)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toPeriodResponse(p))
}

func (h *Handler) deletePeriod(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeletePeriod(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------------------------------------------------------------- rooms

func (h *Handler) listRooms(w http.ResponseWriter, r *http.Request) {
	list, err := h.svc.ListRooms(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	out := make([]RoomResponse, len(list))
	for i, rm := range list {
		out[i] = toRoomResponse(rm)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"data": out})
}

func (h *Handler) createRoom(w http.ResponseWriter, r *http.Request) {
	var req roomRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	rm, err := h.svc.CreateRoom(r.Context(), RoomInput{Name: req.Name, Capacity: req.Capacity})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toRoomResponse(rm))
}

func (h *Handler) updateRoom(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req roomRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	rm, err := h.svc.UpdateRoom(r.Context(), id, RoomInput{Name: req.Name, Capacity: req.Capacity})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toRoomResponse(rm))
}

func (h *Handler) deleteRoom(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteRoom(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------------------------------------------------------------- entries

func (h *Handler) createEntry(w http.ResponseWriter, r *http.Request) {
	var req entryRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	e, err := h.svc.CreateEntry(r.Context(), req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, ToEntryResponse(e))
}

func (h *Handler) updateEntry(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req entryRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	e, err := h.svc.UpdateEntry(r.Context(), id, req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, ToEntryResponse(e))
}

func (h *Handler) deleteEntry(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteEntry(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------------------------------------------------------------- views

// viewFilter reads ?section_id= | staff_id= | room_id= (+ academic_year_id).
func viewFilter(r *http.Request) (ViewFilter, error) {
	bad := map[string]any{}
	get := func(name string) *uuid.UUID {
		v := r.URL.Query().Get(name)
		if v == "" {
			return nil
		}
		id, err := uuid.Parse(v)
		if err != nil {
			bad[name] = "must be a UUID"
			return nil
		}
		return &id
	}
	f := ViewFilter{AcademicYearID: get("academic_year_id"), SectionID: get("section_id"), StaffID: get("staff_id"), RoomID: get("room_id")}
	if len(bad) > 0 {
		return ViewFilter{}, errInvalid(bad)
	}
	return f, nil
}

func (h *Handler) view(w http.ResponseWriter, r *http.Request) {
	f, err := viewFilter(r)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	v, err := h.svc.View(r.Context(), f)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toViewResponse(v))
}

func (h *Handler) pdf(w http.ResponseWriter, r *http.Request) {
	f, err := viewFilter(r)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	name, file, err := h.svc.PDF(r.Context(), f)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	_, _ = io.Copy(w, file)
}
