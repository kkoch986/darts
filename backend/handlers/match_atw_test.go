package handlers

import (
	"testing"

	"github.com/ken/darts-backend/engine"
)

func TestComputeMatchStatsAtwTallyCompleted(t *testing.T) {
	match := &engine.MatchState{
		ID:         "m-atw",
		Type:       "atw",
		Status:     "completed",
		TotalGames: 1,
		Players: []*engine.MatchPlayer{
			{ID: "p0", Name: "You"},
			{ID: "p1", Name: "Bot", IsBot: true},
		},
		// RecordLegWin copies the deciding leg's visits onto AtwVisits, so a
		// completed match tallies from AtwVisits alone.
		AtwVisits: []engine.AtwVisit{
			{Player: 0, Leg: 1, Step: 1, Hits: 1, Labels: []string{"S1", "S5", "S6"}},
			{Player: 1, Leg: 1, Step: 0, Hits: 0, Labels: []string{"S2", "S3", "S4"}},
			{Player: 0, Leg: 1, Step: 20, Hits: 3, Labels: []string{"S20", "S7", "S8"}},
			{Player: 0, Leg: 1, Step: 21, Hits: 1, Labels: []string{"25"}, Done: true},
		},
	}

	stats := computeMatchStats(match)
	if got := stats.Atw["p0"]; got != (engine.AtwVisitTally{Visits: 3, Darts: 7, Hits: 5, BullRounds: 1}) {
		t.Fatalf("p0 tally = %+v", got)
	}
	if got := stats.Atw["p1"]; got != (engine.AtwVisitTally{Visits: 1, Darts: 3, Hits: 0, BullRounds: 0}) {
		t.Fatalf("p1 tally = %+v", got)
	}
}

func TestComputeMatchStatsAtwTallyLiveLeg(t *testing.T) {
	g := &engine.AtwGameState{
		ID:   "g1",
		Type: "atw",
		Leg:  2,
		Players: []*engine.AtwPlayer{
			{ID: "p0", Name: "You"},
			{ID: "p1", Name: "Bot", IsBot: true},
		},
		Visits: []engine.AtwVisit{
			{Player: 0, Leg: 2, Step: 20, Hits: 3, Labels: []string{"S20", "S7", "S8"}},
			{Player: 0, Leg: 2, Step: 20, Hits: 0, Labels: []string{"S19", "S18", "S17"}},
		},
	}
	match := &engine.MatchState{
		ID:         "m-atw",
		Type:       "atw",
		Status:     "active",
		TotalGames: 3,
		Players: []*engine.MatchPlayer{
			{ID: "p0", Name: "You"},
			{ID: "p1", Name: "Bot", IsBot: true},
		},
		AtwVisits: []engine.AtwVisit{
			{Player: 0, Leg: 1, Step: 21, Hits: 1, Labels: []string{"25"}, Done: true},
		},
		CurrentGameState: g,
	}

	stats := computeMatchStats(match)
	// Leg 1's win resets the station, so only the stuck visit in leg 2 after
	// reaching the bull counts as a bull round.
	if got := stats.Atw["p0"]; got != (engine.AtwVisitTally{Visits: 3, Darts: 7, Hits: 4, BullRounds: 1}) {
		t.Fatalf("p0 tally = %+v", got)
	}
}
