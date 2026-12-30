package filestream

import (
	"io/fs"
	"os"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
)

const settledAfter = time.Second

type keptStamp struct {
	changedAtNanoseconds int64
	size                 int64
	mode                 fs.FileMode
}

type keptStamps map[string]keptStamp

func stampOf(filePath string, information fs.FileInfo) keptStamp {
	stamp := keptStamp{
		changedAtNanoseconds: lastChangeOf(information).UnixNano(),
		size:                 information.Size(),
		mode:                 information.Mode(),
	}
	writeAheadLog, errorValue := os.Lstat(filePath + hostbackup.WriteAheadLogSuffix)
	if errorValue != nil {
		return stamp
	}
	stamp.changedAtNanoseconds = max(stamp.changedAtNanoseconds, lastChangeOf(writeAheadLog).UnixNano())
	stamp.size += writeAheadLog.Size()
	return stamp
}

func (stamps keptStamps) holds(name string, stamp keptStamp) bool {
	kept, isKept := stamps[name]
	return isKept && kept == stamp
}

func (stamps keptStamps) remember(name string, stamp keptStamp, takenAt time.Time) {
	if takenAt.Sub(time.Unix(0, stamp.changedAtNanoseconds)) <= settledAfter {
		delete(stamps, name)
		return
	}
	stamps[name] = stamp
}
