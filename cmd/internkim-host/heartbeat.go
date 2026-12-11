package main

import (
	"context"
	"strconv"
	"sync"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
)

type knownLayout struct {
	mutex   sync.Mutex
	layout  blueclaw.CompanyHostLayout
	isKnown bool
}

var thisMachine knownLayout

func thisBoxHeartbeat() *box.Heartbeat {
	return &box.Heartbeat{LogKeepsUp: theLogKeepsUp, IsRestoring: takeOverIsUnderway, Write: writeTheHeartbeat}
}

func theLogKeepsUp(ctx context.Context) error {
	layout, errorValue := thisMachine.find()
	if errorValue != nil {
		return errorValue
	}
	return walstream.TheLogKeepsUp(ctx, layout)
}

func (known *knownLayout) find() (blueclaw.CompanyHostLayout, error) {
	known.mutex.Lock()
	defer known.mutex.Unlock()
	if known.isKnown {
		return known.layout, nil
	}
	layout, errorValue := companyhost.LayoutOfThisMachine()
	if errorValue != nil {
		return blueclaw.CompanyHostLayout{}, errorValue
	}
	known.layout, known.isKnown = layout, true
	return layout, nil
}

func writeTheHeartbeat(ctx context.Context, session box.Session) error {
	destination := companyDestinationOf(session)
	path := destination.CompanyID + "/lease/" + strconv.FormatInt(session.Lease.Epoch, 10)
	return destination.Store.Put(ctx, path, []byte(strconv.FormatInt(session.Lease.Transition, 10)))
}
