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

	"github.com/ken/darts-backend/engine"
)

var (
	practiceGames = make(map[string]*engine.X01GameState)
	targetGames   = make(map[string]*TargetPracticeState)
	game9Games    = make(map[string]*Game9PracticeState)
	atwGames      = make(map[string]*engine.AtwGameState)
	cricketGames  = make(map[string]*cricketDrillSession)
	practiceMu    sync.RWMutex
)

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
		http.Error(w, "practice session not found", http.StatusNotFound)
		return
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

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(CheckoutPracticeResponse{
		PracticeID:    id,
		StartingScore: game.StartingScore,
		State:         game,
		Result:        result,
		Error:         errText(throwErr),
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
	Target   string `json:"target"`
	Darts    int    `json:"darts"`
	Done     int    `json:"done"`
	Hits     int    `json:"hits"`
	Streak   int    `json:"streak"`
	Best     int    `json:"best"`
	Current  []int  `json:"current"`
	Finished bool   `json:"finished"`
	Message  string `json:"message"`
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
		req.Darts = 20
	}
	if req.Darts < 1 || req.Darts > 1000 {
		http.Error(w, "darts must be between 1 and 1000", http.StatusBadRequest)
		return
	}

	state := &TargetPracticeState{
		Target:  req.Target,
		Darts:   req.Darts,
		Current: []int{},
	}

	id := uuid.New().String()
	practiceMu.Lock()
	targetGames[id] = state
	practiceMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(TargetPracticeResponse{PracticeID: id, State: state})
}

func TargetPracticeThrow(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	state, ok := targetGames[id]
	practiceMu.RUnlock()
	if !ok {
		http.Error(w, "practice session not found", http.StatusNotFound)
		return
	}

	var req DrillThrowRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	state.ThrowHit(req.Hit)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(TargetPracticeResponse{PracticeID: id, State: state})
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
	s.Done++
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
}

/* ---------- game of 9 drill ---------- */

// game9Sequence is the target ladder: cricket counts 20 down to 15 then
// bull, 501 counts 1 up to 20 then bull.
func game9Sequence(variant string) []string {
	if variant == "501" {
		seq := make([]string, 0, 21)
		for n := 1; n <= 20; n++ {
			seq = append(seq, strconv.Itoa(n))
		}
		return append(seq, "bull")
	}
	return []string{"20", "19", "18", "17", "16", "15", "bull"}
}

func game9TargetName(t string) string {
	if t == "bull" {
		return "Bull"
	}
	return t
}

type StartGame9PracticeRequest struct {
	Variant string `json:"variant"`
}

// Game9PracticeState tracks a self-reported Game of 9 session: number
// targets clear on 9 consecutive hits, the bull target clears on 3
// scoring rounds in a row.
type Game9PracticeState struct {
	Variant    string   `json:"variant"`
	Seq        []string `json:"seq"`
	Idx        int      `json:"idx"`
	Streak     int      `json:"streak"`
	Best       int      `json:"best"`
	Darts      int      `json:"darts"`
	Visit      []int    `json:"visit"`
	BullStreak int      `json:"bullStreak"`
	Cleared    int      `json:"cleared"`
	Finished   bool     `json:"finished"`
	Message    string   `json:"message"`
}

type Game9PracticeResponse struct {
	PracticeID string              `json:"practice_id"`
	State      *Game9PracticeState `json:"state"`
}

func StartGame9Practice(w http.ResponseWriter, r *http.Request) {
	var req StartGame9PracticeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	if req.Variant == "" {
		req.Variant = "cricket"
	}
	if req.Variant != "cricket" && req.Variant != "501" {
		http.Error(w, `variant must be "cricket" or "501"`, http.StatusBadRequest)
		return
	}

	state := &Game9PracticeState{
		Variant: req.Variant,
		Seq:     game9Sequence(req.Variant),
		Visit:   []int{},
	}

	id := uuid.New().String()
	practiceMu.Lock()
	game9Games[id] = state
	practiceMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(Game9PracticeResponse{PracticeID: id, State: state})
}

func Game9PracticeThrow(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	state, ok := game9Games[id]
	practiceMu.RUnlock()
	if !ok {
		http.Error(w, "practice session not found", http.StatusNotFound)
		return
	}

	var req DrillThrowRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	state.ThrowHit(req.Hit)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(Game9PracticeResponse{PracticeID: id, State: state})
}

// ThrowHit applies one self-reported Game of 9 dart: the bull target is
// only evaluated after a full 3-dart round, number targets clear at 9
// consecutive hits, and throws after the ladder is complete are ignored.
func (s *Game9PracticeState) ThrowHit(hit bool) {
	if s.Finished || s.Idx >= len(s.Seq) {
		return
	}
	if len(s.Visit) >= 3 {
		s.Visit = []int{}
	}
	target := s.Seq[s.Idx]
	s.Darts++
	if hit {
		s.Visit = append(s.Visit, 1)
	} else {
		s.Visit = append(s.Visit, 0)
	}

	if target == "bull" {
		if len(s.Visit) >= 3 {
			bulls := 0
			for _, v := range s.Visit {
				bulls += v
			}
			if bulls > 0 {
				s.BullStreak++
			} else {
				s.BullStreak = 0
			}
			if s.BullStreak >= 3 {
				s.Idx++
				s.Cleared = s.Idx
				s.BullStreak = 0
				s.Visit = []int{}
				if s.Idx >= len(s.Seq) {
					s.Finished = true
					s.Message = ""
				} else {
					s.Message = "Bull cleared — next target."
				}
			} else if bulls > 0 {
				s.Message = fmt.Sprintf("Round banked — %d of 3 in a row.", s.BullStreak)
			} else {
				s.Message = "No bull that round — restart the 3-round count."
			}
		} else {
			s.Message = ""
			if hit {
				s.Message = "Bull — the round is alive."
			}
		}
	} else if hit {
		s.Streak++
		if s.Streak > s.Best {
			s.Best = s.Streak
		}
		if s.Streak >= 9 {
			name := game9TargetName(target)
			s.Idx++
			s.Cleared = s.Idx
			s.Streak = 0
			s.Visit = []int{}
			if s.Idx >= len(s.Seq) {
				s.Finished = true
				s.Message = ""
			} else {
				s.Message = fmt.Sprintf("%s cleared — next up %s.", name, game9TargetName(s.Seq[s.Idx]))
			}
		} else {
			s.Message = fmt.Sprintf("Hit — %d of 9 in a row.", s.Streak)
		}
	} else {
		s.Streak = 0
		s.Message = fmt.Sprintf("Miss — %s count back to zero.", game9TargetName(target))
	}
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
	MarksPer int            `json:"marks_per"`
	Progress int            `json:"progress"`
	Marks    int            `json:"marks"`
	Target   string         `json:"target"`
	Hits     int            `json:"hits"`
	Darts    int            `json:"darts"`
	Visits   int            `json:"visits"`
	Visit    []string       `json:"visit"`
	Heatmap  []AtwHeatVisit `json:"heatmap"`
	Finished bool           `json:"finished"`
	Message  string         `json:"message"`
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
		Visits:   len(g.Visits),
		Visit:    []string{},
		Heatmap:  atwHeatmap(g),
		Finished: g.IsOver,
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
	practiceMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(AtwPracticeResponse{PracticeID: pid, State: atwDrillState(game)})
}

func AtwPracticeThrow(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	game, ok := atwGames[id]
	practiceMu.RUnlock()
	if !ok {
		http.Error(w, "practice session not found", http.StatusNotFound)
		return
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

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(AtwPracticeResponse{PracticeID: id, State: st})
}

/* ---------- cricket drill ---------- */

type StartCricketPracticeRequest struct{}

// cricketDrillSession wraps the solo cricket engine with the drill's own
// tally: points are thrown at numbers already closed, since a solo board
// has no opponent marks to score against.
type cricketDrillSession struct {
	game   *engine.CricketGameState
	points int
	darts  int
}

type CricketPracticeState struct {
	Marks    map[string]int  `json:"marks"`
	Opens    map[string]bool `json:"opens"`
	Closed   int             `json:"closed"`
	Points   int             `json:"points"`
	Darts    int             `json:"darts"`
	Visit    []string        `json:"visit"`
	Finished bool            `json:"finished"`
	Message  string          `json:"message"`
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
		Points:   s.points,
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
	}
	for _, r := range p.TurnDarts {
		st.Visit = append(st.Visit, r.Label)
	}
	if g.IsOver {
		st.Message = fmt.Sprintf("Board cleared — %d darts, %d points.", s.darts, s.points)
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
	practiceMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(CricketPracticeResponse{PracticeID: pid, State: cricketDrillState(game, s)})
}

func CricketPracticeThrow(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	s, ok := cricketGames[id]
	practiceMu.RUnlock()
	if !ok {
		http.Error(w, "practice session not found", http.StatusNotFound)
		return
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
		p := game.CurrentTurnPlayer()
		val := seg.Value
		alreadyOpen := p.Opens[val]
		marksBefore := p.Marks[val]

		game.Throw(seg)
		s.darts++
		if engine.IsCricketNumber(val) {
			if alreadyOpen {
				s.points += engine.SegmentScore(seg)
			} else if marksBefore < 3 && p.Marks[val] >= 3 {
				s.points += (p.Marks[val] - 3) * val
			}
		}
		if !game.IsOver && p.DartsUsed >= 3 {
			game.EndTurn()
			ended = true
		}
	}

	st := cricketDrillState(s.game, s)
	if st.Message == "" && ended {
		st.Message = "Visit complete — next dart opens a new visit."
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(CricketPracticeResponse{PracticeID: id, State: st})
}
