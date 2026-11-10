package identity

import (
	"sync"
	"time"
)

type RateLimiter struct {
	mu      sync.Mutex
	limit   int
	window  time.Duration
	entries map[string]entry
}

type entry struct {
	count   int
	expires time.Time
}

func NewRateLimiter(limit int, window time.Duration) *RateLimiter {
	return &RateLimiter{limit: limit, window: window, entries: make(map[string]entry)}
}

func (r *RateLimiter) Allow(key string, now time.Time) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	current := r.entries[key]
	if current.expires.Before(now) {
		current = entry{expires: now.Add(r.window)}
	}
	if current.count >= r.limit {
		return false
	}
	current.count++
	r.entries[key] = current
	return true
}
