package engine

import (
	"reflect"
	"testing"
)

func bobsThrowVisit(t *testing.T, g *Bobs27Game, hits ...bool) {
	t.Helper()
	for len(hits) < 3 {
		hits = append(hits, false)
	}
	for i := 0; i < 3; i++ {
		if err := g.Throw(hits[i]); err != nil {
			t.Fatalf("throw %v: %v", hits[i], err)
		}
	}
	g.EndTurn()
}

func TestBobs27SequenceStandard(t *testing.T) {
	seq := Bobs27Sequence(false, false)
	want := []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 25}
	if !reflect.DeepEqual(seq, want) {
		t.Fatalf("sequence = %v, want %v", seq, want)
	}
}

func TestBobs27SequenceEven(t *testing.T) {
	seq := Bobs27Sequence(true, false)
	want := []int{2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 25}
	if !reflect.DeepEqual(seq, want) {
		t.Fatalf("sequence = %v, want %v", seq, want)
	}
}

func TestBobs27SequenceReverse(t *testing.T) {
	seq := Bobs27Sequence(false, true)
	if len(seq) != 42 {
		t.Fatalf("sequence length = %d, want 42", len(seq))
	}
	// Up D1→D20, bull twice as the turning point, back down D20→D1.
	head := seq[:22]
	wantHead := []int{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 25, 25}
	if !reflect.DeepEqual(head, wantHead) {
		t.Fatalf("reverse head = %v, want %v", head, wantHead)
	}
	tail := seq[22:]
	wantTail := []int{20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1}
	if !reflect.DeepEqual(tail, wantTail) {
		t.Fatalf("reverse tail = %v, want %v", tail, wantTail)
	}
}

func TestBobs27SequenceEvenReverse(t *testing.T) {
	seq := Bobs27Sequence(true, true)
	want := []int{2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 25, 25, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2}
	if !reflect.DeepEqual(seq, want) {
		t.Fatalf("sequence = %v, want %v", seq, want)
	}
}

func TestBobs27Helpers(t *testing.T) {
	if got := Bobs27DoubleValue(3); got != 6 {
		t.Fatalf("D3 value = %d, want 6", got)
	}
	if got := Bobs27DoubleValue(25); got != 50 {
		t.Fatalf("DB value = %d, want 50", got)
	}
	if got := Bobs27TargetLabel(17); got != "D17" {
		t.Fatalf("label = %q, want D17", got)
	}
	if got := Bobs27TargetLabel(25); got != "DB" {
		t.Fatalf("label = %q, want DB", got)
	}
}

func TestBobs27HitsAndMissPenalty(t *testing.T) {
	g := NewBobs27Game(Bobs27Options{})
	if g.Score != 27 || g.Target() != 1 {
		t.Fatalf("fresh game = score %d target %d, want 27/1", g.Score, g.Target())
	}

	// D1: two hits and a miss → +4 (2 × 2).
	bobsThrowVisit(t, g, true, true, false)
	if g.Score != 31 {
		t.Fatalf("after D1 = %d, want 31", g.Score)
	}

	// D2: miss all three → −4.
	bobsThrowVisit(t, g, false, false, false)
	if g.Score != 27 {
		t.Fatalf("after D2 = %d, want 27", g.Score)
	}

	// D3: one hit → +6.
	bobsThrowVisit(t, g, false, true, false)
	if g.Score != 33 {
		t.Fatalf("after D3 = %d, want 33", g.Score)
	}

	// D4: three hits → +24.
	bobsThrowVisit(t, g, true, true, true)
	if g.Score != 57 {
		t.Fatalf("after D4 = %d, want 57", g.Score)
	}

	if g.Hits != 6 {
		t.Fatalf("hits = %d, want 6", g.Hits)
	}
	if g.Darts != 12 {
		t.Fatalf("darts = %d, want 12", g.Darts)
	}
	if v := g.Visits[0]; v.Label != "D1" || v.Hits != 2 || v.Delta != 4 || v.ScoreAfter != 31 {
		t.Fatalf("visit 0 = %+v", v)
	}
	if v := g.Visits[1]; v.Delta != -4 || v.ScoreAfter != 27 {
		t.Fatalf("visit 1 = %+v", v)
	}
}

func TestBobs27PerDoubleTally(t *testing.T) {
	g := NewBobs27Game(Bobs27Options{})
	bobsThrowVisit(t, g, true, false, true)   // D1: 2 of 3
	bobsThrowVisit(t, g, false, false, false) // D2: 0 of 3

	d1 := g.PerDouble[1]
	if d1 == nil || d1.Hits != 2 || d1.Darts != 3 {
		t.Fatalf("D1 stat = %+v, want 2 hits of 3 darts", d1)
	}
	d2 := g.PerDouble[2]
	if d2 == nil || d2.Hits != 0 || d2.Darts != 3 {
		t.Fatalf("D2 stat = %+v, want 0 hits of 3 darts", d2)
	}
}

func TestBobs27BullVisit(t *testing.T) {
	g := NewBobs27Game(Bobs27Options{})
	// Play through D1→D20 with hitless visits, then triple-hit the bull.
	for i := 0; i < 20; i++ {
		bobsThrowVisit(t, g, false, false, false)
	}
	if g.Target() != 25 {
		t.Fatalf("target = %d, want 25 (bull)", g.Target())
	}
	bobsThrowVisit(t, g, true, true, true)
	// 27 − (2+4+…+40) + 150 = 27 − 420 + 150 = −243.
	if g.Score != -243 {
		t.Fatalf("score = %d, want -243", g.Score)
	}
	if !g.IsOver || g.Eliminated {
		t.Fatalf("game over = %v eliminated = %v, want true/false", g.IsOver, g.Eliminated)
	}
	if g.Target() != 0 {
		t.Fatalf("target after run = %d, want 0", g.Target())
	}
}

func TestBobs27RunCompletes(t *testing.T) {
	g := NewBobs27Game(Bobs27Options{})
	for i := 0; i < 21; i++ {
		bobsThrowVisit(t, g, true, false, false)
	}
	if !g.IsOver {
		t.Fatal("run should be over after the last station")
	}
	if g.Eliminated {
		t.Fatal("standard run should not be eliminated")
	}
	// Every visit hit once: 27 + (2+4+…+40) + 50 = 27 + 420 + 50 = 497.
	if g.Score != 497 {
		t.Fatalf("score = %d, want 497", g.Score)
	}
}

func TestBobs27HardModeEliminatesAtZero(t *testing.T) {
	g := NewBobs27Game(Bobs27Options{HardMode: true})
	// Miss-all visits drain 2, 4, 6… points; 27 − (2+4+6+8+10) = −3, so the
	// run ends eliminated on D5.
	for i := 0; i < 5; i++ {
		bobsThrowVisit(t, g, false, false, false)
		if g.IsOver {
			break
		}
	}
	if !g.IsOver || !g.Eliminated {
		t.Fatalf("hard mode should eliminate at zero: over = %v eliminated = %v", g.IsOver, g.Eliminated)
	}
	if g.Score > 0 {
		t.Fatalf("score = %d, want <= 0", g.Score)
	}
	last := g.Visits[len(g.Visits)-1]
	if last.Label != "D5" {
		t.Fatalf("eliminated on %s, want D5", last.Label)
	}
	// Throws after elimination are rejected.
	if err := g.Throw(true); err == nil {
		t.Fatal("throw after game over should error")
	}
}

func TestBobs27SoftModeGoesNegative(t *testing.T) {
	g := NewBobs27Game(Bobs27Options{})
	// Without hard mode the score may sink below zero and the run continues.
	for i := 0; i < 5; i++ {
		bobsThrowVisit(t, g, false, false, false)
	}
	if g.IsOver {
		t.Fatal("soft mode run should continue below zero")
	}
	if g.Score >= 0 {
		t.Fatalf("score = %d, want negative", g.Score)
	}
}

func TestBobs27ThrowLimits(t *testing.T) {
	g := NewBobs27Game(Bobs27Options{})
	if err := g.Throw(true); err != nil {
		t.Fatalf("first throw: %v", err)
	}
	if err := g.Throw(true); err != nil {
		t.Fatalf("second throw: %v", err)
	}
	if err := g.Throw(true); err != nil {
		t.Fatalf("third throw: %v", err)
	}
	if err := g.Throw(true); err == nil {
		t.Fatal("fourth dart of a visit should error")
	}
	g.EndTurn()
	if len(g.TurnDarts) != 0 || g.Progress != 1 {
		t.Fatalf("after EndTurn: turn darts %v progress %d", g.TurnDarts, g.Progress)
	}
	// EndTurn with no darts is a no-op.
	g.EndTurn()
	if g.Progress != 1 {
		t.Fatalf("empty EndTurn moved progress to %d, want 1", g.Progress)
	}
}

func TestBobs27UndoLastThrow(t *testing.T) {
	g := NewBobs27Game(Bobs27Options{})
	// D1 visit: hit, hit, miss => +4, score 31
	if err := g.Throw(true); err != nil { t.Fatal(err) }
	if err := g.Throw(true); err != nil { t.Fatal(err) }
	if err := g.Throw(false); err != nil { t.Fatal(err) }
	g.EndTurn()
	if g.Score != 31 || g.Progress != 1 { t.Fatalf("after visit: score=%d progress=%d", g.Score, g.Progress) }

	// Undo last dart (miss) across the committed visit.
	if err := g.UndoLastThrow(); err != nil { t.Fatal(err) }
	if g.Progress != 0 { t.Fatalf("progress=%d want 0", g.Progress) }
	if g.Score != 31 { t.Fatalf("score=%d want 31", g.Score) }
	if len(g.TurnDarts) != 2 { t.Fatalf("turn_darts=%v want 2 darts", g.TurnDarts) }

	// Undo hit
	if err := g.UndoLastThrow(); err != nil { t.Fatal(err) }
	if g.Score != 29 { t.Fatalf("score=%d want 29", g.Score) }

	// Replace with miss, miss, end turn => visit was [hit, miss, miss] = +2 total
	if err := g.Throw(false); err != nil { t.Fatal(err) }
	if err := g.Throw(false); err != nil { t.Fatal(err) }
	g.EndTurn()
	if g.Score != 29 { t.Fatalf("score=%d want 29", g.Score) }
	if g.Progress != 1 { t.Fatalf("progress=%d want 1", g.Progress) }

	// Undo last dart across boundary.
	if err := g.UndoLastThrow(); err != nil { t.Fatal(err) }
	if g.Score != 29 { t.Fatalf("score=%d want 29", g.Score) }
	if g.Progress != 0 { t.Fatalf("progress=%d want 0", g.Progress) }
	if len(g.TurnDarts) != 2 { t.Fatalf("turn_darts=%v want 2", g.TurnDarts) }
}
