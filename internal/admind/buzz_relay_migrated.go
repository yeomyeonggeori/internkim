package admind

import (
	"errors"
	"net/http"
	"strings"
	"time"

	blueclawruntime "github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

var errTheRelayHasNotMigrated = errors.New("the messenger relay does not answer " + blueclawruntime.BuzzRelayReadinessPath +
	" yet, and until it does it may be migrating its database, so admind leaves that database alone")

var relayReadinessClient = &http.Client{Timeout: 2 * time.Second}

// buzz-relay binds its listener only after db.migrate() returns
// (crates/buzz-relay/src/main.rs at the revision tools/prepare-buzz-relay pins).
func (service *Service) refuseUntilTheRelayHasMigrated() error {
	if service.relayHasMigrated.Load() {
		return nil
	}
	if !service.relayAnswersReadiness() {
		return errTheRelayHasNotMigrated
	}
	service.relayHasMigrated.Store(true)
	return nil
}

func (service *Service) relayAnswersReadiness() bool {
	origin := strings.TrimRight(service.buzzMediaOrigin(), "/")
	if origin == "" {
		return false
	}
	response, errorValue := relayReadinessClient.Get(origin + blueclawruntime.BuzzRelayReadinessPath)
	if errorValue != nil {
		return false
	}
	defer response.Body.Close()
	return response.StatusCode == http.StatusOK
}
