package engine

import (
	"fmt"
	"time"

	"github.com/google/uuid"
)

// AtwPlayer is one racer in an around the world game.
type AtwPlayer struct {
	ID         string        `json:"id"`
	Name       string        `json:"name"`
	IsBot      bool          `json:"is_bot"`
	Difficulty string        `json:"difficulty,omitempty"`
	Progress   int           `json:"progress"`
	Marks      int           `json:"marks"`
	Hits       int           `json:"hits"`
	DartsUsed  int           `json:"darts_used"`
	TurnHits   int           `json:"turn_hits"`
	TurnDarts  []ThrowRecord `json:"turn_darts"`
	History    []ThrowRecord `json:"history"`
}

// AtwVisit is one committed three-dart visit of an around the world game.
type AtwVisit struct {
	Labels     []string `json:"labels"`
	Hits       int      `json:"hits"`
	Marks      int      `json:"marks"`
	Step       int      `json:"step"`
	Done       bool     `json:"done"`
	Leg        int      `json:"leg"`
	MarksAfter int      `json:"marks_after"`
	Player     int      `json:"player"`
}

// AtwVisitTally aggregates one player's committed around the world visits:
// how many visits they threw, the darts and hits in them, and how many
// visits were thrown at the bull — the rounds spent trying to close it out.
type AtwVisitTally struct {
	Visits     int `json:"visits"`
	Darts      int `json:"darts"`
	Hits       int `json:"hits"`
	BullRounds int `json:"bull_rounds"`
}

// TallyAtwVisits aggregates the given committed visits for one player. Pass
// the visits in throw order, across legs if the match ran several. A new leg
// resets the player's station, and a visit thrown while the player sits on
// the bull (station 20, per AtwHit) counts as a bull round.
func TallyAtwVisits(visits []AtwVisit, player int) AtwVisitTally {
	var t AtwVisitTally
	leg, station := 0, 0
	for _, v := range visits {
		if v.Player != player {
			continue
		}
		if v.Leg != leg {
			leg, station = v.Leg, 0
		}
		t.Visits++
		t.Darts += len(v.Labels)
		t.Hits += v.Hits
		if station >= 20 {
			t.BullRounds++
		}
		station = v.Step
	}
	return t
}

type AtwGameState struct {
	ID            string                `json:"id"`
	Type          string                `json:"type"`
	Players       []*AtwPlayer          `json:"players"`
	CurrentPlayer int                   `json:"current_player"`
	Round         int                   `json:"round"`
	MarksPer      int                   `json:"marks_per"`
	Leg           int                   `json:"leg"`
	Visits        []AtwVisit            `json:"visits"`
	IsOver        bool                  `json:"is_over"`
	Winner        *AtwPlayer            `json:"winner,omitempty"`
	CreatedAt     time.Time             `json:"created_at"`
	Stats         map[string]*GameStats `json:"stats"`
}

func NewAtwGame(players []*AtwPlayer, marksPer int) *AtwGameState {
	if marksPer != 3 {
		marksPer = 1
	}

	stats := make(map[string]*GameStats)
	for _, p := range players {
		p.Progress = 0
		p.Marks = 0
		p.Hits = 0
		p.TurnHits = 0
		stats[p.ID] = NewGameStats()
	}

	return &AtwGameState{
		ID:            uuid.New().String(),
		Type:          "atw",
		Players:       players,
		CurrentPlayer: 0,
		Round:         1,
		MarksPer:      marksPer,
		Leg:           1,
		CreatedAt:     time.Now(),
		Stats:         stats,
	}
}

func (g *AtwGameState) CurrentTurnPlayer() *AtwPlayer {
	return g.Players[g.CurrentPlayer]
}

// AtwHit reports whether a segment hits the station a player is on: the
// number itself (progress 0 targets 1), or any bull once at the final station.
func AtwHit(seg Segment, progress int) bool {
	if progress >= 20 {
		return seg.Type == OuterBull || seg.Type == Bullseye
	}
	return seg.Value == progress+1
}

// Throw records one dart in the current player's visit.
func (g *AtwGameState) Throw(seg Segment) error {
	if g.IsOver {
		return fmt.Errorf("game is over")
	}

	p := g.CurrentTurnPlayer()
	if p.DartsUsed >= 3 {
		return fmt.Errorf("turn complete, end turn first")
	}

	p.DartsUsed++
	score := SegmentScore(seg)
	record := ThrowRecord{
		Segment: seg,
		Label:   SegmentLabel(seg),
		Score:   score,
		Round:   g.Round,
		DartNum: p.DartsUsed,
	}

	if stats, ok := g.Stats[p.ID]; ok {
		stats.RecordThrow(record)
	}

	hit := AtwHit(seg, p.Progress)
	// Remember the pre-throw progress state so an undo can restore it.
	if g.MarksPer == 3 {
		record.PrevMarks = p.Marks
	} else {
		record.PrevMarks = p.Progress
	}

	if hit {
		p.Hits++
		p.TurnHits++
		record.ExtraScore = g.applyHit(p, seg)
	}
	p.TurnDarts = append(p.TurnDarts, record)

	if p.Progress >= 21 {
		// The player reached the bull and won this leg: their visit is final.
		g.commitVisit(p, true)
		p.TurnHits = 0
		g.IsOver = true
		g.Winner = p
	}

	return nil
}

// commitVisit appends the current turn as a visit and flushes its darts into
// the player's own history.
func (g *AtwGameState) commitVisit(p *AtwPlayer, done bool) {
	visit := AtwVisit{
		Labels:     make([]string, 0, len(p.TurnDarts)),
		Hits:       p.TurnHits,
		Step:       p.Progress,
		Done:       done,
		Leg:        g.Leg,
		MarksAfter: p.Marks,
		Player:     g.CurrentPlayer,
	}
	for _, r := range p.TurnDarts {
		visit.Labels = append(visit.Labels, r.Label)
		visit.Marks += r.ExtraScore
	}
	g.Visits = append(g.Visits, visit)

	if len(p.TurnDarts) > 0 {
		p.History = append(p.History, p.TurnDarts...)
	}
	p.TurnDarts = nil
}

// revertThrowStats undoes one dart's stats recording, mirroring RecordThrow.
func revertThrowStats(stats *GameStats, last ThrowRecord) {
	if stats == nil {
		return
	}
	label := last.Label
	if last.Segment.Type == Single && last.Segment.Value > 0 && last.Segment.Value != 25 {
		label = last.Segment.RawLabel
	}
	if label == "" {
		label = last.Label
	}
	if stats.SegmentHits[label] > 0 {
		stats.SegmentHits[label]--
	}
	typeName := "single"
	switch last.Segment.Type {
	case Double:
		typeName = "double"
	case Triple:
		typeName = "triple"
	case OuterBull:
		typeName = "outer_bull"
	case Bullseye:
		typeName = "bullseye"
	}
	if stats.TypeHits[typeName] > 0 {
		stats.TypeHits[typeName]--
	}
	if stats.ThrowCount > 0 {
		stats.ThrowCount--
	}
	if stats.TotalScore >= last.Score {
		stats.TotalScore -= last.Score
	}
}

// UndoLastThrow removes the last recorded throw. It also supports retracting
// the previous player's just-committed visit when the caller has no throws of
// their own yet.
func (g *AtwGameState) UndoLastThrow() error {
	n := len(g.Players)
	p := g.CurrentTurnPlayer()
	if len(p.TurnDarts) == 0 {
		return g.undoLastVisit(n)
	}

	last := p.TurnDarts[len(p.TurnDarts)-1]
	p.TurnDarts = p.TurnDarts[:len(p.TurnDarts)-1]
	p.DartsUsed--

	hit := false
	if g.MarksPer == 3 {
		hit = last.ExtraScore > 0
		if hit {
			if last.PrevMarks+last.ExtraScore >= 3 {
				p.Progress--
			}
			p.Marks = last.PrevMarks
		}
	} else {
		hit = last.PrevMarks != p.Progress
		if hit {
			p.Progress = last.PrevMarks
		}
	}
	if hit {
		p.Hits--
		p.TurnHits--
	}
	if stats, ok := g.Stats[p.ID]; ok {
		revertThrowStats(stats, last)
	}

	return nil
}

// undoLastVisit retracts a just-committed visit: the previous player's, or,
// after a mid-turn leg win, the current player's own final visit.
func (g *AtwGameState) undoLastVisit(n int) error {
	idx := (g.CurrentPlayer - 1 + n) % n
	// A leg winner committed their own final visit and the turn never rotated,
	// so the last visit belongs to the current player in that case.
	if len(g.Visits) > 0 && g.Visits[len(g.Visits)-1].Player == g.CurrentPlayer {
		idx = g.CurrentPlayer
	}
	p := g.Players[idx]

	if len(g.Visits) == 0 || g.Visits[len(g.Visits)-1].Player != idx {
		return fmt.Errorf("no throw to undo")
	}
	visit := g.Visits[len(g.Visits)-1]
	g.Visits = g.Visits[:len(g.Visits)-1]

	if idx == g.CurrentPlayer {
		// Retracting an own mid-turn visit: the player is still on the clock.
		p.DartsUsed -= len(visit.Labels)
		if p.DartsUsed < 0 {
			p.DartsUsed = 0
		}
	}

	// Restore the player to the end of their previous visit.
	p.Progress, p.Marks = 0, 0
	for i := len(g.Visits) - 1; i >= 0; i-- {
		if g.Visits[i].Player == idx {
			p.Progress = g.Visits[i].Step
			p.Marks = g.Visits[i].MarksAfter
			break
		}
	}
	p.Hits -= visit.Hits

	if removed := len(visit.Labels); removed > 0 {
		if removed > len(p.History) {
			removed = len(p.History)
		}
		if stats, ok := g.Stats[p.ID]; ok {
			for _, r := range p.History[len(p.History)-removed:] {
				revertThrowStats(stats, r)
			}
		}
		p.History = p.History[:len(p.History)-removed]
	}

	if visit.Done {
		g.IsOver = false
		g.Winner = nil
	}

	return nil
}

// applyHit advances a player's race past one hit segment and returns the marks
// gained toward closing the current number.
func (g *AtwGameState) applyHit(p *AtwPlayer, seg Segment) int {
	if g.MarksPer != 3 {
		p.Progress++
		return 0
	}

	gained := MarksForSegment(seg)
	if seg.Type == OuterBull || seg.Type == Bullseye {
		// Bull always closes out the final station.
		gained = 3 - p.Marks
	} else if max := 3 - p.Marks; gained > max {
		gained = max
	}
	p.Marks += gained
	if p.Marks >= 3 {
		p.Progress++
		p.Marks = 0
	}
	return gained
}

// RecomputeScores derives every player's race position from their own history.
func (g *AtwGameState) RecomputeScores() {
	for _, p := range g.Players {
		progress := 0
		marks := 0
		hits := 0
		state := &AtwPlayer{Progress: progress, Marks: marks}
		for _, r := range p.History {
			if progress >= 21 {
				break
			}
			if AtwHit(r.Segment, progress) {
				g.applyHit(state, r.Segment)
				progress = state.Progress
				marks = state.Marks
				hits++
			}
		}
		p.Progress = progress
		p.Marks = marks
		p.Hits = hits
	}
}

// EndTurn commits the current visit and passes the throw to the next player.
func (g *AtwGameState) EndTurn() {
	if g.IsOver {
		// A leg win already committed its final visit; the turn is over.
		return
	}
	p := g.CurrentTurnPlayer()
	if len(p.TurnDarts) > 0 {
		g.commitVisit(p, false)
	}
	p.TurnHits = 0
	p.DartsUsed = 0

	g.CurrentPlayer = (g.CurrentPlayer + 1) % len(g.Players)
	if g.CurrentPlayer == 0 {
		g.Round++
	}
}
