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
	practiceMu    sync.RWMutex
)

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
