package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/ken/darts-backend/db"
	"github.com/ken/darts-backend/engine"
)

var (
	practiceGames = make(map[string]*engine.X01GameState)
	targetGames   = make(map[string]*TargetPracticeState)
	atwGames      = make(map[string]*engine.AtwGameState)
	cricketGames  = make(map[string]*cricketDrillSession)
	practiceMu    sync.RWMutex
)

const (
	practiceKindCheckout = "checkout"
	practiceKindX01      = "x01"
	practiceKindTarget   = "target"
	practiceKindAtw      = "atw"
	practiceKindCricket  = "cricket"
	practiceKindBobs27   = "bobs27"
)

func savePractice(id, kind string, v any) {
	if db.DB == nil {
		return
	}
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	_ = db.SavePracticeSession(id, kind, string(b))
}

// DeletePracticeSession removes a persisted practice drill session (any kind)
// and drops its in-memory state, so finished or abandoned drills can be
// cleaned up from history. It is safe to call for ids that do not exist.
func DeletePracticeSession(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if db.DB != nil {
		if err := db.DeletePracticeSession(id); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	practiceMu.Lock()
	delete(practiceGames, id)
	delete(x01DrillGames, id)
	delete(targetGames, id)
	delete(atwGames, id)
	delete(cricketGames, id)
	delete(bobs27Games, id)
	practiceMu.Unlock()
	w.WriteHeader(http.StatusNoContent)
}

func loadPractice(id, wantKind string, dst any) bool {
	if db.DB == nil {
		return false
	}
	kind, raw, ok := db.LoadPracticeSession(id)
	if !ok || kind != wantKind || raw == "" {
		return false
	}
	return json.Unmarshal([]byte(raw), dst) == nil
}

// SegmentThrowRequest is one dart of a segment-throwing drill.
type SegmentThrowRequest struct {
	Segment string `json:"segment"`
}

type StartCheckoutPracticeRequest struct {
	StartingScore int `json:"starting_score"`
}

type CheckoutPracticeResponse struct {
	PracticeID    string               `json:"practice_id"`
	StartingScore int                  `json:"starting_score"`
	State         *engine.X01GameState `json:"state"`
	Result        string               `json:"result,omitempty"`
	Error         string               `json:"error,omitempty"`
}

type CheckoutThrowRequest struct {
	Segment string `json:"segment"`
}

func StartCheckoutPractice(w http.ResponseWriter, r *http.Request) {
	var req StartCheckoutPracticeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	if req.StartingScore < 2 || req.StartingScore > 170 {
		http.Error(w, "starting score must be between 2 and 170", http.StatusBadRequest)
		return
	}

	player := &engine.X01Player{
		ID:   uuid.New().String(),
		Name: "You",
	}
	game := engine.NewX01Game(engine.X01Config{StartingScore: req.StartingScore}, []*engine.X01Player{player})
	// Override the player score to the requested starting score for checkout practice
	game.Players[0].Score = req.StartingScore
	refreshGameAdvice(game)

	pid := uuid.New().String()
	practiceMu.Lock()
	practiceGames[pid] = game
	savePractice(pid, practiceKindCheckout, game)
	practiceMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(CheckoutPracticeResponse{
		PracticeID:    pid,
		StartingScore: req.StartingScore,
		State:         game,
	})
}

func CheckoutPracticeThrow(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	game, ok := practiceGames[id]
	practiceMu.RUnlock()
	if !ok {
		game = &engine.X01GameState{}
		if !loadPractice(id, practiceKindCheckout, game) {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		refreshGameAdvice(game)
		practiceMu.Lock()
		practiceGames[id] = game
		practiceMu.Unlock()
	}

	var req CheckoutThrowRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	seg, err := engine.ParseSegment(req.Segment)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	result := "continue"
	throwErr := game.Throw(seg)
	if throwErr != nil {
		result = "bust"
	} else if game.IsOver {
		result = "checkout"
	}

	// Auto-end turn after 3 darts or bust/over
	p := game.CurrentTurnPlayer()
	if p.DartsUsed >= 3 || result == "bust" || result == "checkout" {
		game.EndTurn()
		game.RecomputeScores()
	}
	refreshGameAdvice(game)
	savePractice(id, practiceKindCheckout, game)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(CheckoutPracticeResponse{
		PracticeID:    id,
		StartingScore: game.StartingScore,
		State:         game,
		Result:        result,
		Error:         errText(throwErr),
	})
}

func CheckoutPracticeUndo(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	game, ok := practiceGames[id]
	practiceMu.RUnlock()
	if !ok {
		game = &engine.X01GameState{}
		if !loadPractice(id, practiceKindCheckout, game) {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		refreshGameAdvice(game)
		practiceMu.Lock()
		practiceGames[id] = game
		practiceMu.Unlock()
	}

	if err := undoX01Practice(game); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(CheckoutPracticeResponse{PracticeID: id, StartingScore: game.StartingScore, State: game, Error: err.Error()})
		return
	}
	savePractice(id, practiceKindCheckout, game)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(CheckoutPracticeResponse{
		PracticeID:    id,
		StartingScore: game.StartingScore,
		State:         game,
	})
}

func errText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

/* ---------- target practice drill ---------- */

type StartTargetPracticeRequest struct {
	Target string `json:"target"`
	Darts  int    `json:"darts"`
}

// TargetPracticeState tracks a self-reported target practice session:
// only hits and misses are thrown, the drill counts streaks over a
// fixed dart budget.
type TargetPracticeState struct {
	Target   string         `json:"target"`
	Darts    int            `json:"darts"`
	Done     int            `json:"done"`
	Hits     int            `json:"hits"`
	Streak   int            `json:"streak"`
	Best     int            `json:"best"`
	Current  []int          `json:"current"`
	History  []int          `json:"history,omitempty"`
	Heatmap  []AtwHeatVisit `json:"heatmap,omitempty"`
	Finished bool           `json:"finished"`
	Message  string         `json:"message"`
}

type TargetPracticeResponse struct {
	PracticeID string               `json:"practice_id"`
	State      *TargetPracticeState `json:"state"`
}

type DrillThrowRequest struct {
	Hit bool `json:"hit"`
}

func StartTargetPractice(w http.ResponseWriter, r *http.Request) {
	var req StartTargetPracticeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	req.Target = strings.TrimSpace(req.Target)
	if req.Target == "" || len(req.Target) > 16 {
		http.Error(w, "target segment is required", http.StatusBadRequest)
		return
	}

	if req.Darts == 0 {
		req.Darts = 21
	}
	if req.Darts < 1 || req.Darts > 1000 {
		http.Error(w, "darts must be between 1 and 1000", http.StatusBadRequest)
		return
	}
	if req.Darts%3 != 0 {
		http.Error(w, "darts must be a multiple of 3 (complete visits)", http.StatusBadRequest)
		return
	}

	state := &TargetPracticeState{
		Target:  req.Target,
		Darts:   req.Darts,
		Current: []int{},
	}
	state.syncHeatmap()

	id := uuid.New().String()
	practiceMu.Lock()
	targetGames[id] = state
	savePractice(id, practiceKindTarget, state)
	practiceMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(TargetPracticeResponse{PracticeID: id, State: state})
}

func TargetPracticeUndo(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	state, ok := targetGames[id]
	practiceMu.RUnlock()
	if !ok {
		state = &TargetPracticeState{}
		if !loadPractice(id, practiceKindTarget, state) {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		state.syncHeatmap()
		practiceMu.Lock()
		targetGames[id] = state
		practiceMu.Unlock()
	}

	if err := state.UndoLastThrow(); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(TargetPracticeResponse{PracticeID: id, State: state})
		return
	}
	state.Message = "Last dart undone."
	savePractice(id, practiceKindTarget, state)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(TargetPracticeResponse{PracticeID: id, State: state})
}

func TargetPracticeThrow(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	state, ok := targetGames[id]
	practiceMu.RUnlock()
	if !ok {
		state = &TargetPracticeState{}
		if !loadPractice(id, practiceKindTarget, state) {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		state.syncHeatmap()
		practiceMu.Lock()
		targetGames[id] = state
		practiceMu.Unlock()
	}

	var req DrillThrowRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	state.ThrowHit(req.Hit)
	savePractice(id, practiceKindTarget, state)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(TargetPracticeResponse{PracticeID: id, State: state})
}

func targetHeatmap(history []int) []AtwHeatVisit {
	rows := make([]AtwHeatVisit, 0, (len(history)+2)/3)
	for i, v := range history {
		if i%3 == 0 {
			rows = append(rows, AtwHeatVisit{Station: strconv.Itoa(i/3 + 1)})
		}
		result := "miss"
		if v == 1 {
			result = "hit"
		}
		row := &rows[len(rows)-1]
		row.Results = append(row.Results, result)
	}
	return rows
}

func (s *TargetPracticeState) syncHeatmap() {
	h := s.History
	if len(h) == 0 && len(s.Current) > 0 {
		h = s.Current
	}
	s.Heatmap = targetHeatmap(h)
}

// ThrowHit applies one self-reported target practice dart: a completed
// 3-dart visit starts a new one, misses reset the hit streak, and
// throws after the dart budget is spent are ignored.
func (s *TargetPracticeState) ThrowHit(hit bool) {
	if s.Finished {
		return
	}
	if len(s.Current) >= 3 {
		s.Current = []int{}
	}
	v := 0
	if hit {
		v = 1
	}
	s.Done++
	s.History = append(s.History, v)
	if hit {
		s.Current = append(s.Current, 1)
		s.Hits++
		s.Streak++
		if s.Streak > s.Best {
			s.Best = s.Streak
		}
	} else {
		s.Current = append(s.Current, 0)
		s.Streak = 0
	}
	s.Message = ""
	if len(s.Current) >= 3 {
		s.Message = "Visit complete — next dart opens a new visit."
	}
	if s.Done >= s.Darts {
		s.Finished = true
	}
	s.syncHeatmap()
}

// UndoLastThrow removes the last recorded dart and rebuilds the derived state.
func (s *TargetPracticeState) UndoLastThrow() error {
	if len(s.History) == 0 {
		// Back-compat: allow undoing within the current visit only.
		if len(s.Current) == 0 {
			return fmt.Errorf("nothing to undo")
		}
		s.Current = s.Current[:len(s.Current)-1]
		if s.Done > 0 {
			s.Done--
		}
		s.rebuildFromHistory()
		return nil
	}
	s.History = s.History[:len(s.History)-1]
	s.rebuildFromHistory()
	return nil
}

func (s *TargetPracticeState) rebuildFromHistory() {
	s.Done = len(s.History)
	s.Hits = 0
	s.Streak = 0
	s.Best = 0
	s.Current = []int{}
	s.Finished = false
	s.Message = ""
	for i, v := range s.History {
		if i%3 == 0 {
			s.Current = []int{}
		}
		s.Current = append(s.Current, v)
		if v == 1 {
			s.Hits++
			s.Streak++
			if s.Streak > s.Best {
				s.Best = s.Streak
			}
		} else {
			s.Streak = 0
		}
	}
	if len(s.Current) >= 3 && s.Done < s.Darts {
		s.Message = "Visit complete — next dart opens a new visit."
	}
	if s.Done >= s.Darts && s.Darts > 0 {
		s.Finished = true
	}
	s.syncHeatmap()
}

/* ---------- around the world drill ---------- */

type StartAtwPracticeRequest struct {
	MarksPer int `json:"marks_per"`
}

// AtwHeatVisit is one row of the drill heatmap: the station the visit was
// thrown at plus up to three dart results. In 1-mark mode results are
// "hit"/"miss"; in 3-mark mode they are "single"/"double"/"triple"/"miss".
type AtwHeatVisit struct {
	Station string   `json:"station"`
	Results []string `json:"results"`
}

// AtwPracticeState is the render shape of a solo around the world drill:
// the engine race lives in an AtwGameState, this flattens it for the UI.
type AtwPracticeState struct {
	MarksPer   int            `json:"marks_per"`
	Progress   int            `json:"progress"`
	Marks      int            `json:"marks"`
	Target     string         `json:"target"`
	Hits       int            `json:"hits"`
	Darts      int            `json:"darts"`
	Visits     int            `json:"visits"`
	BullRounds int            `json:"bull_rounds"`
	Visit      []string       `json:"visit"`
	Heatmap    []AtwHeatVisit `json:"heatmap"`
	Finished   bool           `json:"finished"`
	Message    string         `json:"message"`
}

type AtwPracticeResponse struct {
	PracticeID string            `json:"practice_id"`
	State      *AtwPracticeState `json:"state"`
}

func atwStationLabel(progress int) string {
	if progress >= 20 {
		return "Bull"
	}
	return strconv.Itoa(progress + 1)
}

// atwHeatmap replays the drill's darts and groups them into visits of three,
// one heatmap row each. The in-progress visit is the final row.
func atwHeatmap(g *engine.AtwGameState) []AtwHeatVisit {
	p := g.CurrentTurnPlayer()
	darts := make([]engine.Segment, 0, len(p.History)+len(p.TurnDarts))
	for _, r := range p.History {
		darts = append(darts, r.Segment)
	}
	for _, r := range p.TurnDarts {
		darts = append(darts, r.Segment)
	}

	rows := make([]AtwHeatVisit, 0, (len(darts)+2)/3)
	progress, marks := 0, 0
	for i, seg := range darts {
		if i%3 == 0 {
			rows = append(rows, AtwHeatVisit{Station: atwStationLabel(progress)})
		}
		result := "miss"
		if engine.AtwHit(seg, progress) {
			result = "hit"
			if g.MarksPer == 3 {
				switch seg.Type {
				case engine.Double:
					result = "double"
				case engine.Triple:
					result = "triple"
				default:
					// singles and any bull at the final station score one mark
					result = "single"
				}
			}
			if g.MarksPer != 3 {
				progress++
			} else if seg.Type == engine.OuterBull || seg.Type == engine.Bullseye {
				// a bull always closes out the station
				progress, marks = progress+1, 0
			} else {
				marks += engine.MarksForSegment(seg)
				if marks >= 3 {
					progress, marks = progress+1, 0
				}
			}
		}
		row := &rows[len(rows)-1]
		row.Results = append(row.Results, result)
	}
	return rows
}

func atwDrillState(g *engine.AtwGameState) *AtwPracticeState {
	p := g.CurrentTurnPlayer()
	st := &AtwPracticeState{
		MarksPer: g.MarksPer,
		Progress: p.Progress,
		Marks:    p.Marks,
		Target:   atwStationLabel(p.Progress),
		Hits:     p.Hits,
		Darts:    len(p.History) + len(p.TurnDarts),
		// The engine commits every visit (EndTurn, or the winning dart), so
		// the committed list is the drill's running visit count.
		Visits: len(g.Visits),
		// Rounds thrown at the bull station — how long the close-out ran.
		BullRounds: engine.TallyAtwVisits(g.Visits, g.CurrentPlayer).BullRounds,
		Visit:      []string{},
		Heatmap:    atwHeatmap(g),
		Finished:   g.IsOver,
	}
	for _, r := range p.TurnDarts {
		st.Visit = append(st.Visit, r.Label)
	}
	if g.IsOver {
		st.Message = fmt.Sprintf("Board cleared — %d darts.", st.Darts)
	}
	return st
}

func StartAtwPractice(w http.ResponseWriter, r *http.Request) {
	var req StartAtwPracticeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	player := &engine.AtwPlayer{ID: uuid.New().String(), Name: "You"}
	game := engine.NewAtwGame([]*engine.AtwPlayer{player}, req.MarksPer)

	pid := uuid.New().String()
	practiceMu.Lock()
	atwGames[pid] = game
	savePractice(pid, practiceKindAtw, game)
	practiceMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(AtwPracticeResponse{PracticeID: pid, State: atwDrillState(game)})
}

func reopenAtwLastVisit(g *engine.AtwGameState) error {
	p := g.CurrentTurnPlayer()
	if len(p.TurnDarts) > 0 {
		return fmt.Errorf("nothing to undo")
	}
	if len(g.Visits) == 0 || len(p.History) == 0 {
		return fmt.Errorf("nothing to undo")
	}
	last := g.Visits[len(g.Visits)-1]
	if last.Player != g.CurrentPlayer {
		// solo practice should only have player 0
		return fmt.Errorf("nothing to undo")
	}
	n := len(last.Labels)
	if n <= 0 || n > len(p.History) {
		return fmt.Errorf("nothing to undo")
	}

	// Remove last visit record and move its darts back into the current turn.
	g.Visits = g.Visits[:len(g.Visits)-1]
	darts := make([]engine.ThrowRecord, n)
	copy(darts, p.History[len(p.History)-n:])
	p.History = p.History[:len(p.History)-n]
	p.TurnDarts = darts
	p.DartsUsed = len(darts)
	p.TurnHits = last.Hits

	// Restore progress/marks to the start of that visit.
	p.Progress, p.Marks = 0, 0
	for i := len(g.Visits) - 1; i >= 0; i-- {
		if g.Visits[i].Player == g.CurrentPlayer {
			p.Progress = g.Visits[i].Step
			p.Marks = g.Visits[i].MarksAfter
			break
		}
	}

	// Recompute from remaining history + reopened turn to be safe.
	// (Progress/marks already restored to pre-visit; TurnDarts will be undone one by one.)
	g.IsOver = false
	g.Winner = nil
	if !last.Done && g.Round > 1 && len(g.Players) == 1 {
		// EndTurn() incremented Round when wrapping to player 0.
		g.Round--
	}
	return nil
}

func undoAtwPractice(g *engine.AtwGameState) error {
	err := g.UndoLastThrow()
	if err == nil {
		return nil
	}
	// If the visit was auto-committed, reopen it then undo one dart.
	if err := reopenAtwLastVisit(g); err != nil {
		return fmt.Errorf("nothing to undo")
	}
	return g.UndoLastThrow()
}

func AtwPracticeUndo(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	game, ok := atwGames[id]
	practiceMu.RUnlock()
	if !ok {
		game = &engine.AtwGameState{}
		if !loadPractice(id, practiceKindAtw, game) {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		practiceMu.Lock()
		atwGames[id] = game
		practiceMu.Unlock()
	}

	if err := undoAtwPractice(game); err != nil {
		st := atwDrillState(game)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(AtwPracticeResponse{PracticeID: id, State: st})
		return
	}

	st := atwDrillState(game)
	st.Message = "Last dart undone."
	savePractice(id, practiceKindAtw, game)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(AtwPracticeResponse{PracticeID: id, State: st})
}

func AtwPracticeThrow(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	game, ok := atwGames[id]
	practiceMu.RUnlock()
	if !ok {
		game = &engine.AtwGameState{}
		if !loadPractice(id, practiceKindAtw, game) {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		practiceMu.Lock()
		atwGames[id] = game
		practiceMu.Unlock()
	}

	var req SegmentThrowRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	ended := false
	if !game.IsOver {
		seg, err := engine.ParseSegment(req.Segment)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		game.Throw(seg)
		p := game.CurrentTurnPlayer()
		if !game.IsOver && p.DartsUsed >= 3 {
			game.EndTurn()
			ended = true
		}
	}

	st := atwDrillState(game)
	if st.Message == "" && ended {
		st.Message = "Visit complete — next dart opens a new visit."
	}
	savePractice(id, practiceKindAtw, game)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(AtwPracticeResponse{PracticeID: id, State: st})
}

/* ---------- cricket drill ---------- */

type StartCricketPracticeRequest struct{}

// cricketDrillSession wraps the solo cricket engine with the drill's own
// dart tally. The drill has no points — a solo board has no opponent marks
// to score against — it tracks how many visits the clear takes and the
// marks those visits land (MPR).
type cricketDrillSession struct {
	game  *engine.CricketGameState
	darts int
}

type cricketDrillPersisted struct {
	Game  *engine.CricketGameState `json:"game"`
	Darts int                      `json:"darts"`
}

func (s *cricketDrillSession) MarshalJSON() ([]byte, error) {
	return json.Marshal(cricketDrillPersisted{Game: s.game, Darts: s.darts})
}

func (s *cricketDrillSession) UnmarshalJSON(b []byte) error {
	var p cricketDrillPersisted
	if err := json.Unmarshal(b, &p); err != nil {
		return err
	}
	s.game = p.Game
	s.darts = p.Darts
	return nil
}

type CricketPracticeState struct {
	Marks       map[string]int  `json:"marks"`
	Opens       map[string]bool `json:"opens"`
	Closed      int             `json:"closed"`
	Darts       int             `json:"darts"`
	Visits      int             `json:"visits"`
	MarksThrown int             `json:"marks_thrown"`
	Mpr         float64         `json:"mpr"`
	Visit       []string        `json:"visit"`
	Finished    bool            `json:"finished"`
	Message     string          `json:"message"`
}

type CricketPracticeResponse struct {
	PracticeID string                `json:"practice_id"`
	State      *CricketPracticeState `json:"state"`
}

func cricketDrillState(g *engine.CricketGameState, s *cricketDrillSession) *CricketPracticeState {
	p := g.CurrentTurnPlayer()
	st := &CricketPracticeState{
		Marks:    make(map[string]int, len(engine.CricketNumbers)),
		Opens:    make(map[string]bool, len(engine.CricketNumbers)),
		Darts:    s.darts,
		Visit:    []string{},
		Finished: g.IsOver,
	}
	for _, n := range engine.CricketNumbers {
		key := strconv.Itoa(n)
		st.Marks[key] = p.Marks[n]
		st.Opens[key] = p.Opens[n]
		if p.Opens[n] {
			st.Closed++
		}
		st.MarksThrown += p.Marks[n]
	}
	/* Every committed visit is exactly three darts; the engine skips
	   EndTurn once the board is cleared, so the final (possibly partial)
	   visit still counts as a round thrown. */
	st.Visits = len(p.History) / 3
	if len(p.TurnDarts) > 0 {
		st.Visits++
	}
	if st.Visits > 0 {
		st.Mpr = float64(st.MarksThrown) / float64(st.Visits)
	}
	for _, r := range p.TurnDarts {
		st.Visit = append(st.Visit, r.Label)
	}
	if g.IsOver {
		st.Message = fmt.Sprintf("Board cleared — %d darts in %d visits.", s.darts, st.Visits)
	}
	return st
}

func StartCricketPractice(w http.ResponseWriter, r *http.Request) {
	var req StartCricketPracticeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	player := &engine.CricketPlayer{ID: uuid.New().String(), Name: "You"}
	game := engine.NewCricketGame([]*engine.CricketPlayer{player})
	s := &cricketDrillSession{game: game}

	pid := uuid.New().String()
	practiceMu.Lock()
	cricketGames[pid] = s
	savePractice(pid, practiceKindCricket, s)
	practiceMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(CricketPracticeResponse{PracticeID: pid, State: cricketDrillState(game, s)})
}

func reopenCricketLastVisit(g *engine.CricketGameState) error {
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
	p.TurnDarts = visit
	p.DartsUsed = len(visit)
	return nil
}

func undoCricketPractice(s *cricketDrillSession) error {
	g := s.game
	wasOver := g.IsOver
	winner := g.Winner
	// Determine if we need to reopen a committed visit.
	needReopen := len(g.CurrentTurnPlayer().TurnDarts) == 0
	if needReopen {
		if err := reopenCricketLastVisit(g); err != nil {
			return err
		}
	}
	// Allow undoing a finishing dart in solo practice.
	g.IsOver = false
	g.Winner = nil
	err := g.UndoLastThrow()
	if err != nil {
		// restore if undo failed
		g.IsOver = wasOver
		g.Winner = winner
		return err
	}
	if s.darts > 0 {
		s.darts--
	}
	g.RecomputeScores()
	return nil
}

func CricketPracticeUndo(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	sess, ok := cricketGames[id]
	practiceMu.RUnlock()
	if !ok {
		sess = &cricketDrillSession{}
		if !loadPractice(id, practiceKindCricket, sess) || sess.game == nil {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		practiceMu.Lock()
		cricketGames[id] = sess
		practiceMu.Unlock()
	}

	if err := undoCricketPractice(sess); err != nil {
		st := cricketDrillState(sess.game, sess)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(CricketPracticeResponse{PracticeID: id, State: st})
		return
	}

	st := cricketDrillState(sess.game, sess)
	st.Message = "Last dart undone."
	savePractice(id, practiceKindCricket, sess)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(CricketPracticeResponse{PracticeID: id, State: st})
}

func CricketPracticeThrow(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	s, ok := cricketGames[id]
	practiceMu.RUnlock()
	if !ok {
		s = &cricketDrillSession{}
		if !loadPractice(id, practiceKindCricket, s) || s.game == nil {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		practiceMu.Lock()
		cricketGames[id] = s
		practiceMu.Unlock()
	}

	var req SegmentThrowRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	ended := false
	if !s.game.IsOver {
		seg, err := engine.ParseSegment(req.Segment)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		game := s.game
		game.Throw(seg)
		s.darts++
		if !game.IsOver && game.CurrentTurnPlayer().DartsUsed >= 3 {
			game.EndTurn()
			ended = true
		}
	}

	st := cricketDrillState(s.game, s)
	if st.Message == "" && ended {
		st.Message = "Visit complete — next dart opens a new visit."
	}
	savePractice(id, practiceKindCricket, s)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(CricketPracticeResponse{PracticeID: id, State: st})
}
