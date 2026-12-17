package centralplane

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
)

// An event as the company holds it. It is a task the company marked as one, so
// it lives in the same table and comes back with the people on it as addresses,
// which is what a device can turn into its own identifiers.
type Event struct {
	CentralID  string
	Title      string
	Note       string
	Location   string
	StartsAt   string
	EndsAt     string
	IsWholeDay bool
	// Minutes before the start that attendees are notified. Zero is no reminder.
	NotifyMinutesBefore int
	Status              string
	UpdatedAt           string
	ParticipantMails    []string
	// Whoever asked for the event is who it was created by; the company records
	// no other authorship.
	RequesterEmail string
	RequesterName  string
	// ExpectedUpdatedAt is the version the writer read. The company refuses a
	// write whose version is already gone, so two people holding the same event
	// open no longer both win.
	ExpectedUpdatedAt string
}

// Postgres raises a serialization failure when a write names a version that is
// gone, and PostgREST carries that code through in the body it answers with.
const serializationFailureCode = "40001"

const eventSelection = "id,title,note,location,starts_at,ends_at,is_whole_day,notify_minutes_before,status,updated_at,requester:requester_id(email,name),task_participant(member(email))"

// A write answers with what the company now holds rather than with what the
// caller sent, so the reply carries the version the next write has to match.
func (client *Client) EventByID(ctx context.Context, platform string, externalID string, eventID string) (Event, bool, error) {
	session, errorValue := client.sessionFor(ctx, platform, externalID)
	if errorValue != nil {
		return Event{}, false, errorValue
	}
	query := url.Values{}
	query.Set("select", eventSelection)
	query.Set("is_event", "eq.true")
	query.Set("id", "eq."+eventID)
	events, errorValue := client.eventsMatching(ctx, session, query)
	if errorValue != nil || len(events) == 0 {
		return Event{}, false, errorValue
	}
	return events[0], true, nil
}

func (client *Client) eventsMatching(ctx context.Context, session memberSession, query url.Values) ([]Event, error) {
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodGet,
		strings.TrimSuffix(client.settings.ProjectURL, "/")+"/rest/v1/task?"+query.Encode(), nil)
	if errorValue != nil {
		return nil, errorValue
	}
	client.signAsMember(request, session)

	response, errorValue := client.httpClient.Do(request)
	if errorValue != nil {
		return nil, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode >= 300 {
		return nil, fmt.Errorf("central plane refused to say what is on the calendar: %s", response.Status)
	}

	var rows []struct {
		ID                  string `json:"id"`
		Title               string `json:"title"`
		Note                string `json:"note"`
		Location            any    `json:"location"`
		StartsAt            string `json:"starts_at"`
		EndsAt              string `json:"ends_at"`
		IsWholeDay          bool   `json:"is_whole_day"`
		NotifyMinutesBefore *int   `json:"notify_minutes_before"`
		Status              string `json:"status"`
		UpdatedAt           string `json:"updated_at"`
		Requester           *struct {
			Email string `json:"email"`
			Name  string `json:"name"`
		} `json:"requester"`
		Participants []struct {
			Member struct {
				Email string `json:"email"`
			} `json:"member"`
		} `json:"task_participant"`
	}
	if errorValue := json.NewDecoder(response.Body).Decode(&rows); errorValue != nil {
		return nil, errorValue
	}

	events := make([]Event, 0, len(rows))
	for _, row := range rows {
		event := Event{
			CentralID:           row.ID,
			Title:               row.Title,
			Note:                row.Note,
			Location:            locationName(row.Location),
			StartsAt:            row.StartsAt,
			EndsAt:              row.EndsAt,
			IsWholeDay:          row.IsWholeDay,
			NotifyMinutesBefore: minutesOf(row.NotifyMinutesBefore),
			Status:              row.Status,
			UpdatedAt:           row.UpdatedAt,
		}
		if row.Requester != nil {
			event.RequesterEmail = strings.TrimSpace(row.Requester.Email)
			event.RequesterName = strings.TrimSpace(row.Requester.Name)
		}
		for _, participant := range row.Participants {
			if email := strings.TrimSpace(participant.Member.Email); email != "" {
				event.ParticipantMails = append(event.ParticipantMails, email)
			}
		}
		events = append(events, event)
	}
	return events, nil
}

// The column holds whatever the company app wrote there, which is an object with
// a name today and was a bare string before it.
func locationName(value any) string {
	switch held := value.(type) {
	case string:
		return strings.TrimSpace(held)
	case map[string]any:
		name, _ := held["name"].(string)
		return strings.TrimSpace(name)
	default:
		return ""
	}
}

// ErrEventVersionGone answers a write whose version the company no longer holds,
// which is somebody else having written the event in between.
var ErrEventVersionGone = errors.New("the event changed since it was read")

// SaveEvent writes an event as the person who asked for it. An empty CentralID
// makes a new one.
func (client *Client) SaveEvent(ctx context.Context, requesterEmail string, event Event) (string, error) {
	written := eventWriteOf(requesterEmail, event)
	toolName, input := "event_add", any(written)
	if strings.TrimSpace(event.CentralID) != "" {
		toolName, input = "event_update", eventChange{EventHint: event.CentralID, ExpectedUpdatedAt: event.ExpectedUpdatedAt, eventWrite: written}
	}
	var saved struct {
		EventID string `json:"eventID"`
	}
	if errorValue := client.runRecordTool(ctx, requesterEmail, toolName, input, &saved); errorValue != nil {
		if strings.Contains(errorValue.Error(), eventVersionConflictCode) {
			return "", ErrEventVersionGone
		}
		return "", errorValue
	}
	return saved.EventID, nil
}

// DeleteEvent removes the event the company holds, as the person who may.
func (client *Client) DeleteEvent(ctx context.Context, requesterEmail string, centralID string) error {
	return client.runRecordTool(ctx, requesterEmail, "event_delete", map[string]string{"eventHint": centralID}, nil)
}

const eventVersionConflictCode = "calendar_event_version_conflict"

type eventWrite struct {
	Title                  string   `json:"title"`
	Note                   string   `json:"note"`
	Location               string   `json:"location"`
	StartsAt               string   `json:"startsAt"`
	EndsAt                 string   `json:"endsAt"`
	IsWholeDay             bool     `json:"isWholeDay"`
	ParticipantPersonHints []string `json:"participantPersonHints"`
	NotifyMinutesBefore    int      `json:"notifyMinutesBefore"`
}

type eventChange struct {
	EventHint         string `json:"eventHint"`
	ExpectedUpdatedAt string `json:"expectedUpdatedAt,omitempty"`
	eventWrite
}

func eventWriteOf(requesterEmail string, event Event) eventWrite {
	participants := event.ParticipantMails
	if len(participants) == 0 {
		participants = []string{requesterEmail}
	}
	return eventWrite{
		Title:                  event.Title,
		Note:                   event.Note,
		Location:               strings.TrimSpace(event.Location),
		StartsAt:               event.StartsAt,
		EndsAt:                 event.EndsAt,
		IsWholeDay:             event.IsWholeDay,
		ParticipantPersonHints: participants,
		NotifyMinutesBefore:    max(event.NotifyMinutesBefore, 0),
	}
}

func minutesOf(minutes *int) int {
	if minutes == nil {
		return 0
	}
	return *minutes
}
