package walstream

import (
	"archive/tar"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/jackc/pglogrepl"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
)

const (
	walDirectoryName       = "pg_wal"
	segmentsPerLogicalFile = 0x100000000 / walSegmentBytes
	dataDirectoryMode      = 0o700
	dataFileMode           = 0o600
	recoverySignalName     = "recovery.signal"
	automaticSettingsName  = "postgresql.auto.conf"
	followerRequired       = "synchronous_standby_names = '" + StandbyName + "'\n"
	recoverySettings       = "restore_command = 'false'\nrecovery_target_timeline = 'latest'\n" + followerRequired
)

type Rebuilt struct {
	BaseBackup   BaseBackup
	ReplaysTo    pglogrepl.LSN
	Pieces       int
	lastTimeline int32
}

func RebuildDataDirectory(ctx context.Context, destination offsite.Destination, keyring box.Keyring, cache offsite.ChunkCache, dataDirectoryPath string) (Rebuilt, error) {
	backup, errorValue := NewestBaseBackup(ctx, destination)
	if errorValue != nil {
		return Rebuilt{}, errorValue
	}
	return rebuildFrom(ctx, destination, keyring, cache, backup, dataDirectoryPath, recoverySignalName)
}

func rebuildFrom(ctx context.Context, destination offsite.Destination, keyring box.Keyring, cache offsite.ChunkCache, backup BaseBackup, dataDirectoryPath string, signalName string) (Rebuilt, error) {
	kept := KeptPieces{Destination: destination, SystemID: backup.SystemID}
	plan, errorValue := planTheReplay(ctx, kept, backup, keyring)
	if errorValue != nil {
		return Rebuilt{}, errorValue
	}
	if errorValue := requireAnEmptyDirectory(dataDirectoryPath); errorValue != nil {
		return Rebuilt{}, errorValue
	}
	if errorValue := extractTheDataDirectory(ctx, BaseBackupDestination(destination), keyring, cache, backup, dataDirectoryPath); errorValue != nil {
		return Rebuilt{}, errorValue
	}
	walDirectoryPath := filepath.Join(dataDirectoryPath, walDirectoryName)
	if errorValue := os.MkdirAll(walDirectoryPath, dataDirectoryMode); errorValue != nil {
		return Rebuilt{}, errorValue
	}
	if errorValue := writeThePlan(ctx, kept, keyring, plan, walDirectoryPath); errorValue != nil {
		return Rebuilt{}, errorValue
	}
	if errorValue := askForRecovery(dataDirectoryPath, signalName); errorValue != nil {
		return Rebuilt{}, errorValue
	}
	last := plan.Pieces[len(plan.Pieces)-1]
	return Rebuilt{BaseBackup: backup, ReplaysTo: last.End, Pieces: len(plan.Pieces), lastTimeline: last.Timeline}, nil
}

func writeThePlan(ctx context.Context, kept KeptPieces, keyring box.Keyring, plan replayPlan, walDirectoryPath string) error {
	read := func(reading context.Context, name PieceName) (Piece, error) {
		return kept.Read(reading, name, keyring)
	}
	write := func(piece Piece) error {
		return writeIntoSegments(walDirectoryPath, piece)
	}
	if errorValue := offsite.FetchAhead(ctx, plan.Pieces, read, write); errorValue != nil {
		return errorValue
	}
	for _, history := range plan.Histories {
		if errorValue := writeOwnedLikeItsDirectory(filepath.Join(walDirectoryPath, history.FileName()), history.Content); errorValue != nil {
			return errorValue
		}
	}
	return nil
}

func askForRecovery(dataDirectoryPath string, signalName string) error {
	if errorValue := writeOwnedLikeItsDirectory(filepath.Join(dataDirectoryPath, signalName), nil); errorValue != nil {
		return errorValue
	}
	return addToTheAutomaticSettings(dataDirectoryPath, recoverySettings)
}

func addToTheAutomaticSettings(dataDirectoryPath string, added string) error {
	settings, errorValue := os.OpenFile(filepath.Join(dataDirectoryPath, automaticSettingsName), os.O_APPEND|os.O_CREATE|os.O_WRONLY, dataFileMode)
	if errorValue != nil {
		return errorValue
	}
	if _, errorValue := settings.WriteString(added); errorValue != nil {
		settings.Close()
		return errorValue
	}
	return settings.Close()
}

func requireAnEmptyDirectory(directoryPath string) error {
	entries, errorValue := os.ReadDir(directoryPath)
	if errors.Is(errorValue, fs.ErrNotExist) {
		return os.MkdirAll(directoryPath, dataDirectoryMode)
	}
	if errorValue != nil {
		return errorValue
	}
	if len(entries) > 0 {
		return fmt.Errorf("%s holds %d entries; the database is rebuilt only into an empty directory", directoryPath, len(entries))
	}
	return os.Chmod(directoryPath, dataDirectoryMode)
}

func extractTheDataDirectory(ctx context.Context, destination offsite.Destination, keyring box.Keyring, cache offsite.ChunkCache, backup BaseBackup, dataDirectoryPath string) error {
	index := slices.IndexFunc(backup.Members, func(member hostbackup.Member) bool { return member.Name == DataDirectoryArchive })
	if index < 0 {
		return fmt.Errorf("the base backup %s holds no %s", backup.Name, DataDirectoryArchive)
	}
	if errorValue := cache.FetchMissing(ctx, destination, backup.Chunks[DataDirectoryArchive]); errorValue != nil {
		return fmt.Errorf("fetching what the base backup %s holds: %w", backup.Name, errorValue)
	}
	reading, writing := io.Pipe()
	go func() {
		writing.CloseWithError(cache.WriteMember(ctx, destination, backup.ChunkManifest(), backup.Members[index], keyring, writing))
	}()
	errorValue := extractTar(reading, dataDirectoryPath)
	reading.CloseWithError(errorValue)
	return errorValue
}

func extractTar(source io.Reader, directoryPath string) error {
	archive := tar.NewReader(source)
	for {
		header, errorValue := archive.Next()
		if errors.Is(errorValue, io.EOF) {
			return nil
		}
		if errorValue != nil {
			return fmt.Errorf("reading %s: %w", DataDirectoryArchive, errorValue)
		}
		targetPath, errorValue := pathInside(directoryPath, header.Name)
		if errorValue != nil {
			return errorValue
		}
		if errorValue := extractEntry(archive, header, targetPath); errorValue != nil {
			return fmt.Errorf("writing %s from %s: %w", header.Name, DataDirectoryArchive, errorValue)
		}
	}
}

func pathInside(directoryPath, name string) (string, error) {
	cleaned := filepath.Clean(filepath.FromSlash(name))
	if filepath.IsAbs(cleaned) || cleaned == ".." || strings.HasPrefix(cleaned, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("%s names %q, which lies outside the data directory", DataDirectoryArchive, name)
	}
	return filepath.Join(directoryPath, cleaned), nil
}

func extractEntry(archive *tar.Reader, header *tar.Header, targetPath string) error {
	switch header.Typeflag {
	case tar.TypeDir:
		return os.MkdirAll(targetPath, dataDirectoryMode)
	case tar.TypeReg:
		if errorValue := os.MkdirAll(filepath.Dir(targetPath), dataDirectoryMode); errorValue != nil {
			return errorValue
		}
		file, errorValue := os.OpenFile(targetPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, dataFileMode)
		if errorValue != nil {
			return errorValue
		}
		if _, errorValue := io.Copy(file, archive); errorValue != nil {
			file.Close()
			return errorValue
		}
		return file.Close()
	case tar.TypeSymlink:
		return fmt.Errorf("it is a symbolic link to %s, and a base backup that keeps the data directory alone has none", header.Linkname)
	}
	return fmt.Errorf("it is a tar entry of kind %q, which a data directory does not hold", header.Typeflag)
}

func writeIntoSegments(walDirectoryPath string, piece Piece) error {
	position := piece.Start
	remaining := piece.Bytes
	for len(remaining) > 0 {
		offset := int64(position % walSegmentBytes)
		length := min(int64(len(remaining)), walSegmentBytes-offset)
		if errorValue := writeIntoSegment(filepath.Join(walDirectoryPath, segmentFileName(piece.Timeline, position)), offset, remaining[:length]); errorValue != nil {
			return errorValue
		}
		position += pglogrepl.LSN(length)
		remaining = remaining[length:]
	}
	return nil
}

func writeIntoSegment(segmentPath string, offset int64, contents []byte) error {
	file, errorValue := os.OpenFile(segmentPath, os.O_CREATE|os.O_WRONLY, dataFileMode)
	if errorValue != nil {
		return errorValue
	}
	if errorValue := ownLikeItsDirectory(segmentPath); errorValue != nil {
		file.Close()
		return errorValue
	}
	if errorValue := file.Truncate(walSegmentBytes); errorValue != nil {
		file.Close()
		return errorValue
	}
	if _, errorValue := file.WriteAt(contents, offset); errorValue != nil {
		file.Close()
		return errorValue
	}
	return file.Close()
}

func segmentFileName(timeline int32, position pglogrepl.LSN) string {
	segment := uint64(position) / walSegmentBytes
	return fmt.Sprintf("%08X%08X%08X", uint32(timeline), segment/segmentsPerLogicalFile, segment%segmentsPerLogicalFile)
}
