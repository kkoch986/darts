package engine

import "testing"

func TestRecordLegWin_Cricket(t *testing.T) {
	p1 := &MatchPlayer{ID: "p1", Name: "Ken"}
	p2 := &MatchPlayer{ID: "p2", Name: "Bot"}
	m, err := NewMatch("cricket", 0, 0, 1, []*MatchPlayer{p1, p2}, 0)
	if err != nil {
		t.Fatal(err)
	}
	g := m.CurrentGameState.(*CricketGameState)
	// Force a winner.
	g.IsOver = true
	g.Winner = g.Players[0]
	if m.RecordLegWin(g.Winner.ID) != true {
		t.Fatal("expected match to end")
	}
	if m.Status != "completed" {
		t.Fatalf("expected completed, got %s", m.Status)
	}
}

func TestRecordLegWin_X01(t *testing.T) {
	p1 := &MatchPlayer{ID: "p1", Name: "Ken"}
	p2 := &MatchPlayer{ID: "p2", Name: "Bot"}
	m, err := NewMatch("x01", 501, 0, 1, []*MatchPlayer{p1, p2}, 0)
	if err != nil {
		t.Fatal(err)
	}
	g := m.CurrentGameState.(*X01GameState)
	g.IsOver = true
	g.Winner = g.Players[0]
	if m.RecordLegWin(g.Winner.ID) != true {
		t.Fatal("expected match to end")
	}
	if m.Status != "completed" {
		t.Fatalf("expected completed, got %s", m.Status)
	}
}

func TestRecordLegWin_Atw(t *testing.T) {
	p1 := &MatchPlayer{ID: "p1", Name: "Ken"}
	p2 := &MatchPlayer{ID: "p2", Name: "Bot"}
	m, err := NewMatch("atw", 0, 0, 1, []*MatchPlayer{p1, p2}, 0)
	if err != nil {
		t.Fatal(err)
	}
	g := m.CurrentGameState.(*AtwGameState)
	// Force a winner.
	g.Visits = append(g.Visits, AtwVisit{
		Labels: []string{"S1"},
		Hits:   1,
		Step:   1,
		Leg:    g.Leg,
	})
	g.IsOver = true
	g.Winner = g.Players[0]
	if m.RecordLegWin(g.Winner.ID) != true {
		t.Fatal("expected match to end")
	}
	if m.Status != "completed" {
		t.Fatalf("expected completed, got %s", m.Status)
	}
	if len(m.AtwVisits) != 1 || m.AtwVisits[0].Leg != 1 {
		t.Fatalf("expected the leg's visits copied, got %+v", m.AtwVisits)
	}
}

func TestRecordLegWin_AtwStartsNextLeg(t *testing.T) {
	p1 := &MatchPlayer{ID: "p1", Name: "Ken"}
	p2 := &MatchPlayer{ID: "p2", Name: "Bot"}
	m, err := NewMatch("atw", 0, 0, 3, []*MatchPlayer{p1, p2}, 0)
	if err != nil {
		t.Fatal(err)
	}
	g := m.CurrentGameState.(*AtwGameState)
	if g.Leg != 1 {
		t.Fatalf("expected leg 1, got %d", g.Leg)
	}
	g.IsOver = true
	g.Winner = g.Players[0]
	if m.RecordLegWin(g.Winner.ID) != false {
		t.Fatal("expected the match to continue")
	}
	if m.Status == "completed" {
		t.Fatalf("expected the match to stay open, got %s", m.Status)
	}
	next := m.CurrentGameState.(*AtwGameState)
	if next == g || next.Leg != 2 {
		t.Fatalf("expected a fresh leg 2 game, got %+v", next)
	}
	if len(next.Visits) != 0 || next.IsOver || next.Winner != nil {
		t.Fatalf("expected a clean slate, got over=%v winner=%v", next.IsOver, next.Winner)
	}
	if len(m.AtwVisits) != 0 {
		t.Fatalf("expected the unfinished leg's visits left behind, got %d", len(m.AtwVisits))
	}
}
