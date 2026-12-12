package mail

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	messagemail "github.com/emersion/go-message/mail"
)

type MessageListRequest struct {
	Mailbox    string `json:"mailbox"`
	Query      string `json:"query"`
	UnreadOnly bool   `json:"unreadOnly"`
	Limit      int    `json:"limit"`
	BeforeUID  uint32 `json:"beforeUID"`
}

func (input MessageListRequest) listsWholeMailbox() bool {
	return strings.TrimSpace(input.Query) == "" && !input.UnreadOnly
}

type messageCursor struct {
	Mailbox    string `json:"mailbox"`
	Query      string `json:"query"`
	UnreadOnly bool   `json:"unreadOnly,omitempty"`
	BeforeUID  uint32 `json:"beforeUID"`
}

type MessageSendRequest struct {
	FromName    string               `json:"fromName"`
	To          []string             `json:"to"`
	CC          []string             `json:"cc"`
	BCC         []string             `json:"bcc"`
	ReplyTo     []string             `json:"replyTo"`
	Subject     string               `json:"subject"`
	Text        string               `json:"text"`
	HTML        string               `json:"html"`
	Headers     []string             `json:"headers"`
	Attachments []OutgoingAttachment `json:"attachments"`
}

type OutgoingAttachment struct {
	Filename      string `json:"filename"`
	ContentType   string `json:"contentType"`
	ContentID     string `json:"contentID"`
	ContentBase64 string `json:"contentBase64"`
}

type MessageMoveRequest struct {
	TargetMailbox string `json:"targetMailbox"`
}

type MessageMarkRequest struct {
	Seen    *bool `json:"seen"`
	Flagged *bool `json:"flagged"`
}

func MessageListRequestFromURL(request *http.Request) (MessageListRequest, error) {
	limit := 50
	if value := strings.TrimSpace(request.URL.Query().Get("limit")); value != "" {
		parsedLimit, errorValue := strconv.Atoi(value)
		if errorValue != nil {
			return MessageListRequest{}, errors.New("limit must be a number")
		}
		limit = parsedLimit
	}
	if limit < 1 || limit > 100 {
		return MessageListRequest{}, errors.New("limit must be between 1 and 100")
	}
	unreadOnly, errorValue := optionalBooleanParameter(request.URL.Query().Get("unreadOnly"))
	if errorValue != nil {
		return MessageListRequest{}, errors.New("unreadOnly must be true or false")
	}
	input := MessageListRequest{
		Mailbox:    strings.TrimSpace(firstNonEmpty(request.URL.Query().Get("mailbox"), "INBOX")),
		Query:      strings.TrimSpace(request.URL.Query().Get("query")),
		UnreadOnly: unreadOnly,
		Limit:      limit,
	}
	cursor := strings.TrimSpace(request.URL.Query().Get("cursor"))
	if cursor == "" {
		return input, nil
	}
	decodedCursor, errorValue := DecodeMessageCursor(cursor)
	if errorValue != nil ||
		decodedCursor.BeforeUID == 0 ||
		decodedCursor.Mailbox != input.Mailbox ||
		decodedCursor.Query != input.Query ||
		decodedCursor.UnreadOnly != input.UnreadOnly {
		return MessageListRequest{}, errors.New("invalid cursor")
	}
	input.BeforeUID = decodedCursor.BeforeUID
	return input, nil
}

func optionalBooleanParameter(value string) (bool, error) {
	trimmedValue := strings.TrimSpace(value)
	if trimmedValue == "" {
		return false, nil
	}
	return strconv.ParseBool(trimmedValue)
}

func EncodeMessageCursor(input MessageListRequest, beforeUID uint32) string {
	if beforeUID == 0 {
		return ""
	}
	document, errorValue := json.Marshal(messageCursor{
		Mailbox:    strings.TrimSpace(input.Mailbox),
		Query:      strings.TrimSpace(input.Query),
		UnreadOnly: input.UnreadOnly,
		BeforeUID:  beforeUID,
	})
	if errorValue != nil {
		return ""
	}
	return base64.RawURLEncoding.EncodeToString(document)
}

func DecodeMessageCursor(value string) (messageCursor, error) {
	document, errorValue := base64.RawURLEncoding.DecodeString(strings.TrimSpace(value))
	if errorValue != nil {
		return messageCursor{}, errorValue
	}
	var cursor messageCursor
	if errorValue := json.Unmarshal(document, &cursor); errorValue != nil {
		return messageCursor{}, errorValue
	}
	cursor.Mailbox = strings.TrimSpace(cursor.Mailbox)
	cursor.Query = strings.TrimSpace(cursor.Query)
	return cursor, nil
}

func MessagePathParts(request *http.Request, suffix string) (string, uint32, error) {
	trimmedPath := strings.TrimSuffix(strings.TrimPrefix(request.URL.EscapedPath(), "/mail/api/messages/"), suffix)
	parts := strings.Split(strings.Trim(trimmedPath, "/"), "/")
	if len(parts) != 2 {
		return "", 0, errors.New("mailbox and uid are required")
	}
	mailbox, errorValue := url.PathUnescape(strings.TrimSpace(parts[0]))
	if errorValue != nil {
		return "", 0, errors.New("mailbox is invalid")
	}
	uid, errorValue := strconv.ParseUint(strings.TrimSpace(parts[1]), 10, 32)
	if mailbox == "" || errorValue != nil || uid == 0 {
		return "", 0, errors.New("mailbox and uid are required")
	}
	return mailbox, uint32(uid), nil
}

func ValidateMessageSendRequest(input MessageSendRequest) (MessageSendRequest, error) {
	var errorValue error
	input.To, errorValue = validateAddressList(input.To, "to")
	if errorValue != nil {
		return MessageSendRequest{}, errorValue
	}
	input.CC, errorValue = validateAddressList(input.CC, "cc")
	if errorValue != nil {
		return MessageSendRequest{}, errorValue
	}
	input.BCC, errorValue = validateAddressList(input.BCC, "bcc")
	if errorValue != nil {
		return MessageSendRequest{}, errorValue
	}
	input.ReplyTo, errorValue = validateAddressList(input.ReplyTo, "replyTo")
	if errorValue != nil {
		return MessageSendRequest{}, errorValue
	}
	input.FromName = strings.TrimSpace(input.FromName)
	input.Subject = strings.TrimSpace(input.Subject)
	input.Text = strings.TrimSpace(input.Text)
	input.HTML = strings.TrimSpace(input.HTML)
	if len(input.To) == 0 {
		return MessageSendRequest{}, errors.New("to is required")
	}
	if input.Text == "" && input.HTML == "" {
		return MessageSendRequest{}, errors.New("text or html is required")
	}
	return input, nil
}

func validateAddressList(values []string, fieldName string) ([]string, error) {
	addresses := []string{}
	seenAddresses := map[string]bool{}
	for _, value := range values {
		address := strings.TrimSpace(value)
		if address == "" {
			continue
		}
		parsedAddress, errorValue := messagemail.ParseAddress(address)
		if errorValue != nil {
			return nil, fmt.Errorf("%s contains an invalid address: %w", fieldName, errorValue)
		}
		normalizedAddress := strings.ToLower(parsedAddress.Address)
		if seenAddresses[normalizedAddress] {
			continue
		}
		seenAddresses[normalizedAddress] = true
		addresses = append(addresses, parsedAddress.String())
	}
	return addresses, nil
}
