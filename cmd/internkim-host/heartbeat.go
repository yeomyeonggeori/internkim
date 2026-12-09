package main

import (
	"context"
	"strconv"

	"github.com/yeomyeonggeori/internkim/internal/box"
)

func writeTheHeartbeat(ctx context.Context, session box.Session) error {
	destination := companyDestinationOf(session)
	path := destination.CompanyID + "/lease/" + strconv.FormatInt(session.Lease.Epoch, 10)
	return destination.Store.Put(ctx, path, []byte(strconv.FormatInt(session.Lease.Transition, 10)))
}
