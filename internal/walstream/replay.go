package walstream

import (
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/jackc/pglogrepl"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	walPageBytes          = 8192
	shortPageHeaderBytes  = 24
	longPageHeaderBytes   = 40
	recordHeaderBytes     = 24
	replayPositionQuery   = "SELECT pg_last_wal_replay_lsn()"
	recordLengthFieldSize = 4
)

type Replay struct {
	Answers    bool
	Position   pglogrepl.LSN
	StartingUp bool
	Activity   string
}

func (replay Replay) String() string {
	switch {
	case replay.Answers:
		return "has replayed to " + replay.Position.String()
	case replay.StartingUp:
		return fmt.Sprintf("is starting up (%q)", replay.Activity)
	}
	return "takes no connections"
}

func (live LiveDatabase) ReplayOf(ctx context.Context, connection string) Replay {
	database, errorValue := pgconn.Connect(ctx, connection)
	var databaseError *pgconn.PgError
	if errors.As(errorValue, &databaseError) && databaseError.Code == cannotConnectNowCode {
		return Replay{StartingUp: true, Activity: live.startupActivity(ctx)}
	}
	if errorValue != nil {
		return Replay{}
	}
	defer database.Close(context.Background())
	results, errorValue := database.Exec(ctx, replayPositionQuery).ReadAll()
	if errorValue != nil || len(results) == 0 || len(results[0].Rows) == 0 {
		return Replay{}
	}
	position, errorValue := pglogrepl.ParseLSN(string(results[0].Rows[0][0]))
	if errorValue != nil {
		return Replay{}
	}
	return Replay{Answers: true, Position: position}
}

func (live LiveDatabase) HasReplayed(replay Replay, through Position) (bool, error) {
	if !replay.Answers {
		return false, nil
	}
	if replay.Position >= through.LSN {
		return true, nil
	}
	segmentPath, errorValue := live.segmentPostgreSQLReads(replay.Position, through.Timeline)
	if errorValue != nil {
		return false, errorValue
	}
	if segmentPath == "" {
		return false, nil
	}
	recordEnd, errorValue := endOfTheRecordAt(segmentPath, replay.Position)
	if errorValue != nil {
		return false, errorValue
	}
	return recordEnd > through.LSN, nil
}

func endOfTheRecordAt(segmentPath string, position pglogrepl.LSN) (pglogrepl.LSN, error) {
	start := pastThePageHeader(position)
	segment, errorValue := os.Open(segmentPath)
	if errorValue != nil {
		return 0, errorValue
	}
	defer segment.Close()
	length := make([]byte, recordLengthFieldSize)
	if _, errorValue := segment.ReadAt(length, int64(start%walSegmentBytes)); errorValue != nil {
		return 0, fmt.Errorf("reading the WAL record at %s in %s: %w", start, segmentPath, errorValue)
	}
	return endOfARecord(start, binary.LittleEndian.Uint32(length)), nil
}

func endOfARecord(start pglogrepl.LSN, totalLength uint32) pglogrepl.LSN {
	if totalLength < recordHeaderBytes {
		return start
	}
	position, remaining := start, pglogrepl.LSN(totalLength)
	for {
		pageEnd := position - position%walPageBytes + walPageBytes
		if remaining <= pageEnd-position {
			return position + remaining
		}
		remaining -= pageEnd - position
		position = pastThePageHeader(pageEnd)
	}
}

func pastThePageHeader(position pglogrepl.LSN) pglogrepl.LSN {
	switch {
	case position%walSegmentBytes == 0:
		return position + longPageHeaderBytes
	case position%walPageBytes == 0:
		return position + shortPageHeaderBytes
	}
	return position
}

func (live LiveDatabase) segmentPostgreSQLReads(position pglogrepl.LSN, newest int32) (string, error) {
	timelines, errorValue := live.timelinesNewestFirst(newest)
	if errorValue != nil {
		return "", errorValue
	}
	segment := segmentStartOf(position)
	for _, timeline := range timelines {
		if segmentStartOf(timeline.began) > segment {
			continue
		}
		segmentPath := filepath.Join(live.DataPath, walDirectoryName, segmentFileName(timeline.timeline, position))
		if _, errorValue := os.Stat(segmentPath); errorValue == nil {
			return segmentPath, nil
		} else if !errors.Is(errorValue, fs.ErrNotExist) {
			return "", errorValue
		}
	}
	return "", nil
}

type timelineBeginning struct {
	timeline int32
	began    pglogrepl.LSN
}

func (live LiveDatabase) timelinesNewestFirst(newest int32) ([]timelineBeginning, error) {
	content, errorValue := os.ReadFile(filepath.Join(live.DataPath, walDirectoryName, TimelineHistory{Timeline: newest}.FileName()))
	if errors.Is(errorValue, fs.ErrNotExist) {
		return []timelineBeginning{{timeline: newest}}, nil
	}
	if errorValue != nil {
		return nil, errorValue
	}
	ancestors, errorValue := TimelineHistory{Timeline: newest, Content: content}.Ancestors()
	if errorValue != nil {
		return nil, errorValue
	}
	timelines := []timelineBeginning{}
	began := pglogrepl.LSN(0)
	for _, ancestor := range ancestors {
		timelines = append([]timelineBeginning{{timeline: ancestor.Timeline, began: began}}, timelines...)
		began = ancestor.EndsAt
	}
	return append([]timelineBeginning{{timeline: newest, began: began}}, timelines...), nil
}

func (live LiveDatabase) startupActivity(ctx context.Context) string {
	written, errorValue := os.ReadFile(filepath.Join(live.DataPath, "postmaster.pid"))
	if errorValue != nil {
		return ""
	}
	postmaster, _, _ := strings.Cut(string(written), "\n")
	listed, errorValue := exec.CommandContext(ctx, "ps", "-axo", "ppid=,command=").Output()
	if errorValue != nil {
		return ""
	}
	for _, line := range strings.Split(string(listed), "\n") {
		parent, title, _ := strings.Cut(strings.TrimSpace(line), " ")
		if parent == strings.TrimSpace(postmaster) && strings.Contains(title, ": startup") {
			return strings.TrimSpace(title)
		}
	}
	return ""
}
