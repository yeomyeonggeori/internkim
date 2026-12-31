package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/durablefile"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
)

const takeOverArchiveFileName = "take-over-archive"

func takeOverArchivePath() string {
	return filepath.Join(blueclaw.CompanyHostBoxStatePath, takeOverArchiveFileName)
}

func companyDestinationOf(session box.Session) offsite.Destination {
	return offsite.Destination{
		Store: offsite.Store{
			ProjectURL:     session.Configuration.CentralPlane.ProjectURL,
			PublishableKey: session.Configuration.CentralPlane.PublishableKey,
			AccessToken:    func() (string, error) { return session.Session.AccessToken, nil },
		},
		CompanyID:  session.Configuration.Company.ID,
		SealingKey: session.SealingKey,
	}
}

type takeOverSource struct {
	Description string
	Snapshot    *offsite.Manifest
	ArchivePath string
}

func takeOverFromTheNewestBackup(ctx context.Context, session box.Session, keyring box.Keyring) error {
	if errorValue := waitForTheLastTakeOver(); errorValue != nil {
		return errorValue
	}
	destination := companyDestinationOf(session)
	source, errorValue := newestSourceToTakeOverFrom(ctx, destination)
	if errorValue != nil {
		return errorValue
	}
	if source, errorValue = source.materialized(ctx, destination, keyring); errorValue != nil {
		return errorValue
	}
	if errorValue := keepTheTakeOverSession(takeOverSessionPath(), session.Session.AccessToken); errorValue != nil {
		return fmt.Errorf("keeping this box's session for the take-over: %w", errorValue)
	}
	return startTheTakeOver(source)
}

func waitForTheLastTakeOver() error {
	state, errorValue := takeOverState()
	if errorValue != nil {
		return errorValue
	}
	switch state {
	case companyhost.ServiceRunning:
		return box.ErrTakeOverUnderway
	case companyhost.ServiceFailed:
		return takeOverRetries().allowARetryWhenItIsTime()
	}
	return takeOverRetries().forget()
}

func newestSourceToTakeOverFrom(ctx context.Context, destination offsite.Destination) (takeOverSource, error) {
	baseBackup, errorValue := walstream.NewestBaseBackup(ctx, destination)
	if errorValue == nil {
		return takeOverSource{Description: "the company's log, from the base backup made " + baseBackup.CreatedAt.UTC().Format(time.RFC3339)}, nil
	}
	if !errors.Is(errorValue, walstream.ErrNoBaseBackup) {
		return takeOverSource{}, errorValue
	}
	manifest, errorValue := offsite.Newest(ctx, destination)
	if errors.Is(errorValue, offsite.ErrNoBackup) {
		return takeOverSource{}, box.ErrNothingToTakeOver
	}
	if errorValue != nil {
		return takeOverSource{}, errorValue
	}
	return takeOverSource{Description: "the snapshot made " + manifest.CreatedAt.UTC().Format(time.RFC3339), Snapshot: &manifest}, nil
}

func (source takeOverSource) materialized(ctx context.Context, destination offsite.Destination, keyring box.Keyring) (takeOverSource, error) {
	if source.Snapshot == nil {
		return source, nil
	}
	archivePath := filepath.Join(companyhost.DefaultBackupDirectoryPath(), strings.TrimSuffix(source.Snapshot.Name, ".json")+".tar")
	if errorValue := os.MkdirAll(filepath.Dir(archivePath), 0o700); errorValue != nil {
		return takeOverSource{}, errorValue
	}
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(blueclaw.CompanyHostBackupsPath, "snapshot-chunks")}
	defer os.RemoveAll(cache.DirectoryPath)
	if errorValue := cache.Materialize(ctx, destination, *source.Snapshot, keyring, archivePath); errorValue != nil {
		return takeOverSource{}, errorValue
	}
	source.ArchivePath = archivePath
	return source, nil
}

func takeOverIsUnderway() bool {
	state, errorValue := takeOverState()
	if errorValue != nil {
		log.Printf("reading whether a take-over is underway: %v", errorValue)
		return false
	}
	return state == companyhost.ServiceRunning
}

func takeOverState() (companyhost.ServiceState, error) {
	return companyhost.StateOfTheService(thisComputer{}, blueclaw.CompanyHostTakeOverServiceName)
}

func startTheTakeOver(source takeOverSource) error {
	if errorValue := nameTheArchiveToTakeOverFrom(takeOverArchivePath(), source.ArchivePath); errorValue != nil {
		return fmt.Errorf("naming the snapshot the take-over restores: %w", errorValue)
	}
	log.Printf("taking the company over from %s", source.Description)
	if errorValue := companyhost.StartTheService(thisComputer{}, blueclaw.CompanyHostTakeOverServiceName, os.Stdout); errorValue != nil {
		return fmt.Errorf("the take-over could not be started: %w", errorValue)
	}
	return box.ErrTakeOverUnderway
}

func nameTheArchiveToTakeOverFrom(path string, archivePath string) error {
	if archivePath != "" {
		return durablefile.Write(path, []byte(archivePath+"\n"), 0o600)
	}
	errorValue := os.Remove(path)
	if errors.Is(errorValue, os.ErrNotExist) {
		return nil
	}
	return errorValue
}

func archiveToTakeOverFrom(path string) (string, error) {
	document, errorValue := os.ReadFile(path)
	if errors.Is(errorValue, os.ErrNotExist) {
		return "", nil
	}
	if errorValue != nil {
		return "", errorValue
	}
	return strings.TrimSpace(string(document)), nil
}

func standDown() error {
	if errorValue := stopTheTakeOver(); errorValue != nil {
		return errorValue
	}
	return companyhost.StandDown(thisComputer{}, os.Stdout)
}

func stopTheServices() error {
	if errorValue := stopTheTakeOver(); errorValue != nil {
		return errorValue
	}
	return companyhost.StopTheServicesKeepingTheWAL(thisComputer{}, os.Stdout)
}

func stopTheTakeOver() error {
	if !takeOverIsUnderway() {
		return nil
	}
	return companyhost.StopTheService(thisComputer{}, blueclaw.CompanyHostTakeOverServiceName, os.Stdout)
}

func standUp() error {
	return companyhost.StandUp(thisComputer{}, os.Stdout)
}

func markThisBoxInstalledUnder(claim box.Session) func(companyID string) error {
	return func(string) error {
		return box.MarkInstalled(blueclaw.CompanyHostBoxStatePath, box.HeldUnder(claim, thisBoxRelease()))
	}
}

func thisBoxDatabaseIsOlderThanTheLog(ctx context.Context) (bool, error) {
	layout, errorValue := thisMachine.find()
	if errorValue != nil {
		return false, errorValue
	}
	kept, errorValue := whatIsKeptOffTheBox(thisBox())
	if errorValue != nil {
		return false, errorValue
	}
	if !kept.holdsTheCompanyKey {
		return false, errors.New("this box holds no company key to read the company's kept WAL with")
	}
	return walstream.IsOlderThanTheLog(ctx, walstream.ReplicationConnection(layout), func(systemID string) walstream.Keeper {
		return walstream.KeptPieces{Destination: kept.destination, SystemID: systemID}
	})
}
