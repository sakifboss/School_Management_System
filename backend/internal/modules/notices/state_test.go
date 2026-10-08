package notices

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestStateAt(t *testing.T) {
	now := time.Date(2026, 3, 15, 10, 0, 0, 0, time.UTC)
	ptr := func(t time.Time) *time.Time { return &t }
	tests := []struct {
		name      string
		publishAt time.Time
		expiresAt *time.Time
		want      string
	}{
		{"published, no expiry", now.Add(-time.Hour), nil, StateActive},
		{"published exactly now", now, nil, StateActive},
		{"future", now.Add(time.Minute), nil, StateScheduled},
		{"future with expiry", now.Add(time.Hour), ptr(now.Add(2 * time.Hour)), StateScheduled},
		{"expires later", now.Add(-time.Hour), ptr(now.Add(time.Hour)), StateActive},
		{"expired exactly now", now.Add(-time.Hour), ptr(now), StateExpired},
		{"expired", now.Add(-48 * time.Hour), ptr(now.Add(-24 * time.Hour)), StateExpired},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, stateAt(tt.publishAt, tt.expiresAt, now))
		})
	}
}

func TestCleanFileName(t *testing.T) {
	assert.Equal(t, "routine.pdf", cleanFileName(`C:\Users\x\routine.PDF`, ".pdf"))
	assert.Equal(t, "a_b.png", cleanFileName("a:b.png", ".png"))
	assert.Equal(t, "attachment.jpg", cleanFileName("", ".jpg"))
	assert.Equal(t, "ছুটির নোটিশ.pdf", cleanFileName("../ছুটির নোটিশ.pdf", ".pdf"))
}
