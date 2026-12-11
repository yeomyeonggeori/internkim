package companyhost

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"
)

const ownDatabaseContents = "this box's own database"

func aBoxWithItsOwnDatabase(t *testing.T) string {
	t.Helper()
	dataPath := filepath.Join(t.TempDir(), "postgres")
	if errorValue := os.MkdirAll(dataPath, 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(filepath.Join(dataPath, "PG_VERSION"), []byte(ownDatabaseContents), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	return dataPath
}

func requireTheOwnDatabaseAlone(t *testing.T, dataPath string) {
	t.Helper()
	held, errorValue := os.ReadFile(filepath.Join(dataPath, "PG_VERSION"))
	if errorValue != nil || string(held) != ownDatabaseContents {
		t.Fatalf("the box's own database is not at %s: %q %v", dataPath, held, errorValue)
	}
	setAside, errorValue := filepath.Glob(dataPath + replacedDataMarker + "*")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(setAside) != 0 {
		t.Fatalf("a failed take-over left copies set aside: %v", setAside)
	}
	if _, errorValue := os.Stat(dataPath + rebuildingMarkerSuffix); !errors.Is(errorValue, os.ErrNotExist) {
		t.Fatalf("a failed take-over left its marker behind: %v", errorValue)
	}
}

func aPromotionThatSucceeds(dataPath string) error {
	if errorValue := os.MkdirAll(dataPath, 0o700); errorValue != nil {
		return errorValue
	}
	return os.WriteFile(filepath.Join(dataPath, "PG_VERSION"), []byte("a promoted live copy"), 0o600)
}

func aPromotionThatFailsHalfway(dataPath string) error {
	if errorValue := aPromotionThatSucceeds(dataPath); errorValue != nil {
		return errorValue
	}
	return errors.New("the live copy could not be promoted")
}

func TestAFailedPromotionLeavesTheBoxsOwnDatabaseWhereItWas(t *testing.T) {
	dataPath := aBoxWithItsOwnDatabase(t)

	_, errorValue := replaceKeepingThisBoxDatabase(dataPath, time.Date(2026, 11, 18, 9, 0, 0, 0, time.UTC), aPromotionThatFailsHalfway, io.Discard)

	if errorValue == nil {
		t.Fatal("a promotion that failed was reported as done")
	}
	requireTheOwnDatabaseAlone(t, dataPath)
}

func TestASecondAttemptAfterAFailedOneStillFindsTheBoxsOwnDatabase(t *testing.T) {
	dataPath := aBoxWithItsOwnDatabase(t)
	first := time.Date(2026, 11, 18, 9, 0, 0, 0, time.UTC)
	replaceKeepingThisBoxDatabase(dataPath, first, aPromotionThatFailsHalfway, io.Discard)

	replaceKeepingThisBoxDatabase(dataPath, first.Add(time.Minute), aPromotionThatFailsHalfway, io.Discard)

	requireTheOwnDatabaseAlone(t, dataPath)
}

func TestATakeOverCutOffMidwayIsDiscardedAndTheDatabaseSetAsideBeforeItIsKept(t *testing.T) {
	dataPath := aBoxWithItsOwnDatabase(t)
	setAsidePath := dataPath + replacedDataMarker + "20261118T090000Z"
	if errorValue := os.Rename(dataPath, setAsidePath); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := aPromotionThatSucceeds(dataPath); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(dataPath+rebuildingMarkerSuffix, nil, 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}

	replacedPath, errorValue := setThisBoxDatabaseAside(dataPath, time.Date(2026, 11, 18, 9, 5, 0, 0, time.UTC))

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if replacedPath != setAsidePath {
		t.Fatalf("the box's own database is said to be at %s, and it was set aside at %s", replacedPath, setAsidePath)
	}
	held, errorValue := os.ReadFile(filepath.Join(setAsidePath, "PG_VERSION"))
	if errorValue != nil || string(held) != ownDatabaseContents {
		t.Fatalf("the copy set aside is no longer the box's own database: %q %v", held, errorValue)
	}
	if _, errorValue := os.Stat(dataPath); !errors.Is(errorValue, os.ErrNotExist) {
		t.Fatalf("the half-placed live copy is still at %s", dataPath)
	}
}
