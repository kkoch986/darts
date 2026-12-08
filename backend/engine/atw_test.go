package engine

import (
	"testing"
)

func makeTestAtwGame(numPlayers int, marksPer int) *AtwGameState {
	players := make([]*AtwPlayer, numPlayers)
	for i := 0; i < numPlayers; i++ {
		players[i] = &AtwPlayer{
			ID:   "p" + string(rune('0'+i)),
			Name: "Player" + string(rune('0'+i)),
		}
	}
	return NewAtwGame(players, marksPer)
}

func atwThrow(t *testing.T, g *AtwGameState, label string) {
	t.Helper()
	if err := g.Throw(seg(label)); err != nil {
		t.Fatalf("throw %s: %v", label, err)
	}
}

// --- Basic mechanics ---

func TestAtw_InitialState(t *testing.T) {
	g := makeTestAtwGame(2, 1)
	if g.Type != "atw" {
		t.Fatalf("expected type atw, got %s", g.Type)
	}
	if g.MarksPer != 1 {
		t.Fatalf("expected marks_per 1, got %d", g.MarksPer)
	}
	if g.Round != 1 || g.Leg != 1 {
		t.Fatalf("expected round 1 leg 1, got %d/%d", g.Round, g.Leg)
	}
	for _, p := range g.Players {
		if p.Progress != 0 || p.Marks != 0 || p.Hits != 0 {
			t.Fatalf("expected fresh player, got progress=%d marks=%d hits=%d", p.Progress, p.Marks, p.Hits)
		}
		if g.Stats[p.ID] == nil {
			t.Fatalf("expected stats for %s", p.ID)
		}
	}
}

func TestAtw_MarksPerNormalized(t *testing.T) {
	if g := makeTestAtwGame(1, 2); g.MarksPer != 1 {
		t.Fatalf("expected marks_per normalized to 1, got %d", g.MarksPer)
	}
	if g := makeTestAtwGame(1, 3); g.MarksPer != 3 {
		t.Fatalf("expected marks_per 3, got %d", g.MarksPer)
	}
}

func TestAtw_RejectsAfter3Darts(t *testing.T) {
	g := makeTestAtwGame(1, 1)
	atwThrow(t, g, "S1")
	atwThrow(t, g, "S2")
	atwThrow(t, g, "S3")
	if err := g.Throw(seg("S4")); err == nil {
		t.Fatal("expected error after 3 darts")
	}
}

func TestAtw_SequentialProgression(t *testing.T) {
	g := makeTestAtwGame(1, 1)
	p := g.Players[0]
	for i := 1; i <= 3; i++ {
		atwThrow(t, g, labelForNumber(i))
	}
	g.EndTurn()
	for i := 4; i <= 5; i++ {
		atwThrow(t, g, labelForNumber(i))
	}
	if p.Progress != 5 {
		t.Fatalf("expected progress 5, got %d", p.Progress)
	}
	if p.Hits != 5 {
		t.Fatalf("expected 5 hits, got %d", p.Hits)
	}
}

func TestAtw_MissDoesNotAdvance(t *testing.T) {
	g := makeTestAtwGame(1, 1)
	p := g.Players[0]
	atwThrow(t, g, "S19")
	if p.Progress != 0 || p.Hits != 0 {
		t.Fatalf("expected no progress, got %d/%d", p.Progress, p.Hits)
	}
	if len(p.TurnDarts) != 1 {
		t.Fatalf("expected miss recorded in turn darts, got %d", len(p.TurnDarts))
	}
}

func TestAtw_MarksModeOnlyCountsMarks(t *testing.T) {
	g := makeTestAtwGame(1, 1)
	p := g.Players[0]
	// A bull is worth 25, not 1, so it is not a hit on station 1.
	atwThrow(t, g, "25")
	if p.Progress != 0 || p.Marks != 0 {
		t.Fatalf("expected bull to miss station 1, got progress=%d marks=%d", p.Progress, p.Marks)
	}
}

func TestAtw_BullStationOnlyAcceptsBull(t *testing.T) {
	g := makeTestAtwGame(1, 1)
	p := g.Players[0]
	p.Progress = 20

	atwThrow(t, g, "S20")
	if p.Progress != 20 {
		t.Fatalf("expected 20 to miss the bull station, got %d", p.Progress)
	}
	atwThrow(t, g, "50")
	if p.Progress != 21 {
		t.Fatalf("expected bull to close the race, got %d", p.Progress)
	}
}

func TestAtw_WinCommitsVisitMidTurn(t *testing.T) {
	g := makeTestAtwGame(1, 1)
	p := g.Players[0]
	p.Progress = 20
	p.DartsUsed = 2

	atwThrow(t, g, "25")

	if !g.IsOver {
		t.Fatal("expected game over")
	}
	if g.Winner != p {
		t.Fatalf("expected winner p0, got %v", g.Winner)
	}
	if len(g.Visits) != 1 {
		t.Fatalf("expected final visit committed, got %d visits", len(g.Visits))
	}
	v := g.Visits[0]
	if !v.Done || v.Step != 21 || v.Player != 0 || v.Leg != 1 || v.Hits != 1 {
		t.Fatalf("unexpected visit %+v", v)
	}
	if len(p.TurnDarts) != 0 {
		t.Fatalf("expected turn darts flushed to history, got %d", len(p.TurnDarts))
	}
	if len(p.History) != 1 {
		t.Fatalf("expected history, got %d", len(p.History))
	}

	if err := g.Throw(seg("25")); err == nil {
		t.Fatal("expected throw rejected after game over")
	}

	// EndTurn after a mid-turn win is a no-op: the final visit was already committed.
	g.EndTurn()
	if len(g.Visits) != 1 {
		t.Fatalf("expected no extra visit, got %d", len(g.Visits))
	}
}

func TestAtw_WinnerUndoMidTurn(t *testing.T) {
	g := makeTestAtwGame(2, 1)
	g.CurrentPlayer = 1
	p := g.Players[1]
	p.Progress = 20
	p.DartsUsed = 2

	atwThrow(t, g, "50")

	if !g.IsOver || g.Winner != p {
		t.Fatalf("expected p1 to win, over=%v winner=%v", g.IsOver, g.Winner)
	}
	if len(g.Visits) != 1 || !g.Visits[0].Done {
		t.Fatalf("expected done visit, got %+v", g.Visits)
	}

	// The winner never left the clock, so undo retracts the winner's own visit.
	if err := g.UndoLastThrow(); err != nil {
		t.Fatalf("undo: %v", err)
	}
	if p.Progress != 0 || p.Marks != 0 || p.Hits != 0 {
		t.Fatalf("expected restored player, got progress=%d marks=%d hits=%d", p.Progress, p.Marks, p.Hits)
	}
	if p.DartsUsed != 2 {
		t.Fatalf("expected darts restored to 2, got %d", p.DartsUsed)
	}
	if len(g.Visits) != 0 {
		t.Fatalf("expected visit retracted, got %d", len(g.Visits))
	}
	if len(p.History) != 0 {
		t.Fatalf("expected history retracted, got %d", len(p.History))
	}
	if g.IsOver || g.Winner != nil {
		t.Fatalf("expected game resumed, over=%v winner=%v", g.IsOver, g.Winner)
	}
	if stats := g.Stats[p.ID]; stats.ThrowCount != 0 {
		t.Fatalf("expected stats reverted, got %d throws", stats.ThrowCount)
	}
	if err := g.Throw(seg("50")); err != nil {
		t.Fatalf("expected throw allowed after undo, got %v", err)
	}
}

// --- Marks mode (3 marks close a number) ---

func TestAtw_MarksModeThreeMarksCloseNumber(t *testing.T) {
	g := makeTestAtwGame(1, 3)
	p := g.Players[0]

	atwThrow(t, g, "S1")
	if p.Marks != 1 || p.Progress != 0 {
		t.Fatalf("expected 1 mark, got marks=%d progress=%d", p.Marks, p.Progress)
	}
	atwThrow(t, g, "S1")
	if p.Marks != 2 || p.Progress != 0 {
		t.Fatalf("expected 2 marks, got marks=%d progress=%d", p.Marks, p.Progress)
	}
	atwThrow(t, g, "S1")
	if p.Marks != 0 || p.Progress != 1 {
		t.Fatalf("expected number closed, got marks=%d progress=%d", p.Marks, p.Progress)
	}
}

func TestAtw_MarksModeTripleClosesInOneDart(t *testing.T) {
	g := makeTestAtwGame(1, 3)
	p := g.Players[0]

	atwThrow(t, g, "T1")
	if p.Progress != 1 || p.Marks != 0 {
		t.Fatalf("expected progress 1, got progress=%d marks=%d", p.Progress, p.Marks)
	}
	if len(p.TurnDarts) != 1 || p.TurnDarts[0].ExtraScore != 3 {
		t.Fatalf("expected 3 marks gained, got %+v", p.TurnDarts)
	}
}

func TestAtw_MarksModeHitClampedTo3(t *testing.T) {
	g := makeTestAtwGame(1, 3)
	p := g.Players[0]
	p.Marks = 1

	atwThrow(t, g, "T1")
	if p.Progress != 1 || p.Marks != 0 {
		t.Fatalf("expected clamped close, got progress=%d marks=%d", p.Progress, p.Marks)
	}
	if len(p.TurnDarts) != 1 || p.TurnDarts[0].ExtraScore != 2 {
		t.Fatalf("expected 2 marks gained, got %+v", p.TurnDarts)
	}
}

func TestAtw_MarksModeBullAlwaysClosesFinalStation(t *testing.T) {
	g := makeTestAtwGame(1, 3)
	p := g.Players[0]
	p.Progress = 20
	p.Marks = 1
	p.DartsUsed = 2

	atwThrow(t, g, "25")
	if p.Progress != 21 || p.Marks != 0 {
		t.Fatalf("expected bull to close out the race, got progress=%d marks=%d", p.Progress, p.Marks)
	}
	if !g.IsOver {
		t.Fatal("expected game over")
	}
}

func TestAtw_MarksModeUndo(t *testing.T) {
	// Partial hit restores the mark count without moving progress.
	g := makeTestAtwGame(1, 3)
	p := g.Players[0]
	atwThrow(t, g, "S1")
	if err := g.UndoLastThrow(); err != nil {
		t.Fatalf("undo: %v", err)
	}
	if p.Marks != 0 || p.Progress != 0 || p.Hits != 0 {
		t.Fatalf("expected restored marks, got marks=%d progress=%d hits=%d", p.Marks, p.Progress, p.Hits)
	}

	// A hit that closes with carry-over marks drops the number on undo.
	g = makeTestAtwGame(1, 3)
	p = g.Players[0]
	p.Marks = 1
	atwThrow(t, g, "D1")
	if err := g.UndoLastThrow(); err != nil {
		t.Fatalf("undo: %v", err)
	}
	if p.Marks != 1 || p.Progress != 0 || p.Hits != 0 {
		t.Fatalf("expected marks restored with progress, got marks=%d progress=%d hits=%d", p.Marks, p.Progress, p.Hits)
	}
}

func TestAtw_MarksModeUndoClosingHit(t *testing.T) {
	// Single hit carrying marks over to 3.
	g := makeTestAtwGame(1, 3)
	p := g.Players[0]
	p.Marks = 1
	atwThrow(t, g, "T1")
	if p.Progress != 1 || p.Marks != 0 {
		t.Fatalf("expected closed number, got progress=%d marks=%d", p.Progress, p.Marks)
	}
	if err := g.UndoLastThrow(); err != nil {
		t.Fatalf("undo: %v", err)
	}
	if p.Progress != 0 || p.Marks != 1 {
		t.Fatalf("expected marks restored, got progress=%d marks=%d", p.Progress, p.Marks)
	}

	// Triple closing from 0 marks.
	g = makeTestAtwGame(1, 3)
	p = g.Players[0]
	atwThrow(t, g, "T1")
	if err := g.UndoLastThrow(); err != nil {
		t.Fatalf("undo: %v", err)
	}
	if p.Progress != 0 || p.Marks != 0 || p.Hits != 0 {
		t.Fatalf("expected full restore, got progress=%d marks=%d hits=%d", p.Progress, p.Marks, p.Hits)
	}
}

// --- Turns and visits ---

func TestAtw_EndTurnCommitsVisitAndRotates(t *testing.T) {
	g := makeTestAtwGame(2, 1)
	p := g.Players[0]

	atwThrow(t, g, "S1")
	atwThrow(t, g, "S19")
	g.EndTurn()

	if len(g.Visits) != 1 {
		t.Fatalf("expected visit committed, got %d", len(g.Visits))
	}
	v := g.Visits[0]
	if v.Done || v.Step != 1 || v.Hits != 1 || v.Player != 0 || v.Leg != 1 || len(v.Labels) != 2 {
		t.Fatalf("unexpected visit %+v", v)
	}
	if g.CurrentPlayer != 1 {
		t.Fatalf("expected turn rotated, got %d", g.CurrentPlayer)
	}
	if g.Round != 1 {
		t.Fatalf("expected round unchanged, got %d", g.Round)
	}
	if len(p.TurnDarts) != 0 || p.DartsUsed != 0 || p.TurnHits != 0 {
		t.Fatalf("expected turn state cleared, got darts=%d used=%d hits=%d", len(p.TurnDarts), p.DartsUsed, p.TurnHits)
	}
	if len(p.History) != 2 {
		t.Fatalf("expected turn darts flushed to history, got %d", len(p.History))
	}

	g.EndTurn() // p1 throws nothing
	if len(g.Visits) != 1 {
		t.Fatalf("expected empty turn to commit no visit, got %d", len(g.Visits))
	}
	if g.CurrentPlayer != 0 || g.Round != 2 {
		t.Fatalf("expected round to advance, got player=%d round=%d", g.CurrentPlayer, g.Round)
	}
}

func TestAtw_UndoThrowRestoresState(t *testing.T) {
	g := makeTestAtwGame(1, 1)
	p := g.Players[0]
	stats := g.Stats[p.ID]

	atwThrow(t, g, "S1")
	atwThrow(t, g, "S2")
	if stats.ThrowCount != 2 {
		t.Fatalf("expected 2 recorded throws, got %d", stats.ThrowCount)
	}

	if err := g.UndoLastThrow(); err != nil {
		t.Fatalf("undo: %v", err)
	}
	if p.Progress != 1 || p.Hits != 1 || p.DartsUsed != 1 {
		t.Fatalf("expected restored player, got progress=%d hits=%d darts=%d", p.Progress, p.Hits, p.DartsUsed)
	}
	if stats.ThrowCount != 1 {
		t.Fatalf("expected stats reverted, got %d throws", stats.ThrowCount)
	}

	if err := g.UndoLastThrow(); err != nil {
		t.Fatalf("undo: %v", err)
	}
	if p.Progress != 0 || p.Hits != 0 || p.DartsUsed != 0 {
		t.Fatalf("expected cleared player, got progress=%d hits=%d darts=%d", p.Progress, p.Hits, p.DartsUsed)
	}

	if err := g.UndoLastThrow(); err == nil {
		t.Fatal("expected error when nothing to undo")
	}
}

func TestAtw_UndoVisitRetractsPreviousPlayer(t *testing.T) {
	g := makeTestAtwGame(2, 1)
	p0, p1 := g.Players[0], g.Players[1]

	atwThrow(t, g, "S1")
	atwThrow(t, g, "S2")
	g.EndTurn()
	if g.CurrentPlayer != 1 {
		t.Fatalf("expected turn to rotate, got %d", g.CurrentPlayer)
	}

	// p1 has no throws of their own yet, so undo retracts p0's committed visit.
	if err := g.UndoLastThrow(); err != nil {
		t.Fatalf("undo: %v", err)
	}
	if len(g.Visits) != 0 {
		t.Fatalf("expected visit retracted, got %d", len(g.Visits))
	}
	if p0.Progress != 0 || p0.Marks != 0 || p0.Hits != 0 {
		t.Fatalf("expected p0 restored, got progress=%d marks=%d hits=%d", p0.Progress, p0.Marks, p0.Hits)
	}
	if len(p0.History) != 0 {
		t.Fatalf("expected p0 history retracted, got %d", len(p0.History))
	}
	if stats := g.Stats[p0.ID]; stats.ThrowCount != 0 {
		t.Fatalf("expected p0 stats reverted, got %d throws", stats.ThrowCount)
	}
	if p1.Progress != 0 || p1.Hits != 0 {
		t.Fatal("expected p1 untouched")
	}

	// Undo restores the player to the end of their previous visit.
	// The retract left the clock on p1, so p1 throws first.
	atwThrow(t, g, "S1")  // p1 closes station 1
	g.EndTurn()           // commits p1's visit, rotates to p0
	atwThrow(t, g, "S1")  // p0 closes station 1
	atwThrow(t, g, "S19") // p0 misses station 2
	g.EndTurn()           // commits p0's visit, rotates to p1
	atwThrow(t, g, "S2")  // p1 closes station 2
	g.EndTurn()           // commits p1's visit, rotates to p0
	atwThrow(t, g, "S2")  // p0 closes station 2
	atwThrow(t, g, "S19") // p0 misses station 3
	g.EndTurn()           // commits p0's visit, rotates to p1

	if p0.Progress != 2 || len(g.Visits) != 4 {
		t.Fatalf("expected two visits per player, got progress=%d visits=%d", p0.Progress, len(g.Visits))
	}

	if err := g.UndoLastThrow(); err != nil {
		t.Fatalf("undo: %v", err)
	}
	if p0.Progress != 1 || p0.Hits != 1 {
		t.Fatalf("expected restore to the prior visit, got progress=%d hits=%d", p0.Progress, p0.Hits)
	}
	if len(g.Visits) != 3 {
		t.Fatalf("expected last visit retracted, got %d", len(g.Visits))
	}
	if len(p0.History) != 2 || p0.DartsUsed != 0 {
		t.Fatalf("expected history retracted, got %d entries %d darts", len(p0.History), p0.DartsUsed)
	}
	if stats := g.Stats[p0.ID]; stats.ThrowCount != 2 {
		t.Fatalf("expected p0 stats reverted, got %d throws", stats.ThrowCount)
	}
}

// --- Visit tally ---

func TestAtw_TallyVisits(t *testing.T) {
	visits := []AtwVisit{
		{Player: 0, Leg: 1, Step: 1, Hits: 1, Labels: []string{"S1", "S5", "S6"}},
		{Player: 1, Leg: 1, Step: 0, Hits: 0, Labels: []string{"S2", "S3", "S4"}},
		// Thrown from station 2, so not a bull round yet.
		{Player: 0, Leg: 1, Step: 20, Hits: 3, Labels: []string{"S20", "S7", "S8"}},
		// Previous visit left the player on the bull: this closes it out.
		{Player: 0, Leg: 1, Step: 21, Hits: 1, Labels: []string{"25"}, Done: true},
		// A new leg resets the station, so leg 2's bull visits count again.
		{Player: 0, Leg: 2, Step: 0, Hits: 0, Labels: []string{"S1", "S2", "S3"}},
		{Player: 0, Leg: 2, Step: 20, Hits: 3, Labels: []string{"S20", "S9", "S10"}},
		{Player: 0, Leg: 2, Step: 21, Hits: 2, Labels: []string{"25", "S11"}, Done: true},
	}

	got := TallyAtwVisits(visits, 0)
	want := AtwVisitTally{Visits: 6, Darts: 15, Hits: 10, BullRounds: 2}
	if got != want {
		t.Fatalf("player 0 tally = %+v, want %+v", got, want)
	}

	got = TallyAtwVisits(visits, 1)
	want = AtwVisitTally{Visits: 1, Darts: 3, Hits: 0, BullRounds: 0}
	if got != want {
		t.Fatalf("player 1 tally = %+v, want %+v", got, want)
	}
}

func TestAtw_TallyCountsStuckBullVisits(t *testing.T) {
	g := makeTestAtwGame(1, 1)
	// Clear stations 1-20 one hit per visit, landing exactly on the bull.
	for n := 1; n <= 20; n++ {
		atwThrow(t, g, labelForNumber(n))
		g.EndTurn()
	}
	// Two wasted visits on the bull, then close it out.
	atwThrow(t, g, "S20")
	atwThrow(t, g, "S19")
	atwThrow(t, g, "S18")
	g.EndTurn()
	atwThrow(t, g, "S17")
	atwThrow(t, g, "S16")
	atwThrow(t, g, "S15")
	g.EndTurn()
	atwThrow(t, g, "25")

	if !g.IsOver {
		t.Fatal("expected the bull to close the race")
	}
	got := TallyAtwVisits(g.Visits, 0)
	if got.BullRounds != 3 {
		t.Fatalf("expected the two stuck visits plus the close-out, got %+v", got)
	}
	if got.Visits != 23 || got.Darts != 27 || got.Hits != 21 {
		t.Fatalf("unexpected tally %+v", got)
	}
}

// --- RecomputeScores ---

func labelForNumber(n int) string {
	return "S" + string(rune('0'+n/10)) + string(rune('0'+n%10))
}

func TestAtw_RecomputeScores(t *testing.T) {
	g := makeTestAtwGame(1, 1)
	p := g.Players[0]

	for i := 1; i <= 3; i++ {
		atwThrow(t, g, labelForNumber(i))
	}
	g.EndTurn()
	atwThrow(t, g, "S4")
	atwThrow(t, g, "S5")

	// Uncommitted turn darts are not part of history yet.
	g.RecomputeScores()
	if p.Progress != 3 || p.Hits != 3 {
		t.Fatalf("expected replay from history, got progress=%d hits=%d", p.Progress, p.Hits)
	}

	g.EndTurn()
	g.RecomputeScores()
	if p.Progress != 5 || p.Hits != 5 {
		t.Fatalf("expected full replay, got progress=%d hits=%d", p.Progress, p.Hits)
	}
}

func TestAtw_RecomputeScoresMarksMode(t *testing.T) {
	g := makeTestAtwGame(1, 3)
	p := g.Players[0]

	atwThrow(t, g, "S1")
	atwThrow(t, g, "S1")
	g.EndTurn()
	atwThrow(t, g, "S1")
	atwThrow(t, g, "S1")

	// The uncommitted turn is not in history yet, so only its own visit replays.
	g.RecomputeScores()
	if p.Progress != 0 || p.Marks != 2 {
		t.Fatalf("expected committed replay, got progress=%d marks=%d", p.Progress, p.Marks)
	}
	if p.Hits != 2 {
		t.Fatalf("expected 2 hits, got %d", p.Hits)
	}

	// After the visit is committed, the third S1 closes station 1 and the
	// fourth misses station 2.
	g.EndTurn()
	g.RecomputeScores()
	if p.Progress != 1 || p.Marks != 0 {
		t.Fatalf("expected marks replay, got progress=%d marks=%d", p.Progress, p.Marks)
	}
	if p.Hits != 3 {
		t.Fatalf("expected 3 hits, got %d", p.Hits)
	}
}
