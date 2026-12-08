package handlers

import (
	"strings"
	"testing"

	"github.com/ken/darts-backend/engine"
)

func newX01DrillGame(start int) *engine.X01GameState {
	player := &engine.X01Player{ID: "p1", Name: "You"}
	return engine.NewX01Game(engine.X01Config{StartingScore: start}, []*engine.X01Player{player})
}

// throwX01 drives one dart through the drill's core and returns the state
// after it, failing the test on an unexpected throw error.
func throwX01(t *testing.T, g *engine.X01GameState, label string, wantResult string) *X01DrillState {
	t.Helper()
	seg, err := engine.ParseSegment(label)
	if err != nil {
		t.Fatalf("parse %q: %v", label, err)
	}
	result, throwErr := x01DrillThrow(g, seg)
	if result != wantResult {
		t.Fatalf("throw %q: result = %q, want %q (err %v)", label, result, wantResult, throwErr)
	}
	if wantResult == "continue" && throwErr != nil {
		t.Fatalf("throw %q: unexpected error %v", label, throwErr)
	}
	st := x01DrillState(g)
	st.Message = x01DrillMessage(result, throwErr, st)
	return st
}

func TestX01DrillStateFresh(t *testing.T) {
	st := x01DrillState(newX01DrillGame(x01DrillScore))

	if st.StartingScore != 301 || st.Remaining != 301 {
		t.Fatalf("starting = %d, remaining = %d, want 301/301", st.StartingScore, st.Remaining)
	}
	if st.Darts != 0 || st.Scored != 0 || st.Visits != 0 || st.Busts != 0 || st.ZeroVisits != 0 {
		t.Fatalf("fresh drill tallies = darts %d scored %d visits %d busts %d zeros %d, want all 0",
			st.Darts, st.Scored, st.Visits, st.Busts, st.ZeroVisits)
	}
	if st.Avg3 != 0 || st.Avg1 != 0 {
		t.Fatalf("fresh averages = %v/%v, want 0/0", st.Avg3, st.Avg1)
	}
	if st.Finished {
		t.Fatal("fresh drill should not be finished")
	}
	if len(st.Visit) != 0 || len(st.History) != 0 {
		t.Fatal("fresh drill should have no darts recorded")
	}
}

func TestX01DrillVisitAndAverages(t *testing.T) {
	g := newX01DrillGame(x01DrillScore)

	// Mid-visit state shows the darts thrown so far.
	st := throwX01(t, g, "T20", "continue")
	if len(st.Visit) != 1 || st.Visit[0] != "T20" {
		t.Fatalf("open visit = %v, want [T20]", st.Visit)
	}
	if st.Message != "" {
		t.Fatalf("message = %q, want empty mid-visit", st.Message)
	}
	throwX01(t, g, "T20", "continue")

	// Third dart commits the visit: 180 off, averages follow.
	st = throwX01(t, g, "T20", "continue")
	if st.Remaining != 121 || st.Scored != 180 {
		t.Fatalf("remaining = %d, scored = %d, want 121/180", st.Remaining, st.Scored)
	}
	if st.Darts != 3 || st.Visits != 1 || st.Busts != 0 || st.ZeroVisits != 0 {
		t.Fatalf("tallies = darts %d visits %d busts %d zeros %d, want 3/1/0/0",
			st.Darts, st.Visits, st.Busts, st.ZeroVisits)
	}
	if st.Avg3 != 180 || st.Avg1 != 60 {
		t.Fatalf("averages = %v/%v, want 180/60", st.Avg3, st.Avg1)
	}
	if len(st.Visit) != 0 {
		t.Fatalf("visit after commit = %v, want empty", st.Visit)
	}
	if st.Message != "Visit complete — next dart opens a new visit." {
		t.Fatalf("message = %q", st.Message)
	}
	if len(st.History) != 1 {
		t.Fatalf("history = %d visits, want 1", len(st.History))
	}
	v := st.History[0]
	if v.Bust || v.Score != 180 || v.Remaining != 121 {
		t.Fatalf("visit row = %+v, want 180 points at 121 left, no bust", v)
	}
	if got := strings.Join(v.Darts, ","); got != "T20,T20,T20" {
		t.Fatalf("visit darts = %q, want T20,T20,T20", got)
	}
}

func TestX01DrillZeroVisitAndBust(t *testing.T) {
	g := newX01DrillGame(x01DrillScore)

	// A miss-only visit scores nothing and counts as a 0-score visit.
	st := throwX01(t, g, "0", "continue")
	throwX01(t, g, "0", "continue")
	st = throwX01(t, g, "0", "continue")
	if st.Visits != 1 || st.ZeroVisits != 1 || st.Busts != 0 {
		t.Fatalf("tallies = visits %d zeros %d busts %d, want 1/1/0", st.Visits, st.ZeroVisits, st.Busts)
	}
	if st.Remaining != 301 || st.Scored != 0 {
		t.Fatalf("remaining = %d, scored = %d, want 301/0", st.Remaining, st.Scored)
	}
	if st.Message != "Visit complete — no score. Next dart opens a new visit." {
		t.Fatalf("message = %q", st.Message)
	}
	if len(st.History) != 1 || st.History[0].Score != 0 || st.History[0].Bust {
		t.Fatalf("visit row = %+v, want a non-bust 0-score visit", st.History[0])
	}

	// A scoring visit (180) lands on 121; the next visit busts on its third
	// dart (double bull goes below zero) — counted as a bust, not a 0-score
	// one. The darts before the bust revert with it.
	for _, label := range []string{"T20", "T20", "T20"} {
		throwX01(t, g, label, "continue")
	}
	throwX01(t, g, "T20", "continue")
	throwX01(t, g, "20", "continue")
	st = throwX01(t, g, "50", "bust")
	if st.Remaining != 121 {
		t.Fatalf("remaining after bust = %d, want 121 (visit reverts)", st.Remaining)
	}
	if st.Visits != 3 || st.Busts != 1 || st.ZeroVisits != 1 {
		t.Fatalf("tallies = visits %d busts %d zeros %d, want 3/1/1", st.Visits, st.Busts, st.ZeroVisits)
	}
	if st.Message != "Bust — that goes below zero. Score restored to 121." {
		t.Fatalf("bust message = %q", st.Message)
	}
	last := st.History[len(st.History)-1]
	if !last.Bust || last.Score != 0 || last.Remaining != 121 {
		t.Fatalf("bust row = %+v, want a bust scoring 0 at 121 left", last)
	}
	if got := strings.Join(last.Darts, ","); got != "T20,20,50" {
		t.Fatalf("bust darts = %q, want T20,20,50 (the dart that busts is shown)", got)
	}
	// 180 scored over 9 darts thrown.
	if st.Darts != 9 || st.Scored != 180 {
		t.Fatalf("darts = %d, scored = %d, want 9/180", st.Darts, st.Scored)
	}
}

func TestX01DrillBustMessageVariants(t *testing.T) {
	// Below zero.
	g := newX01DrillGame(41)
	st := throwX01(t, g, "T20", "bust")
	if st.Message != "Bust — that goes below zero. Score restored to 41." {
		t.Fatalf("message = %q", st.Message)
	}

	// Finishing on a non-double.
	g = newX01DrillGame(2)
	st = throwX01(t, g, "2", "bust")
	if st.Message != "Bust — you must finish on a double. Score restored to 2." {
		t.Fatalf("message = %q", st.Message)
	}

	// Leaving exactly 1.
	g = newX01DrillGame(3)
	st = throwX01(t, g, "2", "bust")
	if st.Message != "Bust — you can't leave 1. Score restored to 3." {
		t.Fatalf("message = %q", st.Message)
	}
}

func TestX01DrillCheckout(t *testing.T) {
	g := newX01DrillGame(40)

	st := throwX01(t, g, "D20", "checkout")
	if !st.Finished {
		t.Fatal("drill should be finished after a checkout")
	}
	if st.Remaining != 0 || st.Scored != 40 || st.Darts != 1 || st.Visits != 1 {
		t.Fatalf("tallies = remaining %d scored %d darts %d visits %d, want 0/40/1/1",
			st.Remaining, st.Scored, st.Darts, st.Visits)
	}
	if st.Message != "Checked out in 1 dart." {
		t.Fatalf("message = %q", st.Message)
	}
	if len(st.History) != 1 || st.History[0].Remaining != 0 || st.History[0].Score != 40 {
		t.Fatalf("checkout visit row = %+v, want 40 points to 0", st.History[0])
	}

	// Throws after the checkout are ignored.
	st = throwX01(t, g, "T20", "")
	if !st.Finished || st.Darts != 1 {
		t.Fatalf("post-checkout state = finished %v darts %d, want finished with 1 dart", st.Finished, st.Darts)
	}
}
