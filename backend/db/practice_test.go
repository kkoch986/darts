package db

import (
	"path/filepath"
	"testing"
)

func TestPracticeSessionRoundTrip(t *testing.T) {
	dir := t.TempDir()
	InitDB(filepath.Join(dir, "test.db"))

	if _, _, ok := LoadPracticeSession("missing"); ok {
		t.Fatal("expected missing session")
	}

	if err := SavePracticeSession("p1", "x01", `{"score":301}`); err != nil {
		t.Fatalf("save: %v", err)
	}
	kind, raw, ok := LoadPracticeSession("p1")
	if !ok || kind != "x01" || raw != `{"score":301}` {
		t.Fatalf("load = (%q,%q,%v)", kind, raw, ok)
	}

	// Upsert overwrites state.
	if err := SavePracticeSession("p1", "x01", `{"score":280}`); err != nil {
		t.Fatalf("save2: %v", err)
	}
	_, raw, ok = LoadPracticeSession("p1")
	if !ok || raw != `{"score":280}` {
		t.Fatalf("load2 = (%q,%v)", raw, ok)
	}

	if err := DeletePracticeSession("p1"); err != nil {
		t.Fatalf("delete: %v", err)
	}
	if _, _, ok := LoadPracticeSession("p1"); ok {
		t.Fatal("expected deleted session to be missing")
	}
}
