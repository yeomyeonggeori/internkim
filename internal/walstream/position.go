package walstream

import (
	"fmt"

	"github.com/jackc/pglogrepl"
)

type Position struct {
	Timeline int32
	LSN      pglogrepl.LSN
}

func (position Position) String() string {
	return fmt.Sprintf("%s on timeline %d", position.LSN, position.Timeline)
}
