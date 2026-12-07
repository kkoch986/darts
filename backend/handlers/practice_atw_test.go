package handlers

import (
	"reflect"
	"strconv"
	"testing"

	"github.com/google/uuid"

	"github.com/ken/darts-backend/engine"
)

func newDrill(t *testing.T, marksPer int) *engine.AtwGameState {
	t.Helper()
	player := &engine.AtwPlayer{ID: uuid.New().String(), Name: "You"}
	return engine.NewAtwGame([]*engine.AtwPlayer{player}, marksPer)
}

func drillThrow(t *testing.T, g *engine.AtwGameState, label string) {
	t.Helper()
	seg, err := engine.ParseSegment(label)
	if err != nil {
		t.Fatalf("parse %s: %v", label, err)
	}
	if err := g.Throw(seg); err != nil {
		t.Fatalf("throw %s: %v", label, err)
	}
	if p := g.CurrentTurnPlayer(); p.DartsUsed >= 3 {
		g.EndTurn()
	}
}

func TestAtwHeatmap_OneMarkMode(t *testing.T) {
	g := newDrill(t, 1)
	// Visit 1 on station 1: miss, hit, miss.
	drillThrow(t, g, "5")
	drillThrow(t, g, "1")
	drillThrow(t, g, "1")
	// Visit 2 opens on station 2 with one dart thrown so far.
	drillThrow(t, g, "2")

	want := []AtwHeatVisit{
		{Station: "1", Results: []string{"miss", "hit", "miss"}},
		{Station: "2", Results: []string{"hit"}},
	}
	got := atwHeatmap(g)
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("heatmap = %+v, want %+v", got, want)
	}
}

func TestAtwHeatmap_ThreeMarkMode(t *testing.T) {
	g := newDrill(t, 3)
	// Treble closes station 1 immediately; the double then lands on station 2.
	drillThrow(t, g, "T1")
	drillThrow(t, g, "D2")
	drillThrow(t, g, "0")

	want := []AtwHeatVisit{
		{Station: "1", Results: []string{"triple", "double", "miss"}},
	}
	got := atwHeatmap(g)
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("heatmap = %+v, want %+v", got, want)
	}
}

func TestAtwDrillState_BullRounds(t *testing.T) {
	g := newDrill(t, 1)
	// Close two stations per visit so the race lands on the bull exactly at
	// a visit boundary.
	for n := 1; n <= 20; n += 2 {
		drillThrow(t, g, strconv.Itoa(n))
		drillThrow(t, g, strconv.Itoa(n+1))
		drillThrow(t, g, "0")
	}
	// Two visits stuck on the bull, then close it out.
	drillThrow(t, g, "19")
	drillThrow(t, g, "18")
	drillThrow(t, g, "17")
	drillThrow(t, g, "16")
	drillThrow(t, g, "15")
	drillThrow(t, g, "14")
	drillThrow(t, g, "50")

	st := atwDrillState(g)
	if !st.Finished {
		t.Fatal("drill should be finished after the bull")
	}
	if st.BullRounds != 3 {
		t.Fatalf("bull rounds = %d, want 3 (two stuck visits plus the close-out)", st.BullRounds)
	}
	if st.Visits != 13 {
		t.Fatalf("visits = %d, want 13", st.Visits)
	}
}

// The drill summary shows the running visit count next to the darts thrown,
// so the state must report committed visits as the drill progresses.
func TestAtwDrillStateVisits(t *testing.T) {
	g := newDrill(t, 1)
	st := atwDrillState(g)
	if st.Visits != 0 || st.Darts != 0 || st.Hits != 0 {
		t.Fatalf("fresh drill: visits = %d, darts = %d, hits = %d, want 0, 0, 0", st.Visits, st.Darts, st.Hits)
	}

	// Visit 1 on station 1: miss, hit, miss — the visit commits on the third dart.
	drillThrow(t, g, "5")
	drillThrow(t, g, "1")
	drillThrow(t, g, "1")
	st = atwDrillState(g)
	if st.Visits != 1 || st.Darts != 3 || st.Hits != 1 {
		t.Fatalf("after one visit: visits = %d, darts = %d, hits = %d, want 1, 3, 1", st.Visits, st.Darts, st.Hits)
	}

	// A dart mid-visit does not commit another visit.
	drillThrow(t, g, "2")
	st = atwDrillState(g)
	if st.Visits != 1 || st.Darts != 4 {
		t.Fatalf("mid-visit: visits = %d, darts = %d, want 1, 4", st.Visits, st.Darts)
	}

	// Clear stations 3-20 one hit each, then bull the final station.
	for n := 3; n <= 20; n++ {
		drillThrow(t, g, strconv.Itoa(n))
	}
	drillThrow(t, g, "50")
	st = atwDrillState(g)
	if !st.Finished {
		t.Fatal("drill should be finished after the bull")
	}
	// 23 darts: seven committed visits of three plus the winning two-dart visit.
	if st.Visits != 8 || st.Darts != 23 || st.Hits != 21 {
		t.Fatalf("finished drill: visits = %d, darts = %d, hits = %d, want 8, 23, 21", st.Visits, st.Darts, st.Hits)
	}
}

func TestAtwHeatmap_BullClosesDrill(t *testing.T) {
	g := newDrill(t, 1)
	// Clear stations 1-20 with one hit each, then bull the final station.
	for n := 1; n <= 20; n++ {
		drillThrow(t, g, strconv.Itoa(n))
	}
	drillThrow(t, g, "50")

	if !g.IsOver {
		t.Fatal("drill should be over after the bull")
	}
	// 21 darts in visits of three: the bull shares its row with stations 19
	// and 20, which is the station that visit opened on.
	rows := atwHeatmap(g)
	if len(rows) != 7 {
		t.Fatalf("heatmap rows = %d, want 7", len(rows))
	}
	last := rows[len(rows)-1]
	if last.Station != "19" {
		t.Fatalf("last row station = %q, want 19", last.Station)
	}
	if !reflect.DeepEqual(last.Results, []string{"hit", "hit", "hit"}) {
		t.Fatalf("last row results = %v, want [hit hit hit]", last.Results)
	}
}
