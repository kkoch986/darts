package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/ken/darts-backend/engine"
)

/* ---------- 301 practice drill ---------- */

// The 301 drill is a solo X01 game: throw from 301 down to zero, finishing
// on a double. The engine's X01 rules own the scoring and bust logic; this
// file adds the drill's own bookkeeping — committed visits, busts, scoreless
// visits, and the 3-/1-dart averages — derived from the game state so a
// resumed session rebuilds identically.

// x01DrillScore is the fixed starting score of the drill.
const x01DrillScore = 301

var x01DrillGames = make(map[string]*engine.X01GameState)

// x01LeavesOne matches the engine's "leaves 1" bust error without catching
// "leaves 12"-style scores.
var x01LeavesOne = regexp.MustCompile(`leaves 1\b`)

type StartX01PracticeRequest struct{}

// X01DrillVisit is one committed visit: the darts thrown, what the visit
// scored (zero when busted), and the score remaining afterwards.
type X01DrillVisit struct {
	Darts     []string `json:"darts"`
	Score     int      `json:"score"`
	Remaining int      `json:"remaining"`
	Bust      bool     `json:"bust"`
}

// X01DrillState is the render shape of a solo 301 run. Visits counts
// committed visits; ZeroVisits counts scoreless (non-bust) visits — busts
// are tracked separately.
type X01DrillState struct {
	StartingScore int             `json:"starting_score"`
	Remaining     int             `json:"remaining"`
	Scored        int             `json:"scored"`
	Darts         int             `json:"darts"`
	Visits        int             `json:"visits"`
	Busts         int             `json:"busts"`
	ZeroVisits    int             `json:"zero_visits"`
	Avg3          float64         `json:"avg3"`
	Avg1          float64         `json:"avg1"`
	Visit         []string        `json:"visit"`
	History       []X01DrillVisit `json:"history"`
	Finished      bool            `json:"finished"`
	Message       string          `json:"message"`
	Advice        *engine.Advice  `json:"advice,omitempty"`
}

type X01DrillResponse struct {
	PracticeID string         `json:"practice_id"`
	State      *X01DrillState `json:"state"`
	Result     string         `json:"result,omitempty"`
	Error      string         `json:"error,omitempty"`
}

// x01DrillState flattens the X01 game into the drill's render shape: it
// replays the committed dart history into visits (a visit ends on its third
// dart or on a bust), tallies busts and scoreless visits, and computes the
// running averages over every dart thrown.
func x01DrillState(g *engine.X01GameState) *X01DrillState {
	p := g.CurrentTurnPlayer()
	st := &X01DrillState{
		StartingScore: g.StartingScore,
		Remaining:     p.Score,
		Darts:         len(p.History) + len(p.TurnDarts),
		Scored:        g.StartingScore - p.Score,
		Visit:         []string{},
		History:       []X01DrillVisit{},
		Finished:      g.IsOver,
		Advice:        g.Advice,
	}
	if st.Darts > 0 {
		st.Avg3 = float64(st.Scored) * 3 / float64(st.Darts)
		st.Avg1 = float64(st.Scored) / float64(st.Darts)
	}

	remaining := g.StartingScore
	var darts []string
	score := 0
	flush := func(bust bool) {
		st.Visits++
		if bust {
			st.Busts++
		} else if score == 0 {
			st.ZeroVisits++
		}
		if !bust {
			remaining -= score
		}
		st.History = append(st.History, X01DrillVisit{
			Darts: darts, Score: score, Remaining: remaining, Bust: bust,
		})
		darts, score = nil, 0
	}
	for _, rec := range p.History {
		if rec.Busted {
			// Bust darts keep their segment but score nothing and revert
			// the visit; show the dart that was actually thrown.
			darts = append(darts, engine.SegmentLabel(rec.Segment))
			flush(true)
			continue
		}
		score += rec.Score
		darts = append(darts, rec.Label)
		if rec.DartNum >= 3 {
			flush(false)
		}
	}
	// A checkout can land before the third dart: with the drill over, any
	// darts left open are that final, completed visit.
	if g.IsOver && len(darts) > 0 {
		flush(false)
	}
	for _, rec := range p.TurnDarts {
		st.Visit = append(st.Visit, rec.Label)
	}
	return st
}

// x01DrillThrow applies one dart to the drill and commits the visit when the
// third dart lands, the visit busts, or the drill is checked out. It reports
// what the throw did: "continue", "bust", "checkout", or "" when the drill
// is already over.
func x01DrillThrow(g *engine.X01GameState, seg engine.Segment) (string, error) {
	if g.IsOver {
		return "", nil
	}
	throwErr := g.Throw(seg)
	result := "continue"
	if throwErr != nil {
		result = "bust"
	} else if g.IsOver {
		result = "checkout"
	}

	// Auto-end the turn after 3 darts or a checkout. Busts stay open so the
	// player can undo the last dart or end the turn explicitly.
	p := g.CurrentTurnPlayer()
	if result == "checkout" || (!p.Busted && p.DartsUsed >= 3) {
		g.EndTurn()
		g.RecomputeScores()
	}
	refreshGameAdvice(g)
	return result, throwErr
}

// x01DrillMessage builds the play-note line for a throw result.
func reopenX01LastVisit(g *engine.X01GameState) error {
	p := g.CurrentTurnPlayer()
	if len(p.TurnDarts) > 0 || len(p.History) == 0 {
		return fmt.Errorf("nothing to undo")
	}
	lastRound := p.History[len(p.History)-1].Round
	start := len(p.History)
	for start > 0 && p.History[start-1].Round == lastRound {
		start--
		if p.History[start].DartNum == 1 {
			break
		}
	}
	visit := make([]engine.ThrowRecord, len(p.History)-start)
	copy(visit, p.History[start:])
	p.History = p.History[:start]

	g.IsOver = false
	g.Winner = nil
	if g.Round > lastRound {
		g.Round = lastRound
	}

	// Score at turn start = starting score minus scored history before this visit.
	score := g.StartingScore
	for _, d := range p.History {
		score -= d.Score
	}
	p.ScoreAtTurnStart = score
	p.Score = score
	p.TurnDarts = visit
	p.DartsUsed = len(visit)
	p.Busted = false
	p.TurnScore = 0

	turnScore := 0
	busted := false
	for _, d := range visit {
		if d.Busted {
			busted = true
			turnScore = 0
		} else {
			turnScore += d.Score
		}
	}
	p.Busted = busted
	if busted {
		p.Score = p.ScoreAtTurnStart
		p.TurnScore = 0
	} else {
		p.Score = p.ScoreAtTurnStart - turnScore
		p.TurnScore = turnScore
	}
	return nil
}

func undoX01Practice(g *engine.X01GameState) error {
	wasOver := g.IsOver
	winner := g.Winner
	if g.IsOver {
		g.IsOver = false
		g.Winner = nil
	}
	err := g.UndoLastThrow()
	if err == nil {
		refreshGameAdvice(g)
		return nil
	}
	if err.Error() == "nothing to undo" {
		// restore over state before reopen attempt if needed
		g.IsOver = wasOver
		g.Winner = winner
		if err2 := reopenX01LastVisit(g); err2 != nil {
			return err
		}
		if err3 := g.UndoLastThrow(); err3 != nil {
			return err3
		}
		refreshGameAdvice(g)
		return nil
	}
	// restore if we cleared over but couldn't undo
	g.IsOver = wasOver
	g.Winner = winner
	return err
}

func x01DrillMessage(result string, throwErr error, st *X01DrillState) string {
	switch result {
	case "bust":
		head := "Bust — that goes below zero."
		msg := errText(throwErr)
		switch {
		case strings.Contains(msg, "must checkout on a double"):
			head = "Bust — you must finish on a double."
		case x01LeavesOne.MatchString(msg):
			head = "Bust — you can't leave 1."
		}
		return fmt.Sprintf("%s Score restored to %d.", head, st.Remaining)
	case "checkout":
		darts := "darts"
		if st.Darts == 1 {
			darts = "dart"
		}
		return fmt.Sprintf("Checked out in %d %s.", st.Darts, darts)
	case "continue":
		if len(st.Visit) > 0 {
			return ""
		}
		if n := len(st.History); n > 0 && st.History[n-1].Score == 0 {
			return "Visit complete — no score. Next dart opens a new visit."
		}
		return "Visit complete — next dart opens a new visit."
	}
	return ""
}

func StartX01Practice(w http.ResponseWriter, r *http.Request) {
	var req StartX01PracticeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	player := &engine.X01Player{
		ID:   uuid.New().String(),
		Name: "You",
	}
	game := engine.NewX01Game(engine.X01Config{StartingScore: x01DrillScore}, []*engine.X01Player{player})
	refreshGameAdvice(game)

	pid := uuid.New().String()
	practiceMu.Lock()
	x01DrillGames[pid] = game
	savePractice(pid, practiceKindX01, game)
	practiceMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(X01DrillResponse{PracticeID: pid, State: x01DrillState(game)})
}

func X01PracticeUndo(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	game, ok := x01DrillGames[id]
	practiceMu.RUnlock()
	if !ok {
		game = &engine.X01GameState{}
		if !loadPractice(id, practiceKindX01, game) {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		refreshGameAdvice(game)
		practiceMu.Lock()
		x01DrillGames[id] = game
		practiceMu.Unlock()
	}

	if err := undoX01Practice(game); err != nil {
		st := x01DrillState(game)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(X01DrillResponse{PracticeID: id, State: st, Error: err.Error()})
		return
	}

	st := x01DrillState(game)
	st.Message = "Last dart undone."
	savePractice(id, practiceKindX01, game)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(X01DrillResponse{PracticeID: id, State: st})
}

func X01PracticeEndTurn(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	game, ok := x01DrillGames[id]
	practiceMu.RUnlock()
	if !ok {
		game = &engine.X01GameState{}
		if !loadPractice(id, practiceKindX01, game) {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		refreshGameAdvice(game)
		practiceMu.Lock()
		x01DrillGames[id] = game
		practiceMu.Unlock()
	}

	if !game.IsOver {
		p := game.CurrentTurnPlayer()
		if p.Busted || p.DartsUsed >= 3 {
			game.EndTurn()
			game.RecomputeScores()
			refreshGameAdvice(game)
		}
	}
	st := x01DrillState(game)
	st.Message = "Visit complete — next dart opens a new visit."
	savePractice(id, practiceKindX01, game)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(X01DrillResponse{PracticeID: id, State: st})
}

func X01PracticeThrow(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	game, ok := x01DrillGames[id]
	practiceMu.RUnlock()
	if !ok {
		game = &engine.X01GameState{}
		if !loadPractice(id, practiceKindX01, game) {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		refreshGameAdvice(game)
		practiceMu.Lock()
		x01DrillGames[id] = game
		practiceMu.Unlock()
	}

	var req SegmentThrowRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	result, throwErr := "", error(nil)
	if !game.IsOver {
		seg, err := engine.ParseSegment(req.Segment)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		result, throwErr = x01DrillThrow(game, seg)
	}

	st := x01DrillState(game)
	st.Message = x01DrillMessage(result, throwErr, st)
	savePractice(id, practiceKindX01, game)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(X01DrillResponse{
		PracticeID: id,
		State:      st,
		Result:     result,
		Error:      errText(throwErr),
	})
}
