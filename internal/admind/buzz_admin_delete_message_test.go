package admind

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/coder/websocket"
	nostr "github.com/nbd-wtf/go-nostr"

	"github.com/yeomyeonggeori/internkim/internal/buzzidentity"
)

const (
	reportedChannelUnderTest = "22222222-3333-4444-8555-666666666666"
	otherChannelUnderTest    = "77777777-3333-4444-8555-666666666666"
	deleteMessagePath        = "/agent/api/buzz-admin-delete-message"
	staffedAuthorEmail       = "sample@example.com"
	departedAuthorEmail      = "departed@example.com"
)

var agentSecretUnderTest = buzzidentity.Secret(identityTestSeed, buzzidentity.AgentSubject)

func memberSecretUnderTest(email string) string {
	return buzzidentity.Secret(identityTestSeed, versionedSubject(email, 1))
}

type relayHoldingMessages struct {
	mutex          sync.Mutex
	stored         []nostr.Event
	deletes        []nostr.Event
	refusesDeletes bool
}

func (relay *relayHoldingMessages) store(event nostr.Event) {
	relay.mutex.Lock()
	defer relay.mutex.Unlock()
	relay.stored = append(relay.stored, event)
}

func (relay *relayHoldingMessages) heardDelete(event nostr.Event) {
	relay.mutex.Lock()
	defer relay.mutex.Unlock()
	relay.deletes = append(relay.deletes, event)
}

func (relay *relayHoldingMessages) allDeletes() []nostr.Event {
	relay.mutex.Lock()
	defer relay.mutex.Unlock()
	return slices.Clone(relay.deletes)
}

func (relay *relayHoldingMessages) matching(filters nostr.Filters) []nostr.Event {
	relay.mutex.Lock()
	defer relay.mutex.Unlock()
	matched := []nostr.Event{}
	for _, event := range relay.stored {
		if filters.Match(&event) {
			matched = append(matched, event)
		}
	}
	return matched
}

func signedEventForTest(t *testing.T, secretHex string, kind int, tags nostr.Tags) nostr.Event {
	t.Helper()
	event := nostr.Event{CreatedAt: nostr.Now(), Kind: kind, Tags: tags, Content: "신고된 메시지"}
	if errorValue := event.Sign(secretHex); errorValue != nil {
		t.Fatalf("sign: %v", errorValue)
	}
	return event
}

func (relay *relayHoldingMessages) holdsMessage(t *testing.T, secretHex string, channelID string) string {
	t.Helper()
	message := signedEventForTest(t, secretHex, buzzStreamMessageKind, nostr.Tags{nostr.Tag{"h", channelID}})
	relay.store(message)
	return message.ID
}

func (relay *relayHoldingMessages) answer(t *testing.T) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		connection, errorValue := websocket.Accept(writer, request, nil)
		if errorValue != nil {
			return
		}
		defer connection.CloseNow()
		ctx := request.Context()
		_ = connection.Write(ctx, websocket.MessageText, []byte(`["AUTH","challenge-1"]`))
		for {
			_, message, errorValue := connection.Read(ctx)
			if errorValue != nil {
				return
			}
			for _, reply := range relay.repliesTo(message) {
				_ = connection.Write(ctx, websocket.MessageText, reply)
			}
		}
	}))
	t.Cleanup(server.Close)
	return server
}

func (relay *relayHoldingMessages) repliesTo(message []byte) [][]byte {
	switch received := nostr.ParseMessage(string(message)).(type) {
	case *nostr.AuthEnvelope:
		return [][]byte{okFor(received.Event.ID, true, "")}
	case *nostr.ReqEnvelope:
		replies := [][]byte{}
		for _, event := range relay.matching(received.Filters) {
			encoded, _ := (&nostr.EventEnvelope{SubscriptionID: &received.SubscriptionID, Event: event}).MarshalJSON()
			replies = append(replies, encoded)
		}
		eose, _ := nostr.EOSEEnvelope(received.SubscriptionID).MarshalJSON()
		return append(replies, eose)
	case *nostr.EventEnvelope:
		relay.heardDelete(received.Event)
		if relay.refusesDeletes {
			return [][]byte{okFor(received.Event.ID, false, "restricted: not allowed to delete")}
		}
		return [][]byte{okFor(received.Event.ID, true, "")}
	default:
		return nil
	}
}

func okFor(eventID string, isAccepted bool, reason string) []byte {
	encoded, _ := nostr.OKEnvelope{EventID: eventID, OK: isAccepted, Reason: reason}.MarshalJSON()
	return encoded
}

type serviceDeletingMessages struct {
	service       *Service
	policyFetches *atomic.Int32
}

func serviceDeletingReportedMessages(t *testing.T, relayURL string) serviceDeletingMessages {
	t.Helper()
	service := serviceHoldingTheSeed(t)
	service.Configuration.ClaimedAdminEmailPath = writeTestFile(t, tunneledAdminEmail)
	service.Configuration.BuzzRelayURL = strings.Replace(relayURL, "http://", "ws://", 1)
	policyFetches := &atomic.Int32{}
	service.HTTPClient = &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		if isBlueclawPolicyGet(request) {
			policyFetches.Add(1)
			return jsonResponse(http.StatusOK, `{"people":[{"personID":"p-1","emails":["`+staffedAuthorEmail+`"]}]}`, nil), nil
		}
		return nil, errors.New("only the record's people are asked here")
	})}
	return serviceDeletingMessages{service: service, policyFetches: policyFetches}
}

func askedToDeleteAs(service *Service, requesterEmail string, body string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(http.MethodPost, deleteMessagePath, strings.NewReader(body))
	request.Header.Set(requesterEmailHeader, requesterEmail)
	response := httptest.NewRecorder()
	markRequestsAsAssertedByTheListener(http.HandlerFunc(service.handleBuzzAdminDeleteMessage)).ServeHTTP(response, request)
	return response
}

func deleteOf(email string, channelID string, eventID string) string {
	encoded, _ := json.Marshal(buzzAdminDeleteMessageRequest{Email: email, ChannelID: channelID, EventID: eventID})
	return string(encoded)
}

func expectOneDeleteSignedBy(t *testing.T, relay *relayHoldingMessages, signerSecret string, eventID string) {
	t.Helper()
	deletes := relay.allDeletes()
	if len(deletes) != 1 {
		t.Fatalf("one reported message is one delete, the relay heard %d", len(deletes))
	}
	signer, _ := nostr.GetPublicKey(signerSecret)
	deleted := deletes[0]
	if deleted.Kind != buzzDeleteMessageKind || deleted.PubKey != signer {
		t.Fatalf("the delete has to be kind %d signed by the author %s, got kind %d by %s", buzzDeleteMessageKind, signer, deleted.Kind, deleted.PubKey)
	}
	if deleted.Tags.GetFirst([]string{"h", reportedChannelUnderTest}) == nil || deleted.Tags.GetFirst([]string{"e", eventID}) == nil {
		t.Fatalf("the delete has to name the conversation and the message, got tags %v", deleted.Tags)
	}
}

func expectNoDelete(t *testing.T, relay *relayHoldingMessages) {
	t.Helper()
	if deletes := relay.allDeletes(); len(deletes) != 0 {
		t.Fatalf("nothing may be deleted here, the relay heard %v", deletes)
	}
}

func expectAnswered(t *testing.T, answered *httptest.ResponseRecorder, status int) {
	t.Helper()
	if answered.Code != status {
		t.Fatalf("answered %d, want %d: %s", answered.Code, status, answered.Body.String())
	}
}

type answeredRefusal struct {
	Error     string `json:"error"`
	ErrorCode string `json:"errorCode"`
}

func expectPermanentRefusal(t *testing.T, answered *httptest.ResponseRecorder, status int) {
	t.Helper()
	expectAnswered(t, answered, status)
	var refusal answeredRefusal
	if errorValue := json.Unmarshal(answered.Body.Bytes(), &refusal); errorValue != nil || refusal.ErrorCode != MessageCannotBeRemovedCode || refusal.Error == "" {
		t.Fatalf("a refusal no retry gets past has to carry errorCode %q and a reason, got %s", MessageCannotBeRemovedCode, answered.Body.String())
	}
}

func expectTransientRefusal(t *testing.T, answered *httptest.ResponseRecorder) {
	t.Helper()
	var refusal answeredRefusal
	if json.Unmarshal(answered.Body.Bytes(), &refusal) == nil && refusal.ErrorCode == MessageCannotBeRemovedCode {
		t.Fatalf("a refusal worth retrying may not say it is permanent, got %s", answered.Body.String())
	}
}

func deletedAnswerOf(t *testing.T, answered *httptest.ResponseRecorder) buzzAdminDeletedMessage {
	t.Helper()
	var deleted buzzAdminDeletedMessage
	if errorValue := json.Unmarshal(answered.Body.Bytes(), &deleted); errorValue != nil {
		t.Fatalf("the answer is not a deleted message: %s", answered.Body.String())
	}
	return deleted
}

func TestOnlyAnAdministratorDeletesAReportedMessage(t *testing.T) {
	relay := &relayHoldingMessages{}
	eventID := relay.holdsMessage(t, memberSecretUnderTest(staffedAuthorEmail), reportedChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, "member@example.com", deleteOf(staffedAuthorEmail, reportedChannelUnderTest, eventID))

	expectAnswered(t, answered, http.StatusForbidden)
	expectNoDelete(t, relay)
}

func TestAMessageAPersonWroteIsDeletedWithTheirKeyAfterOnePolicyRead(t *testing.T) {
	relay := &relayHoldingMessages{}
	eventID := relay.holdsMessage(t, memberSecretUnderTest(staffedAuthorEmail), reportedChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteOf(staffedAuthorEmail, reportedChannelUnderTest, eventID))

	expectAnswered(t, answered, http.StatusOK)
	if deletedAnswerOf(t, answered).AlreadyGone {
		t.Fatalf("a message deleted now was not already gone: %s", answered.Body.String())
	}
	expectOneDeleteSignedBy(t, relay, memberSecretUnderTest(staffedAuthorEmail), eventID)
	if fetches := deleting.policyFetches.Load(); fetches != 1 {
		t.Fatalf("one delete reads the person policy once, it was read %d times", fetches)
	}
}

func TestAMessageTheAgentWroteIsDeletedWithTheAgentsKey(t *testing.T) {
	relay := &relayHoldingMessages{}
	eventID := relay.holdsMessage(t, agentSecretUnderTest, reportedChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteOf("", reportedChannelUnderTest, eventID))

	expectAnswered(t, answered, http.StatusOK)
	expectOneDeleteSignedBy(t, relay, agentSecretUnderTest, eventID)
}

func TestAMessageByAMemberWhoLeftIsDeletedWithTheKeyTheirAddressDerives(t *testing.T) {
	relay := &relayHoldingMessages{}
	eventID := relay.holdsMessage(t, memberSecretUnderTest(departedAuthorEmail), reportedChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteOf(departedAuthorEmail, reportedChannelUnderTest, eventID))

	expectAnswered(t, answered, http.StatusOK)
	expectOneDeleteSignedBy(t, relay, memberSecretUnderTest(departedAuthorEmail), eventID)
}

func TestADeleteTheRelayRefusesIsAnsweredAsUnprocessable(t *testing.T) {
	relay := &relayHoldingMessages{refusesDeletes: true}
	eventID := relay.holdsMessage(t, memberSecretUnderTest(staffedAuthorEmail), reportedChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteOf(staffedAuthorEmail, reportedChannelUnderTest, eventID))

	expectAnswered(t, answered, http.StatusUnprocessableEntity)
	expectTransientRefusal(t, answered)
}

func TestARelayThatCannotBeReachedIsAnsweredAsABadGateway(t *testing.T) {
	relay := &relayHoldingMessages{}
	unreachable := relay.answer(t)
	unreachable.Close()
	deleting := serviceDeletingReportedMessages(t, unreachable.URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteOf(staffedAuthorEmail, reportedChannelUnderTest, "event-nobody-holds"))

	expectAnswered(t, answered, http.StatusBadGateway)
	expectTransientRefusal(t, answered)
}

func TestAMessageTheRelayDoesNotHoldIsNotFound(t *testing.T) {
	relay := &relayHoldingMessages{}
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteOf(staffedAuthorEmail, reportedChannelUnderTest, strings.Repeat("a", 64)))

	expectPermanentRefusal(t, answered, http.StatusNotFound)
	expectNoDelete(t, relay)
}

func TestAMessageAlreadyDeletedIsAnsweredAsAlreadyGone(t *testing.T) {
	relay := &relayHoldingMessages{}
	goneEventID := strings.Repeat("b", 64)
	relay.store(signedEventForTest(t, memberSecretUnderTest(staffedAuthorEmail), buzzDeleteMessageKind,
		nostr.Tags{nostr.Tag{"h", reportedChannelUnderTest}, nostr.Tag{"e", goneEventID}}))
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteOf(staffedAuthorEmail, reportedChannelUnderTest, goneEventID))

	expectAnswered(t, answered, http.StatusOK)
	if deleted := deletedAnswerOf(t, answered); !deleted.AlreadyGone || deleted.EventID != goneEventID {
		t.Fatalf("a message deleted earlier has to be answered as already gone, got %+v", deleted)
	}
	expectNoDelete(t, relay)
}

func TestAMessageInAnotherConversationIsAConflict(t *testing.T) {
	relay := &relayHoldingMessages{}
	eventID := relay.holdsMessage(t, memberSecretUnderTest(staffedAuthorEmail), otherChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteOf(staffedAuthorEmail, reportedChannelUnderTest, eventID))

	expectPermanentRefusal(t, answered, http.StatusConflict)
	expectNoDelete(t, relay)
}

func TestAMessageSomebodyElseWroteIsAConflict(t *testing.T) {
	relay := &relayHoldingMessages{}
	eventID := relay.holdsMessage(t, agentSecretUnderTest, reportedChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteOf(staffedAuthorEmail, reportedChannelUnderTest, eventID))

	expectPermanentRefusal(t, answered, http.StatusConflict)
	expectNoDelete(t, relay)
}

func publicKeyForTest(t *testing.T, secretHex string) string {
	t.Helper()
	publicKey, errorValue := nostr.GetPublicKey(secretHex)
	if errorValue != nil {
		t.Fatalf("public key: %v", errorValue)
	}
	return publicKey
}

func deleteByAuthorKey(email string, authorKey string, eventID string) string {
	encoded, _ := json.Marshal(buzzAdminDeleteMessageRequest{Email: email, AuthorKey: authorKey, ChannelID: reportedChannelUnderTest, EventID: eventID})
	return string(encoded)
}

func (relay *relayHoldingMessages) listsAdministrators(t *testing.T, channelID string, administratorKeys ...string) {
	t.Helper()
	tags := nostr.Tags{nostr.Tag{"d", channelID}}
	for _, administratorKey := range administratorKeys {
		tags = append(tags, nostr.Tag{"p", administratorKey, buzzChannelOwnerRole})
	}
	relay.store(signedEventForTest(t, agentSecretUnderTest, groupAdministratorsKind, tags))
}

func administratorSecretUnderTest(t *testing.T, service *Service) string {
	t.Helper()
	secretHex, errorValue := service.personBuzzSecret(t.Context(), tunneledAdminEmail)
	if errorValue != nil {
		t.Fatalf("the deciding administrator's key: %v", errorValue)
	}
	return secretHex
}

func TestAMessageWhoseAuthorKeyIsTheNamedPersonsIsDeletedWithTheirKey(t *testing.T) {
	relay := &relayHoldingMessages{}
	authorSecret := memberSecretUnderTest(staffedAuthorEmail)
	eventID := relay.holdsMessage(t, authorSecret, reportedChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail,
		deleteByAuthorKey(staffedAuthorEmail, publicKeyForTest(t, authorSecret), eventID))

	expectAnswered(t, answered, http.StatusOK)
	expectOneDeleteSignedBy(t, relay, authorSecret, eventID)
}

func TestAMessageNamedOnlyByAnAuthorKeyThisHostDerivesIsDeletedWithThatKey(t *testing.T) {
	relay := &relayHoldingMessages{}
	authorSecret := memberSecretUnderTest(staffedAuthorEmail)
	eventID := relay.holdsMessage(t, authorSecret, reportedChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteByAuthorKey("", publicKeyForTest(t, authorSecret), eventID))

	expectAnswered(t, answered, http.StatusOK)
	expectOneDeleteSignedBy(t, relay, authorSecret, eventID)
}

func TestAMessageWhoseAuthorKeyIsTheAgentsIsDeletedWithTheAgentsKey(t *testing.T) {
	relay := &relayHoldingMessages{}
	eventID := relay.holdsMessage(t, agentSecretUnderTest, reportedChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteByAuthorKey("", publicKeyForTest(t, agentSecretUnderTest), eventID))

	expectAnswered(t, answered, http.StatusOK)
	expectOneDeleteSignedBy(t, relay, agentSecretUnderTest, eventID)
}

func TestAMessageByAnUnheldKeyIsDeletedByTheDecidingAdministratorWhoAdministersTheConversation(t *testing.T) {
	relay := &relayHoldingMessages{}
	authorSecret := memberSecretUnderTest(departedAuthorEmail)
	eventID := relay.holdsMessage(t, authorSecret, reportedChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)
	administratorSecret := administratorSecretUnderTest(t, deleting.service)
	relay.listsAdministrators(t, reportedChannelUnderTest, publicKeyForTest(t, administratorSecret), publicKeyForTest(t, agentSecretUnderTest))

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteByAuthorKey("", publicKeyForTest(t, authorSecret), eventID))

	expectAnswered(t, answered, http.StatusOK)
	expectOneDeleteSignedBy(t, relay, administratorSecret, eventID)
}

func TestAMessageByAnUnheldKeyIsDeletedByTheAgentWhenOnlyTheAgentAdministersTheConversation(t *testing.T) {
	relay := &relayHoldingMessages{}
	authorSecret := memberSecretUnderTest(departedAuthorEmail)
	eventID := relay.holdsMessage(t, authorSecret, reportedChannelUnderTest)
	relay.listsAdministrators(t, reportedChannelUnderTest, publicKeyForTest(t, agentSecretUnderTest))
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteByAuthorKey("", publicKeyForTest(t, authorSecret), eventID))

	expectAnswered(t, answered, http.StatusOK)
	expectOneDeleteSignedBy(t, relay, agentSecretUnderTest, eventID)
}

func TestAMessageByAnUnheldKeyInAConversationNobodyHeldAdministersIsAConflict(t *testing.T) {
	relay := &relayHoldingMessages{}
	authorSecret := memberSecretUnderTest(departedAuthorEmail)
	eventID := relay.holdsMessage(t, authorSecret, reportedChannelUnderTest)
	relay.listsAdministrators(t, otherChannelUnderTest, publicKeyForTest(t, agentSecretUnderTest))
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteByAuthorKey("", publicKeyForTest(t, authorSecret), eventID))

	expectPermanentRefusal(t, answered, http.StatusConflict)
	expectNoDelete(t, relay)
}

func TestAMessageWrittenByAnotherKeyThanTheAuthorKeyIsAConflict(t *testing.T) {
	relay := &relayHoldingMessages{}
	eventID := relay.holdsMessage(t, memberSecretUnderTest(staffedAuthorEmail), reportedChannelUnderTest)
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteByAuthorKey("", publicKeyForTest(t, agentSecretUnderTest), eventID))

	expectPermanentRefusal(t, answered, http.StatusConflict)
	expectNoDelete(t, relay)
}

func TestAnAuthorKeyThatIsNotAKeyIsABadRequest(t *testing.T) {
	relay := &relayHoldingMessages{}
	deleting := serviceDeletingReportedMessages(t, relay.answer(t).URL)

	answered := askedToDeleteAs(deleting.service, tunneledAdminEmail, deleteByAuthorKey("", "not-a-key", strings.Repeat("c", 64)))

	expectPermanentRefusal(t, answered, http.StatusBadRequest)
	expectNoDelete(t, relay)
}
