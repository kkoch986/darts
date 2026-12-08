package engine

import (
	"fmt"
	"strconv"
	"time"

	"github.com/google/uuid"
)

// Bob's 27 is a doubles-finishing drill: start on 27 points and throw three
// darts at every double from D1 up to D20, finishing on double bull. A hit
// adds the double's value per dart; missing all three darts of a visit costs
// the double's value back.

// Bobs27StartScore is the fixed starting score of a Bob's 27 run.
const Bobs27StartScore = 27

// Bobs27Options toggles the optional rules of the game sheet: HardMode ends
// the run as soon as the score reaches zero, ReverseMode sends the run back
// down the doubles after the bull, and EvenMode limits the run to even
// doubles only.
type Bobs27Options struct {
	HardMode    bool `json:"hard_mode"`
	ReverseMode bool `json:"reverse_mode"`
	EvenMode    bool `json:"even_mode"`
}

// Bobs27DoubleStat is one target double's dart tally across the run.
type Bobs27DoubleStat struct {
	Hits  int `json:"hits"`
	Darts int `json:"darts"`
}

// Bobs27Visit is one committed three-dart visit.
type Bobs27Visit struct {
	Target      int    `json:"target"`
	Label       string `json:"label"`
	Hits        int    `json:"hits"`
	Darts       int    `json:"darts"`
	Delta       int    `json:"delta"`
	ScoreAfter  int    `json:"score_after"`
	DartResults []bool `json:"dart_results,omitempty"`
}

// Bobs27Game is a solo Bob's 27 run through the doubles.
type Bobs27Game struct {
	ID         string                    `json:"id"`
	Type       string                    `json:"type"`
	Options    Bobs27Options             `json:"options"`
	Sequence   []int                     `json:"sequence"`
	StartScore int                       `json:"start_score"`
	Score      int                       `json:"score"`
	Progress   int                       `json:"progress"`
	Hits       int                       `json:"hits"`
	Darts      int                       `json:"darts"`
	TurnDarts  []bool                    `json:"turn_darts"`
	Visits     []Bobs27Visit             `json:"visits"`
	PerDouble  map[int]*Bobs27DoubleStat `json:"per_double"`
	IsOver     bool                      `json:"is_over"`
	Eliminated bool                      `json:"eliminated"`
	CreatedAt  time.Time                 `json:"created_at"`
}

// Bobs27Sequence builds the run's target order: D1→D20 (even doubles only in
// even mode), double bull to finish. Reverse mode throws the bull twice as
// the turning point and runs back down the same doubles.
func Bobs27Sequence(evenMode, reverseMode bool) []int {
	forward := []int{}
	for n := 1; n <= 20; n++ {
		if evenMode && n%2 != 0 {
			continue
		}
		forward = append(forward, n)
	}
	if !reverseMode {
		return append(forward, 25)
	}
	seq := make([]int, 0, 2*len(forward)+2)
	seq = append(seq, forward...)
	seq = append(seq, 25, 25)
	for i := len(forward) - 1; i >= 0; i-- {
		seq = append(seq, forward[i])
	}
	return seq
}

// Bobs27DoubleValue is what one hit on a target is worth — and what a
// miss-all visit costs. Double bull is worth 50.
func Bobs27DoubleValue(target int) int {
	if target >= 25 {
		return 50
	}
	return target * 2
}

// Bobs27TargetLabel renders a target the way the UI shows doubles.
func Bobs27TargetLabel(target int) string {
	if target >= 25 {
		return "DB"
	}
	return "D" + strconv.Itoa(target)
}

func NewBobs27Game(opts Bobs27Options) *Bobs27Game {
	return &Bobs27Game{
		ID:         uuid.New().String(),
		Type:       "bobs27",
		Options:    opts,
		Sequence:   Bobs27Sequence(opts.EvenMode, opts.ReverseMode),
		StartScore: Bobs27StartScore,
		Score:      Bobs27StartScore,
		PerDouble:  map[int]*Bobs27DoubleStat{},
		CreatedAt:  time.Now(),
	}
}

// Target is the double the run is on, or 0 once the run is complete.
func (g *Bobs27Game) Target() int {
	if g.Progress >= len(g.Sequence) {
		return 0
	}
	return g.Sequence[g.Progress]
}

// Throw records one self-reported dart at the current target double. A hit
// credits the double's value straight away; the miss penalty is only known
// once EndTurn commits the visit.
func (g *Bobs27Game) Throw(hit bool) error {
	if g.IsOver {
		return fmt.Errorf("game is over")
	}
	if len(g.TurnDarts) >= 3 {
		return fmt.Errorf("visit complete, end turn first")
	}
	g.TurnDarts = append(g.TurnDarts, hit)
	g.Darts++
	target := g.Target()
	stat := g.PerDouble[target]
	if stat == nil {
		stat = &Bobs27DoubleStat{}
		g.PerDouble[target] = stat
	}
	stat.Darts++
	if hit {
		g.Hits++
		stat.Hits++
		g.Score += Bobs27DoubleValue(target)
	}
	return nil
}

// EndTurn commits the open visit: three darts without a hit cost the target
// double's value, and the run moves on to the next target. In hard mode the
// run ends as soon as the score reaches zero.
func (g *Bobs27Game) EndTurn() {
	if g.IsOver || len(g.TurnDarts) == 0 {
		return
	}
	target := g.Target()
	hits := 0
	for _, h := range g.TurnDarts {
		if h {
			hits++
		}
	}
	// Hits are credited dart by dart, so a scoring visit's delta is simply
	// what it gained; a hitless visit pays the double's value back.
	delta := hits * Bobs27DoubleValue(target)
	if hits == 0 {
		delta = -Bobs27DoubleValue(target)
		g.Score += delta
	}
	dartResults := make([]bool, len(g.TurnDarts))
	copy(dartResults, g.TurnDarts)
	g.Visits = append(g.Visits, Bobs27Visit{
		Target:      target,
		Label:       Bobs27TargetLabel(target),
		Hits:        hits,
		Darts:       len(g.TurnDarts),
		Delta:       delta,
		ScoreAfter:  g.Score,
		DartResults: dartResults,
	})
	g.TurnDarts = nil
	g.Progress++

	if g.Options.HardMode && g.Score <= 0 {
		g.IsOver = true
		g.Eliminated = true
		return
	}
	if g.Progress >= len(g.Sequence) {
		g.IsOver = true
	}
}

// UndoLastThrow removes the last recorded dart. If the current visit is empty,
// it retracts the last committed visit and then undoes its last dart so the
// mistaken score can be corrected in one step.
func (g *Bobs27Game) UndoLastThrow() error {
	if len(g.TurnDarts) == 0 {
		if err := g.undoLastVisit(); err != nil {
			return err
		}
	}

	lastIdx := len(g.TurnDarts) - 1
	hit := g.TurnDarts[lastIdx]
	g.TurnDarts = g.TurnDarts[:lastIdx]
	g.Darts--

	target := g.Target()
	if stat := g.PerDouble[target]; stat != nil {
		if stat.Darts > 0 {
			stat.Darts--
		}
		if hit && stat.Hits > 0 {
			stat.Hits--
		}
		if stat.Darts <= 0 {
			delete(g.PerDouble, target)
		}
	}
	if hit {
		g.Hits--
		g.Score -= Bobs27DoubleValue(target)
	}

	g.IsOver = false
	g.Eliminated = false
	return nil
}

func (g *Bobs27Game) undoLastVisit() error {
	if len(g.Visits) == 0 {
		return fmt.Errorf("nothing to undo")
	}
	last := g.Visits[len(g.Visits)-1]
	g.Visits = g.Visits[:len(g.Visits)-1]

	g.Progress--
	if g.Progress < 0 {
		g.Progress = 0
	}
	preVisit := last.ScoreAfter - last.Delta
	g.IsOver = false
	g.Eliminated = false

	// Restore the visit darts so the player can undo individual darts.
	darts := make([]bool, len(last.DartResults))
	copy(darts, last.DartResults)
	if len(darts) == 0 && last.Darts > 0 {
		// Back-compat for old sessions without dart_results.
		darts = make([]bool, last.Darts)
		for i := 0; i < last.Hits && i < len(darts); i++ {
			darts[i] = true
		}
	}
	g.TurnDarts = darts

	// Restore score to pre-visit, then re-apply hits from restored darts.
	g.Score = preVisit
	target := g.Target()
	for _, hit := range g.TurnDarts {
		if hit {
			g.Score += Bobs27DoubleValue(target)
		}
	}

	// Recompute totals from visits + current turn.
	g.recomputeTotals()
	return nil
}

func (g *Bobs27Game) recomputeTotals() {
	hits := 0
	darts := 0
	per := map[int]*Bobs27DoubleStat{}
	// Rebuild from committed visits.
	for _, v := range g.Visits {
		darts += v.Darts
		hits += v.Hits
		st := per[v.Target]
		if st == nil {
			st = &Bobs27DoubleStat{}
			per[v.Target] = st
		}
		st.Darts += v.Darts
		st.Hits += v.Hits
	}
	// Add current turn darts.
	target := g.Target()
	for _, hit := range g.TurnDarts {
		darts++
		st := per[target]
		if st == nil {
			st = &Bobs27DoubleStat{}
			per[target] = st
		}
		st.Darts++
		if hit {
			hits++
			st.Hits++
		}
	}
	g.Hits = hits
	g.Darts = darts
	g.PerDouble = per
}
