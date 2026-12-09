package api

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/ken/darts-backend/handlers"
)

func Setup() http.Handler {
	r := chi.NewRouter()

	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(corsMiddleware)

	r.Route("/api", func(r chi.Router) {
		r.Get("/health", handlers.Health)
		r.Get("/me", handlers.GetMe)

		r.Route("/profiles", func(r chi.Router) {
			r.Get("/", handlers.ListProfiles)
			r.Post("/", handlers.CreateProfile)
			r.Put("/active", handlers.SetActiveProfile)
			r.Patch("/{id}", handlers.PatchProfile)
			r.Delete("/{id}", handlers.DeleteProfile)
			r.Get("/{id}/data/{resource}", handlers.GetProfileData)
			r.Put("/{id}/data/{resource}", handlers.PutProfileData)
		})

		r.Post("/import/local", handlers.ImportLocal)
		r.Get("/opponents", handlers.ListOpponents)
		r.Post("/opponent/throw", handlers.OpponentThrow)

		r.Route("/games", func(r chi.Router) {
			r.Post("/", handlers.CreateGame)
			r.Get("/", handlers.ListGames)
			r.Get("/active", handlers.ListActiveGames)
			r.Get("/history", handlers.ListGamesWithDetails)
			r.Get("/{id}", handlers.GetGame)
			r.Delete("/{id}", handlers.DeleteGame)
			r.Post("/{id}/throw", handlers.Throw)
			r.Post("/{id}/end-turn", handlers.EndTurn)
			r.Post("/{id}/undo", handlers.UndoLastThrow)
		})

		r.Route("/players", func(r chi.Router) {
			r.Post("/", handlers.CreatePlayer)
			r.Get("/", handlers.ListPlayers)
			r.Delete("/{id}", handlers.DeletePlayer)
			r.Delete("/{id}/stats", handlers.ResetPlayerStats)
		})

		r.Route("/stats", func(r chi.Router) {
			r.Get("/player/{id}", handlers.GetPlayerStats)
			r.Get("/player/{id}/heatmap", handlers.GetPlayerHeatmap)
			r.Get("/player/{id}/difficulty", handlers.GetPlayerDifficultyStats)
			r.Get("/player/{id}/mpr", handlers.GetPlayerLifetimeMPR)
			r.Get("/player/{id}/wins", handlers.GetPlayerWinsMatrix)
			r.Get("/player/{id}/timeline", handlers.GetPlayerTimeline)
		})

		r.Route("/matches", func(r chi.Router) {
			r.Post("/", handlers.CreateMatch)
			r.Get("/", handlers.ListMatches)
			r.Get("/{id}", handlers.GetMatchState)
			r.Get("/{id}/stats", handlers.GetMatchStats)
			r.Post("/{id}/throw", handlers.ThrowInMatch)
			r.Post("/{id}/end-turn", handlers.EndTurnInMatch)
			r.Post("/{id}/undo", handlers.UndoInMatch)
			r.Delete("/{id}", handlers.DeleteMatch)
		})

		r.Route("/practice", func(r chi.Router) {
			r.Delete("/sessions/{id}", handlers.DeletePracticeSession)
			r.Post("/checkout", handlers.StartCheckoutPractice)
			r.Post("/checkout/{id}/throw", handlers.CheckoutPracticeThrow)
			r.Post("/checkout/{id}/undo", handlers.CheckoutPracticeUndo)
			r.Post("/x01", handlers.StartX01Practice)
			r.Post("/x01/{id}/throw", handlers.X01PracticeThrow)
			r.Post("/x01/{id}/undo", handlers.X01PracticeUndo)
			r.Post("/x01/{id}/end-turn", handlers.X01PracticeEndTurn)
			r.Post("/target", handlers.StartTargetPractice)
			r.Post("/target/{id}/throw", handlers.TargetPracticeThrow)
			r.Post("/target/{id}/undo", handlers.TargetPracticeUndo)
			r.Post("/atw", handlers.StartAtwPractice)
			r.Post("/atw/{id}/throw", handlers.AtwPracticeThrow)
			r.Post("/atw/{id}/undo", handlers.AtwPracticeUndo)
			r.Post("/cricket", handlers.StartCricketPractice)
			r.Post("/cricket/{id}/throw", handlers.CricketPracticeThrow)
			r.Post("/cricket/{id}/undo", handlers.CricketPracticeUndo)
			r.Post("/bobs27", handlers.StartBobs27Practice)
			r.Post("/bobs27/{id}/throw", handlers.Bobs27PracticeThrow)
			r.Post("/bobs27/{id}/undo", handlers.Bobs27PracticeUndo)
		})

		r.Route("/tournaments", func(r chi.Router) {
			r.Post("/", handlers.CreateTournament)
			r.Get("/", handlers.ListTournaments)
			r.Get("/{id}", handlers.GetTournament)
		})
	})

	return r
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, If-Match")
		w.Header().Set("Access-Control-Expose-Headers", "ETag")

		if r.Method == "OPTIONS" {
			w.WriteHeader(http.StatusOK)
			return
		}

		next.ServeHTTP(w, r)
	})
}
