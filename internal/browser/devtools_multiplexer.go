package browser

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
)

const (
	devtoolsAttachedEvent   = "Target.attachedToTarget"
	devtoolsDetachedEvent   = "Target.detachedFromTarget"
	devtoolsAttachToTarget  = "Target.attachToTarget"
	devtoolsAttachToBrowser = "Target.attachToBrowserTarget"
	devtoolsSetAutoAttach   = "Target.setAutoAttach"
	devtoolsDetachFrom      = "Target.detachFromTarget"
	devtoolsClientBacklog   = 1024
	devtoolsServerErrorCode = -32000
)

var errDevtoolsPipeClosed = errors.New("the device browser's DevTools pipe closed")

type devtoolsClient struct {
	outgoing     chan []byte
	left         chan struct{}
	leaving      sync.Once
	isPageSocket bool
	pageSession  string
}

func newDevtoolsClient(isPageSocket bool) *devtoolsClient {
	return &devtoolsClient{outgoing: make(chan []byte, devtoolsClientBacklog), left: make(chan struct{}), isPageSocket: isPageSocket}
}

func (client *devtoolsClient) leave() {
	client.leaving.Do(func() { close(client.left) })
}

type pendingCommand struct {
	client     *devtoolsClient
	clientID   int64
	answer     chan devtoolsFrame
	endsAttach bool
}

type attachUnderWay struct {
	client       *devtoolsClient
	targetID     string
	isPageSocket bool
}

type devtoolsMultiplexer struct {
	pipe             *devtoolsPipe
	mutex            sync.Mutex
	lastID           int64
	pending          map[int64]pendingCommand
	sessions         map[string]*devtoolsClient
	clients          map[*devtoolsClient]bool
	autoAttachHolder *devtoolsClient
	fileChoosers     fileChooserSharing
	attaching        attachUnderWay
	attachTurn       chan struct{}
	ended            chan struct{}
}

func newDevtoolsMultiplexer(pipe *devtoolsPipe, kind DeviceBrowserKind) *devtoolsMultiplexer {
	multiplexer := &devtoolsMultiplexer{
		pipe:         pipe,
		pending:      map[int64]pendingCommand{},
		sessions:     map[string]*devtoolsClient{},
		clients:      map[*devtoolsClient]bool{},
		fileChoosers: newFileChooserSharing(kind),
		attachTurn:   make(chan struct{}, 1),
		ended:        make(chan struct{}),
	}
	go multiplexer.readAnswers()
	return multiplexer
}

func (multiplexer *devtoolsMultiplexer) join(client *devtoolsClient) bool {
	multiplexer.mutex.Lock()
	defer multiplexer.mutex.Unlock()
	select {
	case <-multiplexer.ended:
		return false
	default:
	}
	multiplexer.clients[client] = true
	return true
}

func (multiplexer *devtoolsMultiplexer) remove(client *devtoolsClient) {
	client.leave()
	multiplexer.mutex.Lock()
	delete(multiplexer.clients, client)
	owned := multiplexer.forgetSessionsOf(client)
	heldAutoAttach := multiplexer.autoAttachHolder == client
	if heldAutoAttach {
		multiplexer.autoAttachHolder = nil
	}
	multiplexer.mutex.Unlock()
	for _, session := range owned {
		_ = multiplexer.forward(commandFrame(devtoolsDetachFrom, map[string]any{"sessionId": session}), pendingCommand{})
	}
	if heldAutoAttach {
		_ = multiplexer.forward(commandFrame(devtoolsSetAutoAttach, map[string]any{"autoAttach": false, "waitForDebuggerOnStart": false}), pendingCommand{})
	}
}

func (multiplexer *devtoolsMultiplexer) forgetSessionsOf(client *devtoolsClient) []string {
	owned := []string{}
	for session, owner := range multiplexer.sessions {
		if owner == client {
			owned = append(owned, session)
			delete(multiplexer.sessions, session)
			multiplexer.fileChoosers.detached(session)
		}
	}
	return owned
}

func (multiplexer *devtoolsMultiplexer) send(ctx context.Context, client *devtoolsClient, document []byte) {
	var frame devtoolsFrame
	if json.Unmarshal(document, &frame) != nil || frame.ID == nil || frame.Method == "" {
		return
	}
	multiplexer.mutex.Lock()
	frame.SessionID = cmp.Or(frame.SessionID, client.pageSession)
	if answer := multiplexer.answerInstead(client, frame); answer != nil {
		multiplexer.deliverTo(client, *answer)
		multiplexer.mutex.Unlock()
		return
	}
	alsoAsked := multiplexer.fileChoosers.alsoAskedOf(frame)
	multiplexer.mutex.Unlock()
	for _, asked := range alsoAsked {
		_ = multiplexer.forward(asked, pendingCommand{})
	}
	command := pendingCommand{client: client, clientID: *frame.ID, endsAttach: startsABrowserAttach(frame)}
	if command.endsAttach && !multiplexer.takeAttachTurn(ctx, attachUnderWay{client: client, targetID: targetIDOf(frame.Params)}) {
		return
	}
	_ = multiplexer.forward(frame, command)
}

func (multiplexer *devtoolsMultiplexer) answerInstead(client *devtoolsClient, frame devtoolsFrame) *devtoolsFrame {
	if frame.SessionID != "" && multiplexer.sessions[frame.SessionID] != client {
		return refusalOf(frame, "No session with given id")
	}
	if frame.Method != devtoolsSetAutoAttach || frame.SessionID != "" {
		return nil
	}
	holder := multiplexer.autoAttachHolder
	isOtherHolder := holder != nil && holder != client
	switch {
	case wantsAutoAttach(frame.Params) && isOtherHolder:
		return refusalOf(frame, "another DevTools client holds browser-level auto-attach on this device browser")
	case wantsAutoAttach(frame.Params):
		multiplexer.autoAttachHolder = client
	case isOtherHolder:
		return &devtoolsFrame{ID: frame.ID, Result: json.RawMessage("{}")}
	default:
		multiplexer.autoAttachHolder = nil
	}
	return nil
}

func (multiplexer *devtoolsMultiplexer) call(ctx context.Context, method string, parameters any) (json.RawMessage, error) {
	return multiplexer.await(ctx, commandFrame(method, parameters), false)
}

func (multiplexer *devtoolsMultiplexer) attachPageSocket(ctx context.Context, client *devtoolsClient, targetID string) error {
	if !multiplexer.takeAttachTurn(ctx, attachUnderWay{client: client, targetID: targetID, isPageSocket: true}) {
		return errors.Join(ctx.Err(), errDevtoolsPipeClosed)
	}
	answer, errorValue := multiplexer.await(ctx, commandFrame(devtoolsAttachToTarget, map[string]any{"targetId": targetID, "flatten": true}), true)
	if errorValue != nil {
		return errorValue
	}
	session := sessionIDOf(answer)
	multiplexer.mutex.Lock()
	defer multiplexer.mutex.Unlock()
	client.pageSession = session
	multiplexer.sessions[session] = client
	return nil
}

func (multiplexer *devtoolsMultiplexer) await(ctx context.Context, frame devtoolsFrame, endsAttach bool) (json.RawMessage, error) {
	answer := make(chan devtoolsFrame, 1)
	if errorValue := multiplexer.forward(frame, pendingCommand{answer: answer, endsAttach: endsAttach}); errorValue != nil {
		return nil, errorValue
	}
	select {
	case answered := <-answer:
		if len(answered.Error) > 0 {
			return nil, fmt.Errorf("the device browser refused %s: %s", frame.Method, devtoolsErrorMessageOf(answered.Error))
		}
		return answered.Result, nil
	case <-multiplexer.ended:
		return nil, errDevtoolsPipeClosed
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (multiplexer *devtoolsMultiplexer) takeAttachTurn(ctx context.Context, attach attachUnderWay) bool {
	select {
	case multiplexer.attachTurn <- struct{}{}:
	case <-ctx.Done():
		return false
	case <-multiplexer.ended:
		return false
	}
	multiplexer.mutex.Lock()
	multiplexer.attaching = attach
	multiplexer.mutex.Unlock()
	return true
}

func (multiplexer *devtoolsMultiplexer) endAttachTurn() {
	multiplexer.attaching = attachUnderWay{}
	<-multiplexer.attachTurn
}

func (multiplexer *devtoolsMultiplexer) forward(frame devtoolsFrame, command pendingCommand) error {
	multiplexer.mutex.Lock()
	multiplexer.lastID++
	identifier := multiplexer.lastID
	multiplexer.pending[identifier] = command
	multiplexer.mutex.Unlock()
	frame.ID = &identifier
	document, errorValue := json.Marshal(frame)
	if errorValue == nil {
		errorValue = multiplexer.pipe.write(document)
	}
	if errorValue != nil {
		multiplexer.abandon(identifier)
	}
	return errorValue
}

func (multiplexer *devtoolsMultiplexer) abandon(identifier int64) {
	multiplexer.mutex.Lock()
	defer multiplexer.mutex.Unlock()
	command, isPending := multiplexer.pending[identifier]
	delete(multiplexer.pending, identifier)
	if isPending && command.endsAttach {
		multiplexer.endAttachTurn()
	}
}

func (multiplexer *devtoolsMultiplexer) readAnswers() {
	defer multiplexer.end()
	for {
		document, errorValue := multiplexer.pipe.read()
		if errorValue != nil {
			return
		}
		var frame devtoolsFrame
		if json.Unmarshal(document, &frame) == nil {
			multiplexer.route(frame)
		}
	}
}

func (multiplexer *devtoolsMultiplexer) end() {
	multiplexer.mutex.Lock()
	defer multiplexer.mutex.Unlock()
	close(multiplexer.ended)
	for client := range multiplexer.clients {
		client.leave()
	}
}

func (multiplexer *devtoolsMultiplexer) route(frame devtoolsFrame) {
	multiplexer.mutex.Lock()
	defer multiplexer.mutex.Unlock()
	switch {
	case frame.ID != nil:
		multiplexer.routeAnswer(frame)
	case frame.Method == devtoolsAttachedEvent:
		multiplexer.routeAttached(frame)
	case frame.Method == devtoolsDetachedEvent:
		multiplexer.routeDetached(frame)
	case frame.SessionID != "":
		for _, told := range multiplexer.fileChoosers.toldTo(frame) {
			multiplexer.deliverTo(multiplexer.sessions[told.SessionID], told)
		}
	default:
		multiplexer.broadcast(frame)
	}
}

func (multiplexer *devtoolsMultiplexer) routeAnswer(frame devtoolsFrame) {
	command, isPending := multiplexer.pending[*frame.ID]
	if !isPending {
		return
	}
	delete(multiplexer.pending, *frame.ID)
	if command.endsAttach {
		multiplexer.endAttachTurn()
	}
	if command.answer != nil {
		command.answer <- frame
		return
	}
	frame.ID = &command.clientID
	multiplexer.deliverTo(command.client, frame)
}

func (multiplexer *devtoolsMultiplexer) routeAttached(frame devtoolsFrame) {
	session := sessionIDOf(frame.Params)
	owner := multiplexer.ownerOfAttach(frame)
	if owner == nil || session == "" {
		return
	}
	multiplexer.sessions[session] = owner
	multiplexer.fileChoosers.attached(session, attachedTargetIDOf(frame.Params))
	if frame.SessionID == "" && multiplexer.attaching.isPageSocket && multiplexer.attaching.client == owner {
		owner.pageSession = session
		return
	}
	multiplexer.deliverTo(owner, frame)
}

func (multiplexer *devtoolsMultiplexer) ownerOfAttach(frame devtoolsFrame) *devtoolsClient {
	if frame.SessionID != "" {
		return multiplexer.sessions[frame.SessionID]
	}
	attaching := multiplexer.attaching
	if attaching.client != nil && (attaching.targetID == "" || attaching.targetID == attachedTargetIDOf(frame.Params)) {
		return attaching.client
	}
	return multiplexer.autoAttachHolder
}

func (multiplexer *devtoolsMultiplexer) routeDetached(frame devtoolsFrame) {
	session := sessionIDOf(frame.Params)
	owner := multiplexer.sessions[session]
	delete(multiplexer.sessions, session)
	multiplexer.fileChoosers.detached(session)
	if owner != nil && owner.isPageSocket && owner.pageSession == session {
		owner.leave()
		return
	}
	multiplexer.deliverTo(owner, frame)
}

func (multiplexer *devtoolsMultiplexer) broadcast(frame devtoolsFrame) {
	for client := range multiplexer.clients {
		if !client.isPageSocket {
			multiplexer.deliverTo(client, frame)
		}
	}
}

func (multiplexer *devtoolsMultiplexer) deliverTo(client *devtoolsClient, frame devtoolsFrame) {
	if client == nil {
		return
	}
	if client.pageSession != "" && frame.SessionID == client.pageSession {
		frame.SessionID = ""
	}
	document, errorValue := json.Marshal(frame)
	if errorValue != nil {
		return
	}
	select {
	case client.outgoing <- document:
	default:
		client.leave()
	}
}

func startsABrowserAttach(frame devtoolsFrame) bool {
	if frame.SessionID != "" {
		return false
	}
	return frame.Method == devtoolsAttachToTarget || frame.Method == devtoolsAttachToBrowser || frame.Method == devtoolsSetAutoAttach
}

func commandFrame(method string, parameters any) devtoolsFrame {
	encoded, _ := json.Marshal(parameters)
	return devtoolsFrame{Method: method, Params: encoded}
}

func refusalOf(frame devtoolsFrame, message string) *devtoolsFrame {
	return &devtoolsFrame{ID: frame.ID, Error: encodedDevtoolsError(message), SessionID: frame.SessionID}
}

func wantsAutoAttach(parameters json.RawMessage) bool {
	var autoAttach struct {
		AutoAttach bool `json:"autoAttach"`
	}
	_ = json.Unmarshal(parameters, &autoAttach)
	return autoAttach.AutoAttach
}

func targetIDOf(parameters json.RawMessage) string {
	var target struct {
		TargetID string `json:"targetId"`
	}
	_ = json.Unmarshal(parameters, &target)
	return target.TargetID
}

func attachedTargetIDOf(parameters json.RawMessage) string {
	var attached struct {
		TargetInfo struct {
			TargetID string `json:"targetId"`
		} `json:"targetInfo"`
	}
	_ = json.Unmarshal(parameters, &attached)
	return attached.TargetInfo.TargetID
}

func sessionIDOf(document json.RawMessage) string {
	var session struct {
		SessionID string `json:"sessionId"`
	}
	_ = json.Unmarshal(document, &session)
	return session.SessionID
}
