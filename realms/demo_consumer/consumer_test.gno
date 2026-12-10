package demo_consumer

import (
	"strings"
	"testing"

	"gno.land/r/nym-realmscope001/realmscope/registry"
)

func assertPanics(t *testing.T, label string, fn func()) {
	t.Helper()
	defer func() {
		if r := recover(); r == nil {
			t.Fatalf("expected panic for %s, but did not panic", label)
		}
	}()
	fn()
}

func TestCrossRealmCircuitBreakerAndRender(cur realm, t *testing.T) {
	alice := testing.NewUserRealm(address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"))
	testing.SetRealm(alice)

	// Unaudited target must be blocked
	blocked := VerifyDependencyGuard("gno.land/r/demo/unaudited", 70)
	if !strings.HasPrefix(blocked, "BLOCKED:") {
		t.Fatalf("expected BLOCKED for unaudited realm, got: %s", blocked)
	}

	assertPanics(t, "unaudited circuit breaker", func() {
		ExecuteGuardedAction(cross(cur), "gno.land/r/demo/unaudited", 70)
	})

	// Submit real audit to registry
	registry.SubmitAudit(cross(cur), "gno.land/r/sys/users", "7295cf4e4e594a8d", 78, 0, 7, 15, 91, "Onyx system users")

	// Score 78 passes minScore 70, fails minScore 90
	okMsg := VerifyDependencyGuard("gno.land/r/sys/users", 70)
	if !strings.HasPrefix(okMsg, "APPROVED:") {
		t.Fatalf("expected APPROVED for score 78 >= 70, got: %s", okMsg)
	}
	lowMsg := VerifyDependencyGuard("gno.land/r/sys/users", 90)
	if !strings.HasPrefix(lowMsg, "BLOCKED:") {
		t.Fatalf("expected BLOCKED for score 78 < 90, got: %s", lowMsg)
	}

	assertPanics(t, "below minScore circuit breaker", func() {
		ExecuteGuardedAction(cross(cur), "gno.land/r/sys/users", 90)
	})

	execRes := ExecuteGuardedAction(cross(cur), "gno.land/r/sys/users", 70)
	if !strings.Contains(execRes, "EXECUTED #1") || GetExecutionCount() != 1 {
		t.Fatalf("unexpected guarded execution result: %s (count=%d)", execRes, GetExecutionCount())
	}

	rendered := Render("")
	if !strings.Contains(rendered, "RealmScope Live Cross-Realm Consumer Demo") || !strings.Contains(rendered, "GRADE C") {
		t.Fatalf("unexpected cross-realm render output: %s", rendered)
	}
}
