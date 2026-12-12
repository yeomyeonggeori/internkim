package walstream

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"

	"github.com/jackc/pglogrepl"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/durablefile"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
)

const (
	standbySignalName = "standby.signal"
	liveStateSuffix   = ".json"
)

var (
	ErrNoLiveDatabase     = errors.New("this box keeps no live copy of the company database")
	ErrLiveDatabaseBehind = errors.New("the live copy of the company database can no longer catch up with what the company keeps")
)

type LiveDatabase struct {
	DataPath     string
	CarriedMajor int
}

type LiveProgress struct {
	BaseBackup string
	Through    Position
	Pieces     int
}

type liveState struct {
	CompanyID           string `json:"companyID"`
	SealingKey          string `json:"sealingKey"`
	SystemID            string `json:"systemID"`
	BaseBackup          string `json:"baseBackup"`
	NewestOfItsDatabase string `json:"newestBaseBackupOfItsDatabase"`
	Timeline            int32  `json:"timeline"`
	Through             string `json:"through"`
}

func (state liveState) position() (Position, error) {
	through, errorValue := pglogrepl.ParseLSN(state.Through)
	if errorValue != nil {
		return Position{}, fmt.Errorf("the live copy of the company database names no position it reaches: %w", errorValue)
	}
	return Position{Timeline: state.Timeline, LSN: through}, nil
}

func (live LiveDatabase) Build(ctx context.Context, destination offsite.Destination, keyring box.Keyring, cache offsite.ChunkCache) (LiveProgress, error) {
	backup, errorValue := NewestBaseBackup(ctx, destination)
	if errorValue != nil {
		return LiveProgress{}, errorValue
	}
	if backup.PostgreSQLMajor != live.CarriedMajor {
		return LiveProgress{}, fmt.Errorf("the base backup %s is of PostgreSQL %d and this box carries PostgreSQL %d, so it keeps no live copy", backup.Name, backup.PostgreSQLMajor, live.CarriedMajor)
	}
	if errorValue := live.Forget(); errorValue != nil {
		return LiveProgress{}, errorValue
	}
	built, errorValue := buildAStandby(ctx, destination, keyring, cache, backup, live.DataPath)
	if errorValue != nil {
		return LiveProgress{}, errors.Join(errorValue, live.Forget())
	}
	state := liveState{CompanyID: destination.CompanyID, SealingKey: destination.SealingKey, SystemID: backup.SystemID, BaseBackup: backup.Name}
	if errorValue := live.keep(state, built.reached); errorValue != nil {
		return LiveProgress{}, errorValue
	}
	return LiveProgress{BaseBackup: backup.Name, Through: built.reached, Pieces: built.pieces}, nil
}

func (live LiveDatabase) MoveTo(dataDirectoryPath string) error {
	if _, errorValue := os.Stat(filepath.Join(live.DataPath, standbySignalName)); errorValue == nil {
		return fmt.Errorf("the live copy at %s still stands by, and only a promoted copy holds the company", live.DataPath)
	}
	if errorValue := removeAnEmptyDirectory(dataDirectoryPath); errorValue != nil {
		return errorValue
	}
	if errorValue := os.Rename(live.DataPath, dataDirectoryPath); errorValue != nil {
		return fmt.Errorf("moving the promoted live copy of the company database to %s: %w", dataDirectoryPath, errorValue)
	}
	if errorValue := addToTheAutomaticSettings(dataDirectoryPath, followerRequired); errorValue != nil {
		return errors.Join(fmt.Errorf("making the promoted copy at %s wait for its WAL follower: %w", dataDirectoryPath, errorValue), os.RemoveAll(dataDirectoryPath))
	}
	return removeIfPresent(live.statePath())
}

func (live LiveDatabase) Forget() error {
	return errors.Join(os.RemoveAll(live.DataPath), removeIfPresent(live.statePath()))
}

func (live LiveDatabase) KeepUp(ctx context.Context, destination offsite.Destination, keyring box.Keyring) (LiveProgress, error) {
	state, errorValue := live.state()
	if errorValue != nil {
		return LiveProgress{}, errorValue
	}
	if state.CompanyID != destination.CompanyID || !destination.SealsTo(state.SealingKey) {
		return LiveProgress{}, fmt.Errorf("%w: it was made for another company or company key", ErrLiveDatabaseBehind)
	}
	state, errorValue = stillOfTheCompanysDatabase(ctx, destination, state)
	if errorValue != nil {
		return LiveProgress{}, errorValue
	}
	from, errorValue := state.position()
	if errorValue != nil {
		return LiveProgress{}, errorValue
	}
	kept := KeptPieces{Destination: destination, SystemID: state.SystemID}
	plan, errorValue := planTheCatchUp(ctx, kept, keyring, from)
	if errorValue != nil {
		return LiveProgress{}, errorValue
	}
	if errorValue := live.keepTheHistoryItStandsOn(ctx, kept, keyring, from.Timeline); errorValue != nil {
		return LiveProgress{}, errorValue
	}
	if errorValue := writeThePlan(ctx, kept, keyring, plan, filepath.Join(live.DataPath, walDirectoryName)); errorValue != nil {
		return LiveProgress{}, errorValue
	}
	reached := plan.reachedFrom(from)
	if errorValue := live.keep(state, reached); errorValue != nil {
		return LiveProgress{}, errorValue
	}
	return LiveProgress{BaseBackup: state.BaseBackup, Through: reached, Pieces: len(plan.Pieces)}, nil
}

func (live LiveDatabase) keepTheHistoryItStandsOn(ctx context.Context, kept KeptPieces, keyring box.Keyring, timeline int32) error {
	if timeline == 1 {
		return nil
	}
	historyPath := filepath.Join(live.DataPath, walDirectoryName, TimelineHistory{Timeline: timeline}.FileName())
	if _, errorValue := os.Stat(historyPath); !errors.Is(errorValue, fs.ErrNotExist) {
		return errorValue
	}
	history, errorValue := kept.ReadHistory(ctx, timeline, keyring)
	if errorValue != nil {
		return errorValue
	}
	return writeOwnedLikeItsDirectory(historyPath, history.Content)
}

func stillOfTheCompanysDatabase(ctx context.Context, destination offsite.Destination, state liveState) (liveState, error) {
	names, errorValue := baseBackupNames(ctx, destination)
	if errorValue != nil {
		return state, errorValue
	}
	if len(names) == 0 || slices.Contains([]string{state.BaseBackup, state.NewestOfItsDatabase}, names[len(names)-1]) {
		return state, nil
	}
	newest, errorValue := newestBaseBackupAmong(ctx, destination, names)
	if errors.Is(errorValue, ErrNoBaseBackup) {
		return state, nil
	}
	if errorValue != nil {
		return state, errorValue
	}
	if newest.SystemID != state.SystemID {
		return state, fmt.Errorf("%w: the company database was made again as system %s, and this copy follows system %s", ErrLiveDatabaseBehind, newest.SystemID, state.SystemID)
	}
	state.NewestOfItsDatabase = newest.Name
	return state, nil
}

func (live LiveDatabase) state() (liveState, error) {
	if _, errorValue := os.Stat(filepath.Join(live.DataPath, standbySignalName)); errors.Is(errorValue, fs.ErrNotExist) {
		return liveState{}, ErrNoLiveDatabase
	}
	document, errorValue := os.ReadFile(live.statePath())
	if errors.Is(errorValue, fs.ErrNotExist) {
		return liveState{}, ErrNoLiveDatabase
	}
	if errorValue != nil {
		return liveState{}, errorValue
	}
	var state liveState
	if errorValue := json.Unmarshal(document, &state); errorValue != nil {
		return liveState{}, fmt.Errorf("%w: what it records about itself does not read: %v", ErrLiveDatabaseBehind, errorValue)
	}
	return state, nil
}

func (live LiveDatabase) keep(state liveState, reached Position) error {
	state.Timeline, state.Through = reached.Timeline, reached.LSN.String()
	document, errorValue := json.Marshal(state)
	if errorValue != nil {
		return errorValue
	}
	return durablefile.Write(live.statePath(), document, dataFileMode)
}

func (live LiveDatabase) statePath() string {
	return filepath.Clean(live.DataPath) + liveStateSuffix
}

func removeAnEmptyDirectory(directoryPath string) error {
	entries, errorValue := os.ReadDir(directoryPath)
	if errors.Is(errorValue, fs.ErrNotExist) {
		return nil
	}
	if errorValue != nil {
		return errorValue
	}
	if len(entries) > 0 {
		return fmt.Errorf("%s holds %d entries; the live copy of the company database is moved only into an empty place", directoryPath, len(entries))
	}
	return os.Remove(directoryPath)
}

func removeIfPresent(filePath string) error {
	errorValue := os.Remove(filePath)
	if errors.Is(errorValue, fs.ErrNotExist) {
		return nil
	}
	return errorValue
}
