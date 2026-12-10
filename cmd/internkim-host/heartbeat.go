package main

import (
	"context"
	"strconv"
	"sync"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
)

var layoutOfThisMachine = sync.OnceValues(companyhost.LayoutOfThisMachine)

func thisBoxHeartbeat() *box.Heartbeat {
	return &box.Heartbeat{KeepTheLog: keepWhatTheDatabaseWrote, Write: writeTheHeartbeat}
}

func keepWhatTheDatabaseWrote(ctx context.Context) error {
	layout, errorValue := layoutOfThisMachine()
	if errorValue != nil {
		return errorValue
	}
	return walstream.KeepWhatTheDatabaseWrote(ctx, layout)
}

func writeTheHeartbeat(ctx context.Context, session box.Session) error {
	destination := companyDestinationOf(session)
	path := destination.CompanyID + "/lease/" + strconv.FormatInt(session.Lease.Epoch, 10)
	return destination.Store.Put(ctx, path, []byte(strconv.FormatInt(session.Lease.Transition, 10)))
}
