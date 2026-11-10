package api

import "testing"

func TestNormalizePageLimit(t *testing.T) {
	for _, tc := range []struct{ in, want int }{{0, DefaultPageLimit}, {-1, DefaultPageLimit}, {1, 1}, {101, MaxPageLimit}} {
		if got := NormalizePageLimit(tc.in); got != tc.want {
			t.Errorf("NormalizePageLimit(%d) = %d, want %d", tc.in, got, tc.want)
		}
	}
}
