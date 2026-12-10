package registry

import (
	"strings"
	"testing"
)

func resetStateForTest() {
	for auditsByID.Size() > 0 {
		auditsByID.Iterate("", "", func(k string, _ any) bool {
			auditsByID.Remove(k)
			return true
		})
	}
	for latestByPkg.Size() > 0 {
		latestByPkg.Iterate("", "", func(k string, _ any) bool {
			latestByPkg.Remove(k)
			return true
		})
	}
	for pkgHistory.Size() > 0 {
		pkgHistory.Iterate("", "", func(k string, _ any) bool {
			pkgHistory.Remove(k)
			return true
		})
	}
	for voteTracker.Size() > 0 {
		voteTracker.Iterate("", "", func(k string, _ any) bool {
			voteTracker.Remove(k)
			return true
		})
	}
	nextAuditID = 0
	sumScores = 0
	sumBlasts = 0
	sumEndorses = 0
	sumDisputes = 0
}

func assertPanics(t *testing.T, label string, fn func()) {
	t.Helper()
	defer func() {
		if r := recover(); r == nil {
			t.Fatalf("expected panic for %s, but did not panic", label)
		}
	}()
	fn()
}

func TestComputeGradeAndBlastTier(t *testing.T) {
	if g := ComputeGrade(95, 0); g != "A" {
		t.Fatalf("expected A, got %s", g)
	}
	if g := ComputeGrade(95, 1); g != "B" {
		t.Fatalf("expected B when highCount=1, got %s", g)
	}
	if g := ComputeGrade(72, 2); g != "C" {
		t.Fatalf("expected C, got %s", g)
	}
	if g := ComputeGrade(55, 1); g != "D" {
		t.Fatalf("expected D, got %s", g)
	}
	if g := ComputeGrade(30, 3); g != "F" {
		t.Fatalf("expected F, got %s", g)
	}

	if b := ComputeBlastTier(10); b != "LOW" {
		t.Fatalf("expected LOW, got %s", b)
	}
	if b := ComputeBlastTier(35); b != "MEDIUM" {
		t.Fatalf("expected MEDIUM, got %s", b)
	}
	if b := ComputeBlastTier(60); b != "HIGH" {
		t.Fatalf("expected HIGH, got %s", b)
	}
	if b := ComputeBlastTier(85); b != "CRITICAL" {
		t.Fatalf("expected CRITICAL, got %s", b)
	}
}

func TestSubmitAndQueryAudit(cur realm, t *testing.T) {
	resetStateForTest()
	alice := testing.NewUserRealm(address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"))
	testing.SetRealm(alice)

	id := SubmitAudit(cross(cur), "gno.land/r/sys/users", "abcdef0123456789", 96, 0, 1, 8, 62, "Clean Onyx system realm")
	if id != 1 {
		t.Fatalf("expected id=1, got %d", id)
	}

	rec, ok := GetAudit(1)
	if !ok {
		t.Fatalf("expected audit 1 to exist")
	}
	if rec.Grade != "A" || rec.Score != 96 || rec.BlastTier != "HIGH" || rec.DepCount != 8 {
		t.Fatalf("unexpected audit record: %+v", rec)
	}

	latest, ok := GetLatestAuditForPkg("gno.land/r/sys/users")
	if !ok || latest.ID != 1 {
		t.Fatalf("expected latest audit ID 1")
	}

	stats := GetStats()
	if stats.TotalAudits != 1 || stats.UniqueRealms != 1 || stats.AverageScore != 96 || stats.AverageBlastScore != 62 {
		t.Fatalf("unexpected stats: %+v", stats)
	}
}

func TestValidationGuards(cur realm, t *testing.T) {
	resetStateForTest()
	alice := testing.NewUserRealm(address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"))
	testing.SetRealm(alice)

	assertPanics(t, "empty pkg", func() {
		SubmitAudit(cross(cur), "", "abcdef012345", 90, 0, 0, 2, 10, "ok")
	})
	assertPanics(t, "bad pkg prefix", func() {
		SubmitAudit(cross(cur), "github.com/foo/bar", "abcdef012345", 90, 0, 0, 2, 10, "ok")
	})
	assertPanics(t, "short hash", func() {
		SubmitAudit(cross(cur), "gno.land/r/demo/x", "abc", 90, 0, 0, 2, 10, "ok")
	})
	assertPanics(t, "non-hex hash", func() {
		SubmitAudit(cross(cur), "gno.land/r/demo/x", "zzzzzzzzzzzz", 90, 0, 0, 2, 10, "ok")
	})
	assertPanics(t, "score > 100", func() {
		SubmitAudit(cross(cur), "gno.land/r/demo/x", "abcdef012345", 101, 0, 0, 2, 10, "ok")
	})
	assertPanics(t, "blastScore > 100", func() {
		SubmitAudit(cross(cur), "gno.land/r/demo/x", "abcdef012345", 90, 0, 0, 2, 101, "ok")
	})
	assertPanics(t, "negative depCount", func() {
		SubmitAudit(cross(cur), "gno.land/r/demo/x", "abcdef012345", 80, 0, 0, -1, 10, "ok")
	})
}

func TestEndorseAndDisputeConsensus(cur realm, t *testing.T) {
	resetStateForTest()
	alice := testing.NewUserRealm(address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"))
	bob := testing.NewUserRealm(address("g1us8428u2a5satrlxzagqqa5m6vmuze025anjlj"))
	carol := testing.NewUserRealm(address("g125em6lhxaa6znwumh64nftvcx6224n56k47q8n"))

	testing.SetRealm(alice)
	id := SubmitAudit(cross(cur), "gno.land/r/demo/vault", "1234567890abcdef", 88, 0, 2, 5, 40, "Minor pagination warning")

	assertPanics(t, "self endorse", func() {
		EndorseAudit(cross(cur), id)
	})

	testing.SetRealm(bob)
	if count := EndorseAudit(cross(cur), id); count != 1 {
		t.Fatalf("expected 1 endorsement, got %d", count)
	}
	assertPanics(t, "duplicate vote", func() {
		EndorseAudit(cross(cur), id)
	})

	testing.SetRealm(carol)
	assertPanics(t, "empty dispute reason", func() {
		DisputeAudit(cross(cur), id, "   ")
	})
	if count := DisputeAudit(cross(cur), id, "Missed RS-006 SendCoins guard"); count != 1 {
		t.Fatalf("expected 1 dispute, got %d", count)
	}

	stats := GetStats()
	if stats.TotalEndorsements != 1 || stats.TotalDisputes != 1 {
		t.Fatalf("unexpected consensus stats: %+v", stats)
	}
}

func TestEmbeddableBadgesAndRender(cur realm, t *testing.T) {
	resetStateForTest()

	unAudited := RenderBadgeSVG("gno.land/r/demo/unknown")
	if !strings.Contains(unAudited, "<svg") || !strings.Contains(unAudited, "UNAUDITED") {
		t.Fatalf("expected UNAUDITED svg badge, got: %s", unAudited)
	}
	unAuditedCard := RenderBadgeCard("gno.land/r/demo/unknown")
	if !strings.Contains(unAuditedCard, "UNAUDITED") {
		t.Fatalf("expected UNAUDITED card, got: %s", unAuditedCard)
	}

	alice := testing.NewUserRealm(address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"))
	testing.SetRealm(alice)

	SubmitAudit(cross(cur), "gno.land/r/demo/one", "11111111aaaa", 92, 0, 1, 4, 20, "First")
	SubmitAudit(cross(cur), "gno.land/r/demo/two", "22222222bbbb", 75, 1, 1, 9, 78, "Second")
	SubmitAudit(cross(cur), "gno.land/r/demo/one", "33333333cccc", 99, 0, 0, 4, 15, "Upgraded")

	badge := RenderBadgeSVG("gno.land/r/demo/one")
	if !strings.Contains(badge, "GRADE A") || !strings.Contains(badge, "99/100") || !strings.Contains(badge, "blast:LOW") {
		t.Fatalf("unexpected audited SVG badge: %s", badge)
	}

	card := RenderBadgeCard("gno.land/r/demo/one")
	if !strings.Contains(card, "GRADE A") || !strings.Contains(card, "99/100") {
		t.Fatalf("unexpected audited Markdown shield card: %s", card)
	}

	page := ListAudits(0, 2)
	if len(page) != 2 || page[0].ID != 3 || page[1].ID != 2 {
		t.Fatalf("expected newest-first IDs [3,2], got %+v", page)
	}

	home := Render("")
	if !strings.Contains(home, "RealmScope") || !strings.Contains(home, "Blast Radius") {
		t.Fatalf("unexpected home render: %s", home)
	}

	detail := Render("audit/3")
	if !strings.Contains(detail, "RealmScope Verified") || !strings.Contains(detail, "EndorseAudit&auditID=3") {
		t.Fatalf("unexpected detail render: %s", detail)
	}

	badgePage := Render("badge/gno.land/r/demo/one")
	if !strings.Contains(badgePage, "RenderBadgeCard") || !strings.Contains(badgePage, "<svg") {
		t.Fatalf("unexpected badge page render: %s", badgePage)
	}

	missing := Render("audit/999")
	if !strings.Contains(missing, "Not Found") {
		t.Fatalf("expected not found render, got: %s", missing)
	}
}
