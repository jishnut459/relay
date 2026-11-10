package identity

import (
	"testing"
	"time"
)

func TestRateLimiterRejectsExcessRequestsAndResets(t *testing.T) {
	now := time.Now()
	limiter := NewRateLimiter(2, time.Minute)
	if !limiter.Allow("127.0.0.1", now) || !limiter.Allow("127.0.0.1", now) {
		t.Fatal("expected requests to be allowed")
	}
	if limiter.Allow("127.0.0.1", now) {
		t.Fatal("expected request to be rate limited")
	}
	if !limiter.Allow("127.0.0.1", now.Add(time.Minute)) {
		t.Fatal("expected rate limit window to reset")
	}
}
