package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/ken/darts-backend/engine"
)

/* ---------- Bob's 27 drill ---------- */

var bobs27Games = make(map[string]*engine.Bobs27Game)

type StartBobs27PracticeRequest struct {
	HardMode    bool `json:"hard_mode"`
	ReverseMode bool `json:"reverse_mode"`
	EvenMode    bool `json:"even_mode"`
}

type Bobs27ThrowRequest struct {
	Hit bool `json:"hit"`
}

// Bobs27PracticeState is the render shape of a solo Bob's 27 run: the engine
// game lives in a Bobs27Game, this flattens it for the UI. PerDouble keys are
// target values as strings ("1"…"20", "25" for double bull).
type Bobs27PracticeState struct {
	StartScore  int                                `json:"start_score"`
	Score       int                                `json:"score"`
	Target      string                             `json:"target"`
	TargetValue int                                `json:"target_value"`
	DoubleValue int                                `json:"double_value"`
	Sequence    []int                              `json:"sequence"`
	Progress    int                                `json:"progress"`
	Stations    int                                `json:"stations"`
	Hits        int                                `json:"hits"`
	Darts       int                                `json:"darts"`
	Visits      int                                `json:"visits"`
	Visit       []int                              `json:"visit"`
	PerDouble   map[string]engine.Bobs27DoubleStat `json:"per_double"`
	Options     engine.Bobs27Options               `json:"options"`
	Finished    bool                               `json:"finished"`
	Eliminated  bool                               `json:"eliminated"`
	Message     string                             `json:"message"`
}

type Bobs27PracticeResponse struct {
	PracticeID string               `json:"practice_id"`
	State      *Bobs27PracticeState `json:"state"`
}

func bobs27DrillState(g *engine.Bobs27Game) *Bobs27PracticeState {
	target := g.Target()
	st := &Bobs27PracticeState{
		StartScore:  g.StartScore,
		Score:       g.Score,
		Target:      "",
		TargetValue: target,
		DoubleValue: 0,
		Sequence:    g.Sequence,
		Progress:    g.Progress,
		Stations:    len(g.Sequence),
		Hits:        g.Hits,
		Darts:       g.Darts,
		Visits:      len(g.Visits),
		Visit:       []int{},
		PerDouble:   map[string]engine.Bobs27DoubleStat{},
		Options:     g.Options,
		Finished:    g.IsOver,
		Eliminated:  g.Eliminated,
	}
	if target > 0 {
		st.Target = engine.Bobs27TargetLabel(target)
		st.DoubleValue = engine.Bobs27DoubleValue(target)
	}
	for _, hit := range g.TurnDarts {
		if hit {
			st.Visit = append(st.Visit, 1)
		} else {
			st.Visit = append(st.Visit, 0)
		}
	}
	for target, stat := range g.PerDouble {
		st.PerDouble[strconv.Itoa(target)] = *stat
	}
	if g.IsOver {
		if g.Eliminated {
			last := ""
			if len(g.Visits) > 0 {
				last = g.Visits[len(g.Visits)-1].Label
			}
			st.Message = fmt.Sprintf("Eliminated on %s — final score %d.", last, g.Score)
		} else {
			st.Message = fmt.Sprintf("Run complete — final score %d.", g.Score)
		}
	}
	return st
}

// bobs27VisitMessage summarizes the visit EndTurn just committed.
func bobs27VisitMessage(g *engine.Bobs27Game) string {
	if len(g.Visits) == 0 {
		return ""
	}
	v := g.Visits[len(g.Visits)-1]
	hits := fmt.Sprintf("%d hits", v.Hits)
	if v.Hits == 1 {
		hits = "1 hit"
	}
	return fmt.Sprintf("%s: %s, %+d — next target %s.", v.Label, hits, v.Delta, engine.Bobs27TargetLabel(g.Target()))
}

func StartBobs27Practice(w http.ResponseWriter, r *http.Request) {
	var req StartBobs27PracticeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	game := engine.NewBobs27Game(engine.Bobs27Options{
		HardMode:    req.HardMode,
		ReverseMode: req.ReverseMode,
		EvenMode:    req.EvenMode,
	})

	pid := uuid.New().String()
	practiceMu.Lock()
	bobs27Games[pid] = game
	savePractice(pid, practiceKindBobs27, game)
	practiceMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(Bobs27PracticeResponse{PracticeID: pid, State: bobs27DrillState(game)})
}

func Bobs27PracticeUndo(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	game, ok := bobs27Games[id]
	practiceMu.RUnlock()
	if !ok {
		game = &engine.Bobs27Game{}
		if !loadPractice(id, practiceKindBobs27, game) {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		practiceMu.Lock()
		bobs27Games[id] = game
		practiceMu.Unlock()
	}

	if err := game.UndoLastThrow(); err != nil {
		st := bobs27DrillState(game)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(Bobs27PracticeResponse{PracticeID: id, State: st})
		return
	}

	st := bobs27DrillState(game)
	st.Message = "Last dart undone."
	savePractice(id, practiceKindBobs27, game)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(Bobs27PracticeResponse{PracticeID: id, State: st})
}

func Bobs27PracticeThrow(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")

	practiceMu.RLock()
	game, ok := bobs27Games[id]
	practiceMu.RUnlock()
	if !ok {
		game = &engine.Bobs27Game{}
		if !loadPractice(id, practiceKindBobs27, game) {
			http.Error(w, "practice session not found", http.StatusNotFound)
			return
		}
		practiceMu.Lock()
		bobs27Games[id] = game
		practiceMu.Unlock()
	}

	var req Bobs27ThrowRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	ended := false
	if !game.IsOver {
		game.Throw(req.Hit)
		// Auto-commit the visit after the third dart.
		if len(game.TurnDarts) >= 3 {
			game.EndTurn()
			ended = true
		}
	}

	st := bobs27DrillState(game)
	if st.Message == "" && ended {
		st.Message = bobs27VisitMessage(game)
	}
	savePractice(id, practiceKindBobs27, game)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(Bobs27PracticeResponse{PracticeID: id, State: st})
}
