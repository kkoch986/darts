package handlers

import (
	"testing"

	"github.com/ken/darts-backend/engine"
)

func TestBobs27DrillStateFresh(t *testing.T) {
	g := engine.NewBobs27Game(engine.Bobs27Options{})
	st := bobs27DrillState(g)

	if st.Score != 27 || st.StartScore != 27 {
		t.Fatalf("score = %d (start %d), want 27/27", st.Score, st.StartScore)
	}
	if st.Target != "D1" || st.TargetValue != 1 || st.DoubleValue != 2 {
		t.Fatalf("target = %q (%d, value %d), want D1 (1, 2)", st.Target, st.TargetValue, st.DoubleValue)
	}
	if st.Stations != 21 || st.Progress != 0 || st.Visits != 0 {
		t.Fatalf("stations = %d, progress = %d, visits = %d", st.Stations, st.Progress, st.Visits)
	}
	if st.Finished || st.Eliminated {
		t.Fatal("fresh drill should not be finished")
	}
	if len(st.Visit) != 0 || len(st.PerDouble) != 0 {
		t.Fatal("fresh drill should have no darts recorded")
	}
}

func TestBobs27ThrowFlowVisitsAndMessages(t *testing.T) {
	g := engine.NewBobs27Game(engine.Bobs27Options{})

	throw := func(hit bool) *Bobs27PracticeState {
		if err := g.Throw(hit); err != nil {
			t.Fatalf("throw: %v", err)
		}
		st := bobs27DrillState(g)
		if len(g.TurnDarts) >= 3 {
			g.EndTurn()
			st = bobs27DrillState(g)
			st.Message = bobs27VisitMessage(g)
		}
		return st
	}

	// One hit and two misses on D1: +2, visit message reports the tally.
	throw(true)
	throw(false)
	st := throw(false)
	if len(st.Visit) != 0 {
		t.Fatalf("visit after commit = %v, want empty", st.Visit)
	}
	if st.Score != 29 {
		t.Fatalf("score = %d, want 29", st.Score)
	}
	if st.Target != "D2" || st.Progress != 1 {
		t.Fatalf("target = %q at progress %d, want D2 at 1", st.Target, st.Progress)
	}
	if st.Message != "D1: 1 hit, +2 — next target D2." {
		t.Fatalf("message = %q", st.Message)
	}
	if d1 := st.PerDouble["1"]; d1.Hits != 1 || d1.Darts != 3 {
		t.Fatalf("D1 tally = %+v, want 1 hit of 3 darts", d1)
	}

	// Mid-visit state shows the darts thrown so far.
	throw(true)
	st = bobs27DrillState(g)
	if len(st.Visit) != 1 || st.Visit[0] != 1 {
		t.Fatalf("open visit = %v, want [1]", st.Visit)
	}
	if st.Message != "" {
		t.Fatalf("message = %q, want empty mid-visit", st.Message)
	}
}

func TestBobs27DrillStateFinishAndEliminate(t *testing.T) {
	g := engine.NewBobs27Game(engine.Bobs27Options{})
	for i := 0; i < 21; i++ {
		for d := 0; d < 3; d++ {
			if err := g.Throw(false); err != nil {
				t.Fatalf("throw: %v", err)
			}
		}
		g.EndTurn()
	}
	st := bobs27DrillState(g)
	if !st.Finished || st.Eliminated {
		t.Fatalf("finished = %v eliminated = %v, want true/false", st.Finished, st.Eliminated)
	}
	if st.Target != "" || st.TargetValue != 0 || st.DoubleValue != 0 {
		t.Fatalf("finished target = %q (%d, %d), want empty", st.Target, st.TargetValue, st.DoubleValue)
	}
	// 27 − (2+4+…+40) − 50 = 27 − 420 − 50 = −443.
	want := "Run complete — final score -443."
	if st.Message != want {
		t.Fatalf("message = %q, want %q", st.Message, want)
	}

	hard := engine.NewBobs27Game(engine.Bobs27Options{HardMode: true})
	for i := 0; i < 5 && !hard.IsOver; i++ {
		for d := 0; d < 3; d++ {
			if err := hard.Throw(false); err != nil {
				t.Fatalf("throw: %v", err)
			}
		}
		hard.EndTurn()
	}
	st = bobs27DrillState(hard)
	if !st.Finished || !st.Eliminated {
		t.Fatalf("hard mode: finished = %v eliminated = %v, want true/true", st.Finished, st.Eliminated)
	}
	if st.Message != "Eliminated on D5 — final score -3." {
		t.Fatalf("message = %q", st.Message)
	}
}

func TestBobs27DrillStateOptionsPassthrough(t *testing.T) {
	g := engine.NewBobs27Game(engine.Bobs27Options{EvenMode: true, ReverseMode: true})
	st := bobs27DrillState(g)
	if st.Stations != 22 {
		t.Fatalf("stations = %d, want 22 for even+reverse", st.Stations)
	}
	if !st.Options.EvenMode || !st.Options.ReverseMode || st.Options.HardMode {
		t.Fatalf("options = %+v", st.Options)
	}
	if st.Target != "D2" {
		t.Fatalf("target = %q, want D2 for even mode", st.Target)
	}
}
