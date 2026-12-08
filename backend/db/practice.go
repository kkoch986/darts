package db

import "time"

// SavePracticeSession upserts an in-progress practice session's state so it
// survives a server restart. The kind identifies which drill owns the row
// (checkout, x01, target, atw, cricket, bobs27).
func SavePracticeSession(id, kind, stateJSON string) error {
	_, err := DB.Exec(`
		INSERT INTO practice_sessions (id, kind, state_json, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at
	`, id, kind, stateJSON, time.Now(), time.Now())
	return err
}

// LoadPracticeSession returns the saved JSON state and kind for a practice
// session. ok is false when no row exists.
func LoadPracticeSession(id string) (kind string, stateJSON string, ok bool) {
	err := DB.QueryRow("SELECT kind, state_json FROM practice_sessions WHERE id = ?", id).Scan(&kind, &stateJSON)
	if err != nil {
		return "", "", false
	}
	return kind, stateJSON, true
}

// DeletePracticeSession removes a persisted practice session. It is safe to
// call for ids that do not exist.
func DeletePracticeSession(id string) error {
	_, err := DB.Exec("DELETE FROM practice_sessions WHERE id = ?", id)
	return err
}
