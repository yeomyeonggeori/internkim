package box

import (
	"context"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	mathrand "math/rand"
	"net/url"
	"os"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	_ "github.com/lib/pq"
)

const (
	pieceEvery         = 300 * time.Millisecond
	worldSetsUpFor     = 75 * time.Second
	faultsFallWithin   = 60 * time.Second
	faultsLastAtMost   = 25 * time.Second
	worldSettlesFor    = 100 * time.Second
	faultsStandApartBy = 30 * time.Second
)

type faultKind string

const (
	powerCut         faultKind = "power cut"
	lineCut          faultKind = "line cut"
	storeHangs       faultKind = "store that does not answer"
	logRefused       faultKind = "store that keeps its heartbeat and refuses its log"
	removal          faultKind = "removal by an administrator"
	everyBoxReplaced faultKind = "claim of a box that replaces every box"
)

type fault struct {
	after    time.Duration
	kind     faultKind
	lasts    time.Duration
	onHolder bool
}

type world struct {
	name                          string
	inheritsABoundLease           bool
	seedingFollowers              int
	holderStoreHangsAtStart       time.Duration
	everyKeepTakes                time.Duration
	takeOver                      takeOver
	followersCatchUpAfterTheLapse time.Duration
	takesWithin                   time.Duration
	faults                        []fault
}

type takeOver struct {
	restoresFor     time.Duration
	followerLagsFor time.Duration
}

func TestTheLeaseNeverLetsTwoBoxesServeAndAlwaysLeavesOneServing(t *testing.T) {
	record := simulatedRecordFor(t)
	for _, described := range append(designedWorlds(), randomWorlds(8)...) {
		t.Run(described.name, func(t *testing.T) {
			t.Parallel()
			runTheWorld(t, record, described)
		})
	}
}

func designedWorlds() []world {
	return []world{
		{name: "the holder loses its power", takesWithin: time.Second, faults: []fault{{kind: powerCut, onHolder: true}}},
		{name: "the holder loses its power while every follower is a round behind the log", followersCatchUpAfterTheLapse: 3 * time.Second, takesWithin: askingOften + time.Second, faults: []fault{{kind: powerCut, onHolder: true}}},
		{name: "the holder loses its line for longer than the lease", faults: []fault{{kind: lineCut, lasts: 25 * time.Second, onHolder: true}}},
		{name: "the holder loses its line for less than the lease", faults: []fault{{kind: lineCut, lasts: 3 * time.Second, onHolder: true}}},
		{name: "the store stops answering the holder", faults: []fault{{kind: storeHangs, lasts: 25 * time.Second, onHolder: true}}},
		{name: "the store keeps the holder's heartbeat and refuses its log", faults: []fault{{kind: logRefused, lasts: 25 * time.Second, onHolder: true}}},
		{name: "the store keeps every piece of the log slowly", everyKeepTakes: 9 * time.Second, faults: []fault{{kind: powerCut, onHolder: true}}},
		{name: "a take-over starts the database seconds before its WAL follower streams", takeOver: takeOver{restoresFor: 15 * time.Second, followerLagsFor: 7 * time.Second}, faults: []fault{{kind: powerCut, onHolder: true}}},
		{name: "a box replaces every box of a company another box held, and its first heartbeats go unanswered", inheritsABoundLease: true, holderStoreHangsAtStart: 20 * time.Second},
		{name: "the holder and then the ready follower lose their power, leaving a follower still seeding", seedingFollowers: 1, faults: []fault{
			{kind: powerCut, onHolder: true},
			{after: faultsStandApartBy, kind: powerCut, onHolder: true},
		}},
		{name: "an administrator removes the holder while a follower lives", faults: []fault{{kind: removal, onHolder: true}}},
		{name: "an administrator replaces every box while the holder's line is cut", faults: []fault{
			{kind: lineCut, lasts: 25 * time.Second, onHolder: true},
			{after: StopAfterTheLastAcceptedSend + 2*heartbeatTick, kind: everyBoxReplaced},
		}},
	}
}

func randomWorlds(count int) []world {
	kinds := []faultKind{powerCut, lineCut, storeHangs, logRefused}
	worlds := make([]world, 0, count)
	for seed := int64(1); seed <= int64(count); seed++ {
		random := mathrand.New(mathrand.NewSource(seed))
		described := world{
			name:                fmt.Sprintf("the world of seed %d", seed),
			inheritsABoundLease: random.Intn(2) == 0,
			seedingFollowers:    random.Intn(2),
		}
		for after := time.Duration(0); after <= faultsFallWithin; after += faultsStandApartBy {
			described.faults = append(described.faults, fault{
				after:    after + time.Duration(random.Int63n(int64(5*time.Second))),
				kind:     kinds[random.Intn(len(kinds))],
				lasts:    time.Second + time.Duration(random.Int63n(int64(faultsLastAtMost-time.Second))),
				onHolder: random.Intn(3) > 0,
			})
		}
		worlds = append(worlds, described)
	}
	return worlds
}

func runTheWorld(t *testing.T, record *simulatedRecord, described world) {
	company := record.newCompany(t, described.inheritsABoundLease)
	start := time.Now()
	running, endTheWorld := context.WithCancel(context.Background())
	defer endTheWorld()

	holder := newSimulatedBox(t, record, company, "a", start, described)
	holder.installTheCompany()
	holder.network.hangUntil(start.Add(described.holderStoreHangsAtStart))
	holder.noteAFault(span{from: start, to: start.Add(described.holderStoreHangsAtStart)})
	record.claim(t, company, holder.key, described.inheritsABoundLease)
	boxes := []*simulatedBox{holder}
	holder.startIn(running)

	time.Sleep(2 * time.Second)
	for index, name := range []string{"b", "c"} {
		follower := newSimulatedBox(t, record, company, name, start, described)
		follower.isSeeding = index < described.seedingFollowers
		record.claim(t, company, follower.key, false)
		record.holdTheCompanyKey(t, follower.key)
		boxes = append(boxes, follower)
		follower.startIn(running)
	}

	for _, planned := range described.faults {
		sleepUntil(start.Add(worldSetsUpFor + planned.after))
		if planned.kind == everyBoxReplaced {
			replacing := newSimulatedBox(t, record, company, "d", start, described)
			replacing.note("is claimed in place of every box of the company")
			record.claim(t, company, replacing.key, true)
			boxes = append(boxes, replacing)
			replacing.startIn(running)
			continue
		}
		if target := faultedBox(t, record, company, boxes, planned.onHolder); target != nil {
			target.suffer(t, planned)
			if planned.kind == powerCut && described.followersCatchUpAfterTheLapse > 0 {
				everyOtherBoxFallsBehind(t, boxes, target, record.leaseLapse(t)+described.followersCatchUpAfterTheLapse)
			}
		}
	}
	sleepUntil(start.Add(worldSetsUpFor + faultsFallWithin + faultsLastAtMost + worldSettlesFor))

	holdingAtTheEnd := record.holder(t, company)
	upAtTheEnd := boxesUp(boxes)
	endTheWorld()
	for _, simulated := range boxes {
		simulated.waitUntilGone()
	}
	assertNoTwoBoxesServedAtOnce(t, boxes, start)
	assertOneLiveBoxServes(t, boxes, upAtTheEnd, holdingAtTheEnd)
	assertNoBoxStoppedByItsClockWithoutAFault(t, boxes, start)
	assertNoBoxServedLongerThanTheLeaseWhileTheStoreRefusedItsLog(t, boxes, start)
	if described.takesWithin > 0 {
		assertTheTakeOverCameWithin(t, record, company, described.takesWithin, boxes)
	}
}

func everyOtherBoxFallsBehind(t *testing.T, boxes []*simulatedBox, holder *simulatedBox, catchesUpAfter time.Duration) {
	for _, simulated := range boxes {
		if simulated != holder && simulated.isAlive() {
			simulated.fallBehindFor(t, catchesUpAfter)
		}
	}
}

// A holder that dies before it acknowledged a bound can never be taken from,
// as docs/kim-mini.mdx says, so a fault falls on a holder only once it has.
func faultedBox(t *testing.T, record *simulatedRecord, company string, boxes []*simulatedBox, onHolder bool) *simulatedBox {
	holding := record.holder(t, company)
	if onHolder && !record.holderAcknowledgedItsBound(t, company) {
		return nil
	}
	for _, simulated := range boxes {
		if simulated.isAlive() && (simulated.key == holding) == onHolder {
			return simulated
		}
	}
	return nil
}

func sleepUntil(moment time.Time) {
	time.Sleep(time.Until(moment))
}

func boxesUp(boxes []*simulatedBox) []*simulatedBox {
	up := []*simulatedBox{}
	for _, simulated := range boxes {
		if simulated.isAlive() && simulated.isUp() {
			up = append(up, simulated)
		}
	}
	return up
}

type span struct{ from, to time.Time }

type simulatedBox struct {
	name      string
	key       string
	company   string
	record    *simulatedRecord
	start     time.Time
	isSeeding bool
	world     world
	network   *simulatedNetwork
	heartbeat *Heartbeat
	watch     *HolderWatch
	woken     chan struct{}
	gone      chan struct{}

	mutex          sync.Mutex
	isDead         bool
	isServing      bool
	isInstalled    bool
	databaseRuns   bool
	endTheTakeOver context.CancelFunc
	log            *LogProgress
	upSince        time.Time
	hasUnkeptLog   bool
	keptThrough    uint64
	served         []span
	faults         []span
	logRefusals    []span
	stoppedAt      []time.Time
	happened       []string
}

func newSimulatedBox(t *testing.T, record *simulatedRecord, company, name string, start time.Time, described world) *simulatedBox {
	simulated := &simulatedBox{
		name:    name,
		key:     name + "-" + randomHex(t, 20),
		company: company,
		record:  record,
		start:   start,
		world:   described,
		network: &simulatedNetwork{powerGone: make(chan struct{})},
		watch:   &HolderWatch{},
		woken:   make(chan struct{}, 1),
		gone:    make(chan struct{}),
		log:     &LogProgress{},
	}
	simulated.heartbeat = &Heartbeat{LogKeepsUp: simulated.logKeepsUp, IsRestoring: simulated.isRestoring, Write: simulated.writeHeartbeat}
	return simulated
}

func (simulated *simulatedBox) installTheCompany() {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	simulated.isInstalled, simulated.databaseRuns = true, true
	simulated.log.Follows(simulated.keptThrough)
}

func (simulated *simulatedBox) startIn(world context.Context) {
	living, die := context.WithCancel(world)
	go func() {
		select {
		case <-simulated.network.powerGone:
			die()
		case <-living.Done():
		}
	}()
	go simulated.shipTheLog(living)
	go func() {
		defer close(simulated.gone)
		defer die()
		simulated.live(living)
	}()
}

func (simulated *simulatedBox) live(ctx context.Context) {
	defer simulated.heartbeat.Release()
	defer simulated.watch.end()
	defer simulated.servicesDown("its power is gone or the world ended")
	for {
		wait := simulated.step(ctx)
		select {
		case <-ctx.Done():
			return
		case <-simulated.woken:
		case <-time.After(wait):
		}
	}
}

func (simulated *simulatedBox) step(ctx context.Context) time.Duration {
	if simulated.network.isCut() {
		return announceInterval
	}
	checkedIn, errorValue := simulated.record.checkIn(ctx, simulated.key, simulated.isStillSeeding(), simulated.heartbeat.Acknowledgment())
	if errorValue != nil {
		simulated.note("its check-in failed: %v", errorValue)
		return announceInterval
	}
	if !checkedIn.isOfTheCompany {
		simulated.watch.end()
		simulated.heartbeat.Release()
		simulated.leaveService("the record has it as no box of the company")
		return companyCheckInterval
	}
	if !checkedIn.holdsTheCompany {
		simulated.heartbeat.Release()
		simulated.leaveService("the lease names another box")
		simulated.watch.start(ctx, simulated.askToTake, simulated.wake)
		return companyCheckInterval
	}
	session := checkedIn.session
	simulated.watch.end()
	simulated.holdTheCompany(ctx)
	simulated.heartbeat.Hold(ctx, session, StandingHooks{
		StandDown: func() error { simulated.stopByItsOwnClock(); return nil },
		StandUp:   func() error { simulated.standUp(); return nil },
	})
	return simulated.heartbeat.CheckWithin(companyCheckInterval)
}

func (simulated *simulatedBox) isStillSeeding() bool {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	return simulated.isSeeding
}

func (simulated *simulatedBox) fallBehindFor(t *testing.T, catchesUpAfter time.Duration) {
	simulated.mutex.Lock()
	simulated.isSeeding = true
	simulated.mutex.Unlock()
	simulated.note("falls a round behind the log")
	simulated.record.mustExec(t, forgetHowFarAFollowerFollowed, simulated.key)
	go func() {
		time.Sleep(catchesUpAfter)
		simulated.mutex.Lock()
		simulated.isSeeding = false
		simulated.mutex.Unlock()
		simulated.note("follows the log again")
		if _, errorValue := simulated.record.database.Exec(reportThatAFollowerFollowed, simulated.key); errorValue != nil {
			t.Errorf("box %s reporting that it follows the log again: %v", simulated.name, errorValue)
		}
	}()
}

func (simulated *simulatedBox) askToTake(ctx context.Context) (LeaseClaim, error) {
	if simulated.network.isCut() {
		return LeaseClaim{}, errors.New("the line is cut")
	}
	claim, errorValue := simulated.record.take(ctx, simulated.key)
	if errorValue == nil && claim.Outcome == LeaseTaken && claim.Epoch != nil {
		simulated.note("takes the company at epoch %d", *claim.Epoch)
	}
	return claim, errorValue
}

func (simulated *simulatedBox) wake() {
	select {
	case simulated.woken <- struct{}{}:
	default:
	}
}

func (simulated *simulatedBox) writeHeartbeat(ctx context.Context, session Session) error {
	if simulated.network.isCut() {
		return errors.New("the line is cut")
	}
	if errorValue := simulated.network.waitWhileTheStoreHangs(ctx); errorValue != nil {
		return errorValue
	}
	return simulated.record.writeHeartbeat(ctx, simulated.company, simulated.key, *session.Lease)
}

func (simulated *simulatedBox) logKeepsUp(context.Context) error {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	if !simulated.databaseRuns {
		return nil
	}
	return simulated.log.KeepsUp()
}

func (simulated *simulatedBox) isRestoring() bool {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	return simulated.endTheTakeOver != nil
}

func (simulated *simulatedBox) shipTheLog(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(pieceEvery):
		}
		if progress, hasAPiece := simulated.pieceToShip(); hasAPiece {
			simulated.keepAPiece(ctx, progress)
		}
	}
}

func (simulated *simulatedBox) pieceToShip() (*LogProgress, bool) {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	return simulated.log, simulated.databaseRuns && (simulated.hasUnkeptLog || !simulated.upSince.IsZero())
}

func (simulated *simulatedBox) keepAPiece(ctx context.Context, progress *LogProgress) {
	progress.StartsKeeping()
	select {
	case <-ctx.Done():
		return
	case <-time.After(simulated.world.everyKeepTakes):
	}
	errorValue := simulated.sendTheLog(ctx)
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	if progress != simulated.log {
		return
	}
	simulated.hasUnkeptLog = errorValue != nil
	if errorValue != nil {
		progress.FailedToKeep(simulated.keptThrough+1, errorValue)
		return
	}
	progress.HasKept()
	simulated.keptThrough++
}

func (simulated *simulatedBox) sendTheLog(ctx context.Context) error {
	if simulated.network.isCut() {
		return errors.New("the line is cut")
	}
	if errorValue := simulated.network.waitWhileTheStoreHangs(ctx); errorValue != nil {
		return errorValue
	}
	if simulated.network.refusesTheLog() {
		return errors.New("the store refuses its log")
	}
	return nil
}

func (simulated *simulatedBox) suffer(t *testing.T, planned fault) {
	simulated.note("suffers a %s lasting %s", planned.kind, planned.lasts)
	switch planned.kind {
	case powerCut:
		simulated.mutex.Lock()
		simulated.isDead = true
		simulated.mutex.Unlock()
		simulated.network.cutThePower()
	case lineCut:
		simulated.network.cutUntil(time.Now().Add(planned.lasts))
		simulated.noteAFault(span{from: time.Now(), to: time.Now().Add(planned.lasts)})
	case storeHangs:
		simulated.network.hangUntil(time.Now().Add(planned.lasts))
		simulated.noteAFault(span{from: time.Now(), to: time.Now().Add(planned.lasts)})
	case logRefused:
		refusal := span{from: time.Now(), to: time.Now().Add(planned.lasts)}
		simulated.network.refuseTheLogUntil(refusal.to)
		simulated.noteAFault(refusal)
		simulated.mutex.Lock()
		simulated.logRefusals = append(simulated.logRefusals, refusal)
		simulated.mutex.Unlock()
	case removal:
		simulated.record.mustExec(t, "delete from public.box where public_key = $1", simulated.key)
		simulated.noteAFault(span{from: time.Now(), to: time.Now().Add(faultsLastAtMost)})
	}
}

func (simulated *simulatedBox) noteAFault(window span) {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	simulated.faults = append(simulated.faults, window)
}

func (simulated *simulatedBox) stopByItsOwnClock() {
	simulated.mutex.Lock()
	simulated.stoppedAt = append(simulated.stoppedAt, time.Now())
	simulated.abandonTheTakeOver()
	simulated.mutex.Unlock()
	simulated.servicesDown("its own clock ran past its last accepted heartbeat")
}

func (simulated *simulatedBox) standUp() {
	simulated.mutex.Lock()
	isInstalled := simulated.isInstalled
	simulated.mutex.Unlock()
	if isInstalled {
		simulated.servicesUp("the store accepts its heartbeat again")
	}
}

func (simulated *simulatedBox) sufferedAFaultWithin(window span) bool {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	for _, suffered := range simulated.faults {
		if !suffered.from.After(window.to) && !suffered.to.Before(window.from) {
			return true
		}
	}
	return false
}

func (simulated *simulatedBox) momentsItStoppedByItsClock() []time.Time {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	return append([]time.Time(nil), simulated.stoppedAt...)
}

func (simulated *simulatedBox) holdTheCompany(ctx context.Context) {
	simulated.mutex.Lock()
	isNew := !simulated.isServing
	simulated.isServing = true
	isInstalled, isRestoring := simulated.isInstalled, simulated.endTheTakeOver != nil
	simulated.mutex.Unlock()
	if isInstalled && isNew {
		simulated.servicesUp("the lease names it the holder")
	}
	if !isInstalled && !isRestoring {
		simulated.startTheTakeOver(ctx)
	}
}

func (simulated *simulatedBox) startTheTakeOver(ctx context.Context) {
	restoring, endTheTakeOver := context.WithCancel(ctx)
	simulated.mutex.Lock()
	simulated.endTheTakeOver = endTheTakeOver
	simulated.mutex.Unlock()
	simulated.note("starts taking the company over")
	go simulated.takeOver(restoring)
}

func (simulated *simulatedBox) takeOver(ctx context.Context) {
	if !waitFor(ctx, simulated.world.takeOver.restoresFor) {
		return
	}
	simulated.mutex.Lock()
	simulated.databaseRuns = true
	simulated.mutex.Unlock()
	if !waitFor(ctx, simulated.world.takeOver.followerLagsFor) {
		return
	}
	simulated.mutex.Lock()
	if ctx.Err() != nil {
		simulated.mutex.Unlock()
		return
	}
	simulated.log.Follows(simulated.keptThrough)
	simulated.isInstalled = true
	simulated.endTheTakeOver()
	simulated.endTheTakeOver = nil
	simulated.mutex.Unlock()
	simulated.servicesUp("its take-over finished")
}

func (simulated *simulatedBox) abandonTheTakeOver() {
	if simulated.endTheTakeOver == nil {
		return
	}
	simulated.endTheTakeOver()
	simulated.endTheTakeOver = nil
	simulated.databaseRuns = false
}

func waitFor(ctx context.Context, wait time.Duration) bool {
	select {
	case <-ctx.Done():
		return false
	case <-time.After(wait):
		return true
	}
}

func (simulated *simulatedBox) leaveService(why string) {
	simulated.mutex.Lock()
	simulated.abandonTheTakeOver()
	simulated.isServing, simulated.isInstalled, simulated.databaseRuns, simulated.hasUnkeptLog = false, false, false, false
	simulated.log = &LogProgress{}
	simulated.mutex.Unlock()
	simulated.servicesDown(why)
}

func (simulated *simulatedBox) servicesUp(why string) {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	if !simulated.upSince.IsZero() {
		return
	}
	simulated.upSince = time.Now()
	simulated.happened = append(simulated.happened, simulated.stamp()+" starts the company's services: "+why)
}

func (simulated *simulatedBox) servicesDown(why string) {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	if simulated.upSince.IsZero() {
		return
	}
	simulated.served = append(simulated.served, span{from: simulated.upSince, to: time.Now()})
	simulated.upSince = time.Time{}
	simulated.happened = append(simulated.happened, simulated.stamp()+" stops the company's services: "+why)
}

func (simulated *simulatedBox) note(format string, arguments ...any) {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	simulated.happened = append(simulated.happened, simulated.stamp()+" "+fmt.Sprintf(format, arguments...))
}

func (simulated *simulatedBox) stamp() string {
	return fmt.Sprintf("%6.1fs box %s", time.Since(simulated.start).Seconds(), simulated.name)
}

func (simulated *simulatedBox) isAlive() bool {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	return !simulated.isDead
}

func (simulated *simulatedBox) isUp() bool {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	return !simulated.upSince.IsZero()
}

func (simulated *simulatedBox) waitUntilGone() {
	<-simulated.gone
}

func (simulated *simulatedBox) refusalsOfItsLog() []span {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	return append([]span(nil), simulated.logRefusals...)
}

func (simulated *simulatedBox) spans() []span {
	simulated.mutex.Lock()
	defer simulated.mutex.Unlock()
	return append([]span(nil), simulated.served...)
}

type simulatedNetwork struct {
	powerGone chan struct{}

	mutex          sync.Mutex
	cutEnds        time.Time
	hangEnds       time.Time
	logRefusalEnds time.Time
	isPowerOff     bool
}

func (network *simulatedNetwork) isCut() bool {
	network.mutex.Lock()
	defer network.mutex.Unlock()
	return time.Now().Before(network.cutEnds)
}

func (network *simulatedNetwork) cutUntil(moment time.Time) {
	network.mutex.Lock()
	defer network.mutex.Unlock()
	network.cutEnds = moment
}

func (network *simulatedNetwork) hangUntil(moment time.Time) {
	network.mutex.Lock()
	defer network.mutex.Unlock()
	network.hangEnds = moment
}

func (network *simulatedNetwork) refuseTheLogUntil(moment time.Time) {
	network.mutex.Lock()
	defer network.mutex.Unlock()
	network.logRefusalEnds = moment
}

func (network *simulatedNetwork) refusesTheLog() bool {
	network.mutex.Lock()
	defer network.mutex.Unlock()
	return time.Now().Before(network.logRefusalEnds)
}

func (network *simulatedNetwork) cutThePower() {
	network.mutex.Lock()
	defer network.mutex.Unlock()
	if !network.isPowerOff {
		network.isPowerOff = true
		close(network.powerGone)
	}
}

func (network *simulatedNetwork) waitWhileTheStoreHangs(ctx context.Context) error {
	network.mutex.Lock()
	hangEnds := network.hangEnds
	network.mutex.Unlock()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(time.Until(hangEnds)):
		return nil
	}
}

func assertNoTwoBoxesServedAtOnce(t *testing.T, boxes []*simulatedBox, start time.Time) {
	for first := range boxes {
		for second := first + 1; second < len(boxes); second++ {
			for _, one := range boxes[first].spans() {
				for _, other := range boxes[second].spans() {
					overlapFrom, overlapTo := latest(one.from, other.from), earliest(one.to, other.to)
					if overlapFrom.Before(overlapTo) {
						t.Errorf("boxes %s and %s both ran the company's services from %.1fs to %.1fs\n%s",
							boxes[first].name, boxes[second].name, overlapFrom.Sub(start).Seconds(), overlapTo.Sub(start).Seconds(), whatHappened(boxes))
					}
				}
			}
		}
	}
}

func assertOneLiveBoxServes(t *testing.T, boxes []*simulatedBox, upAtTheEnd []*simulatedBox, servingAtTheEnd string) {
	alive := 0
	for _, simulated := range boxes {
		if simulated.isAlive() {
			alive++
		}
	}
	if alive == 0 {
		return
	}
	if len(upAtTheEnd) != 1 {
		t.Errorf("%d of %d live boxes ran the company's services once every fault had passed, want one\n%s", len(upAtTheEnd), alive, whatHappened(boxes))
		return
	}
	if upAtTheEnd[0].key != servingAtTheEnd {
		t.Errorf("box %s ran the company's services at the end, but the record names another box\n%s", upAtTheEnd[0].name, whatHappened(boxes))
	}
}

func assertNoBoxStoppedByItsClockWithoutAFault(t *testing.T, boxes []*simulatedBox, start time.Time) {
	for _, simulated := range boxes {
		for _, moment := range simulated.momentsItStoppedByItsClock() {
			window := span{from: moment.Add(-StopAfterTheLastAcceptedSend - heartbeatTick), to: moment}
			if !simulated.sufferedAFaultWithin(window) {
				t.Errorf("box %s stopped its services by its own clock at %.1fs with no line cut or unanswered store in the %s before\n%s",
					simulated.name, moment.Sub(start).Seconds(), StopAfterTheLastAcceptedSend+heartbeatTick, whatHappened(boxes))
			}
		}
	}
}

func assertNoBoxServedLongerThanTheLeaseWhileTheStoreRefusedItsLog(t *testing.T, boxes []*simulatedBox, start time.Time) {
	allowed := HeartbeatEvery + StopAfterTheLastAcceptedSend + heartbeatTick
	for _, simulated := range boxes {
		for _, refusal := range simulated.refusalsOfItsLog() {
			for _, served := range simulated.spans() {
				overlapFrom, overlapTo := latest(refusal.from, served.from), earliest(refusal.to, served.to)
				if overlapTo.Sub(overlapFrom) > allowed {
					t.Errorf("box %s ran the company's services from %.1fs to %.1fs while the store refused its log, longer than the %s a holder takes to stop once no heartbeat of it is kept\n%s",
						simulated.name, overlapFrom.Sub(start).Seconds(), overlapTo.Sub(start).Seconds(), allowed, whatHappened(boxes))
				}
			}
		}
	}
}

func whatHappened(boxes []*simulatedBox) string {
	lines := []string{}
	for _, simulated := range boxes {
		simulated.mutex.Lock()
		lines = append(lines, simulated.happened...)
		simulated.mutex.Unlock()
	}
	sort.Strings(lines)
	return strings.Join(lines, "\n")
}

func earliest(one, other time.Time) time.Time {
	if one.Before(other) {
		return one
	}
	return other
}

type simulatedRecord struct {
	database *sql.DB
}

func simulatedRecordFor(t *testing.T) *simulatedRecord {
	t.Helper()
	connectionString := os.Getenv("SUPABASE_DB_URL")
	if connectionString == "" {
		t.Skip("runs in tools/verify's plane group, which exports SUPABASE_DB_URL for the local plane's database")
	}
	parsed, errorValue := url.Parse(connectionString)
	if errorValue != nil {
		t.Fatalf("parse SUPABASE_DB_URL: %v", errorValue)
	}
	query := parsed.Query()
	if query.Get("sslmode") == "" {
		query.Set("sslmode", "disable")
	}
	parsed.RawQuery = query.Encode()
	database, errorValue := sql.Open("postgres", parsed.String())
	if errorValue != nil {
		t.Fatalf("open the local plane's database: %v", errorValue)
	}
	t.Cleanup(func() { database.Close() })
	return &simulatedRecord{database: database}
}

func (record *simulatedRecord) newCompany(t *testing.T, inheritsABoundLease bool) string {
	company := randomUUID(t)
	record.mustExec(t, "insert into public.company (id, name, slug, country, locale, timezone) values ($1, '샘플회사', $2, 'KR', 'ko', 'Asia/Seoul')",
		company, "lease-simulation-"+company[:8])
	record.mustExec(t, "insert into storage.objects (bucket_id, name, created_at, updated_at) values ('box_backup', $1, now() - interval '1 hour', now() - interval '1 hour')",
		company+"/base/internkim-base-20261210T000000Z.json")
	if inheritsABoundLease {
		goneKey := "a-box-long-gone-" + company
		record.mustExec(t, "insert into public.box (public_key, company_id, encryption_key) values ($1, $2, $3)", goneKey, company, randomHex(t, 43))
		record.mustExec(t, "insert into public.company_lease (company_id, epoch, transition, is_bounded, acknowledged_transition, held_since, holder_key) "+
			"values ($1, 5, 9, true, 9, now() - interval '1 hour', $2)", company, goneKey)
	}
	t.Cleanup(func() { record.removeCompany(t, company) })
	return company
}

func (record *simulatedRecord) removeCompany(t *testing.T, company string) {
	transaction, errorValue := record.database.Begin()
	if errorValue != nil {
		t.Errorf("remove the simulated company: %v", errorValue)
		return
	}
	defer transaction.Rollback()
	statements := []struct {
		text      string
		arguments []any
	}{
		{"set local storage.allow_delete_query = 'true'", nil},
		{"delete from storage.objects where bucket_id = 'box_backup' and name like $1", []any{company + "/%"}},
		{"delete from public.company where id = $1", []any{company}},
	}
	for _, statement := range statements {
		if _, errorValue := transaction.Exec(statement.text, statement.arguments...); errorValue != nil {
			t.Errorf("remove the simulated company: %v", errorValue)
			return
		}
	}
	if errorValue := transaction.Commit(); errorValue != nil {
		t.Errorf("remove the simulated company: %v", errorValue)
	}
}

func (record *simulatedRecord) claim(t *testing.T, company, key string, isReplacing bool) {
	record.mustExec(t, "select public.keep_claimed_box($1, $2, $3, null, $4)", company, key, randomHex(t, 43), isReplacing)
	record.mustExec(t, "update public.box set last_seen_at = now() where public_key = $1", key)
}

func (record *simulatedRecord) holdTheCompanyKey(t *testing.T, key string) {
	record.mustExec(t, "update public.box set sealed_company_key = '{\"version\":1}'::jsonb where public_key = $1", key)
}

const (
	reportThatAFollowerFollowed   = "select public.note_box_followed($1, now())"
	forgetHowFarAFollowerFollowed = "update public.box set followed_through = null where public_key = $1"
)

type checkInAnswer struct {
	isOfTheCompany  bool
	holdsTheCompany bool
	session         Session
}

func (record *simulatedRecord) checkIn(ctx context.Context, key string, isSeeding bool, acknowledged *int64) (checkInAnswer, error) {
	askedAt := time.Now()
	var holdsTheCompany sql.NullBool
	if errorValue := record.database.QueryRowContext(ctx, "select public.note_box_checked_in($1, null)", key).Scan(&holdsTheCompany); errorValue != nil {
		return checkInAnswer{}, errorValue
	}
	if !holdsTheCompany.Valid {
		return checkInAnswer{}, nil
	}
	if !holdsTheCompany.Bool && isSeeding {
		return checkInAnswer{isOfTheCompany: true}, nil
	}
	if !holdsTheCompany.Bool {
		_, errorValue := record.database.ExecContext(ctx, reportThatAFollowerFollowed, key)
		return checkInAnswer{isOfTheCompany: true}, errorValue
	}
	sent := int64(-1)
	if acknowledged != nil {
		sent = *acknowledged
	}
	lease := Lease{QuietMilliseconds: new(int64)}
	errorValue := record.database.QueryRowContext(ctx, "select epoch, transition, is_bounded, quiet_milliseconds from public.note_lease_seen_by_holder($1, $2)", key, sent).
		Scan(&lease.Epoch, &lease.Transition, &lease.IsBounded, lease.QuietMilliseconds)
	if errors.Is(errorValue, sql.ErrNoRows) {
		return checkInAnswer{isOfTheCompany: true}, nil
	}
	if errorValue != nil {
		return checkInAnswer{}, errorValue
	}
	return checkInAnswer{isOfTheCompany: true, holdsTheCompany: true, session: Session{HoldsTheCompany: true, Lease: &lease, askedAt: askedAt}}, nil
}

func (record *simulatedRecord) take(ctx context.Context, key string) (LeaseClaim, error) {
	claim := LeaseClaim{}
	var epoch, lapsesIn sql.NullInt64
	errorValue := record.database.QueryRowContext(ctx, "select outcome, epoch, lapses_in_milliseconds from public.take_the_company_if_its_holder_stopped($1)", key).
		Scan(&claim.Outcome, &epoch, &lapsesIn)
	if epoch.Valid {
		claim.Epoch = &epoch.Int64
	}
	if lapsesIn.Valid {
		claim.LapsesInMilliseconds = &lapsesIn.Int64
	}
	return claim, errorValue
}

func (record *simulatedRecord) leaseLapse(t *testing.T) time.Duration {
	var milliseconds int64
	if errorValue := record.database.QueryRow("select (extract(epoch from internal.company_lease_lapse()) * 1000)::bigint").Scan(&milliseconds); errorValue != nil {
		t.Fatalf("read the lease lapse: %v", errorValue)
	}
	return time.Duration(milliseconds) * time.Millisecond
}

const secondsFromTheMomentTheHolderCouldBeTaken = `
select extract(epoch from taken.held_since - greatest(
  heartbeat.last_written + internal.company_lease_lapse(),
  coalesce(taker.followed_through, '-infinity')
))
from public.company_lease as taken
join public.box as taker on taker.public_key = taken.holder_key
cross join lateral (
  select max(coalesce(kept.updated_at, kept.created_at)) as last_written
  from storage.objects as kept
  where kept.bucket_id = 'box_backup' and kept.name = taken.company_id::text || '/lease/' || (taken.epoch - 1)::text
) as heartbeat
where taken.company_id = $1`

func assertTheTakeOverCameWithin(t *testing.T, record *simulatedRecord, company string, within time.Duration, boxes []*simulatedBox) {
	var seconds sql.NullFloat64
	if errorValue := record.database.QueryRow(secondsFromTheMomentTheHolderCouldBeTaken, company).Scan(&seconds); errorValue != nil {
		t.Fatalf("read when the company was taken: %v", errorValue)
	}
	if !seconds.Valid {
		t.Errorf("no box took the company from a holder whose heartbeat the record kept\n%s", whatHappened(boxes))
		return
	}
	took := time.Duration(seconds.Float64 * float64(time.Second))
	t.Logf("a follower took the company %s after it could", took.Round(time.Millisecond))
	if took > within {
		t.Errorf("a follower took the company %s after the holder's lease lapsed and it had followed the log, want within %s\n%s", took.Round(time.Millisecond), within, whatHappened(boxes))
	}
}

func (record *simulatedRecord) writeHeartbeat(ctx context.Context, company, key string, lease Lease) error {
	claims, errorValue := json.Marshal(map[string]any{
		"role":         "authenticated",
		"app_metadata": map[string]string{"company_id": company, "fleet_id": key},
	})
	if errorValue != nil {
		return errorValue
	}
	transaction, errorValue := record.database.BeginTx(ctx, nil)
	if errorValue != nil {
		return errorValue
	}
	defer transaction.Rollback()
	statements := []struct {
		text      string
		arguments []any
	}{
		{"set local role authenticated", nil},
		{"select set_config('request.jwt.claims', $1, true)", []any{string(claims)}},
		{keepTheHeartbeatObject, []any{fmt.Sprintf("%s/lease/%d", company, lease.Epoch)}},
	}
	for _, statement := range statements {
		if _, errorValue := transaction.ExecContext(ctx, statement.text, statement.arguments...); errorValue != nil {
			return errorValue
		}
	}
	return transaction.Commit()
}

const keepTheHeartbeatObject = "with kept as (" +
	"update storage.objects set updated_at = now() where bucket_id = 'box_backup' and name = $1 and archived_at is null returning id" +
	") insert into storage.objects (bucket_id, name) select 'box_backup', $1 where not exists (select 1 from kept)"

func (record *simulatedRecord) holder(t *testing.T, company string) string {
	var key sql.NullString
	errorValue := record.database.QueryRow("select holder_key from public.company_lease where company_id = $1", company).Scan(&key)
	if errorValue != nil && !errors.Is(errorValue, sql.ErrNoRows) {
		t.Fatalf("read which box holds the company: %v", errorValue)
	}
	return key.String
}

func (record *simulatedRecord) holderAcknowledgedItsBound(t *testing.T, company string) bool {
	var hasAcknowledged bool
	errorValue := record.database.QueryRow(
		"select coalesce(bool_and(is_bounded and acknowledged_transition = transition), false) from public.company_lease where company_id = $1", company).
		Scan(&hasAcknowledged)
	if errorValue != nil {
		t.Fatalf("read the company's lease: %v", errorValue)
	}
	return hasAcknowledged
}

func (record *simulatedRecord) mustExec(t *testing.T, statement string, arguments ...any) {
	t.Helper()
	if _, errorValue := record.database.Exec(statement, arguments...); errorValue != nil {
		t.Fatalf("%s: %v", statement, errorValue)
	}
}

func randomUUID(t *testing.T) string {
	raw := randomBytes(t, 16)
	raw[6] = raw[6]&0x0f | 0x40
	raw[8] = raw[8]&0x3f | 0x80
	encoded := hex.EncodeToString(raw)
	return encoded[0:8] + "-" + encoded[8:12] + "-" + encoded[12:16] + "-" + encoded[16:20] + "-" + encoded[20:32]
}

func randomHex(t *testing.T, length int) string {
	return hex.EncodeToString(randomBytes(t, length))[:length]
}
