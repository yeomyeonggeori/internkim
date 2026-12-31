package box

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"

	"github.com/yeomyeonggeori/internkim/internal/durablefile"
)

const heldDataFileName = "held-data.json"

type HeldData struct {
	CompanyID string `json:"companyID"`
	Epoch     int64  `json:"epoch"`
	Release   string `json:"release"`
}

func HeldUnder(session Session, release string) HeldData {
	held := HeldData{CompanyID: session.Configuration.Company.ID, Release: release}
	if session.Lease != nil {
		held.Epoch = session.Lease.Epoch
	}
	return held
}

func MarkInstalled(stateDirectoryPath string, held HeldData) error {
	if errorValue := MarkInstalledCompany(stateDirectoryPath, held.CompanyID); errorValue != nil {
		return errorValue
	}
	return held.keep(stateDirectoryPath)
}

func (held HeldData) keep(stateDirectoryPath string) error {
	if held.Epoch == 0 {
		return WithdrawHeldData(stateDirectoryPath)
	}
	document, errorValue := json.Marshal(held)
	if errorValue != nil {
		return errorValue
	}
	if errorValue := durablefile.Write(heldDataPathIn(stateDirectoryPath), document, 0o600); errorValue != nil {
		return fmt.Errorf("noting under which epoch this box's data is live: %w", errorValue)
	}
	return nil
}

func WithdrawHeldData(stateDirectoryPath string) error {
	if errorValue := durablefile.Remove(heldDataPathIn(stateDirectoryPath)); errorValue != nil {
		return fmt.Errorf("withdrawing the note that this box's data is live, so nothing overwrote it: %w", errorValue)
	}
	return nil
}

func heldDataPathIn(stateDirectoryPath string) string {
	return filepath.Join(stateDirectoryPath, heldDataFileName)
}

func (held HeldData) isTheNewestUnder(lease Lease) bool {
	return lease.Epoch == held.Epoch || lease.Epoch == held.Epoch+1
}

func (daemon Daemon) heldDataOf(companyID string) (HeldData, bool) {
	document, errorValue := os.ReadFile(heldDataPathIn(daemon.Places.StateDirectoryPath))
	if errors.Is(errorValue, os.ErrNotExist) {
		return HeldData{}, false
	}
	var held HeldData
	if errorValue == nil {
		errorValue = json.Unmarshal(document, &held)
	}
	if errorValue != nil {
		log.Printf("reading under which epoch this box's data was live: %v; it counts as not noted", errorValue)
		return HeldData{}, false
	}
	return held, held.CompanyID == companyID && held.Epoch > 0
}

func (daemon Daemon) holdsTheNewestData(session Session) bool {
	held, isNoted := daemon.heldDataOf(session.Configuration.Company.ID)
	return isNoted && session.Lease != nil && held.Release == daemon.PackageVersion && held.isTheNewestUnder(*session.Lease)
}

func (daemon Daemon) stopServingDataThatFellBehind(ctx context.Context, session Session) error {
	if session.Lease == nil || daemon.installedCompany() != session.Configuration.Company.ID {
		return nil
	}
	fellBehind, errorValue := daemon.dataFellBehind(ctx, session)
	if errorValue != nil {
		log.Printf("asking whether another box has served %s since this one did: %v; this box goes on serving and asks again at the next check", session.Configuration.Company.Name, errorValue)
		return nil
	}
	if fellBehind {
		return daemon.stopServing(fmt.Sprintf("another box has served %s since this one did", session.Configuration.Company.Name))
	}
	return daemon.noteHeldData(session)
}

func (daemon Daemon) dataFellBehind(ctx context.Context, session Session) (bool, error) {
	if session.Lease == nil {
		return false, nil
	}
	if held, isNoted := daemon.heldDataOf(session.Configuration.Company.ID); isNoted {
		return !held.isTheNewestUnder(*session.Lease), nil
	}
	if daemon.DatabaseIsOlderThanTheLog == nil {
		return false, nil
	}
	asking, stopAsking := context.WithTimeout(ctx, announceInterval)
	defer stopAsking()
	return daemon.DatabaseIsOlderThanTheLog(asking)
}

func (daemon Daemon) noteHeldData(session Session) error {
	live := HeldUnder(session, daemon.PackageVersion)
	if held, isNoted := daemon.heldDataOf(live.CompanyID); isNoted && held == live {
		return nil
	}
	return live.keep(daemon.Places.StateDirectoryPath)
}
