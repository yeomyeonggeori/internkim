package mail

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
)

type Backend interface {
	TestAccount(ctx context.Context, account Account) error
	ListMailboxes(ctx context.Context, account Account) ([]MailboxResponse, error)
	ListMessages(ctx context.Context, account Account, input MessageListRequest) (MessageListResponse, error)
	ReadMessage(ctx context.Context, account Account, mailbox string, uid uint32) (MessageDetailResponse, error)
	SendMessage(ctx context.Context, account Account, input MessageSendRequest) (SendResult, error)
	MoveMessage(ctx context.Context, account Account, mailbox string, uid uint32, targetMailbox string) error
	MarkMessage(ctx context.Context, account Account, mailbox string, uid uint32, input MessageMarkRequest) error
	ReadAttachment(ctx context.Context, account Account, mailbox string, uid uint32, partID string) (AttachmentContent, error)
}

type StandardBackend struct{}

func (backend StandardBackend) TestAccount(ctx context.Context, account Account) error {
	imapClient, errorValue := backend.openIMAPClient(account)
	if errorValue != nil {
		return fmt.Errorf("imap connection failed: %w", errorValue)
	}
	closeIMAPClient(imapClient)
	smtpClient, errorValue := backend.openSMTPClient(account)
	if errorValue != nil {
		return fmt.Errorf("smtp connection failed: %w", errorValue)
	}
	return smtpClient.Quit()
}

func (backend StandardBackend) ListMailboxes(ctx context.Context, account Account) ([]MailboxResponse, error) {
	imapClient, errorValue := backend.openIMAPClient(account)
	if errorValue != nil {
		return nil, errorValue
	}
	defer closeIMAPClient(imapClient)
	return listMailboxesWithClient(ctx, imapClient)
}

func (backend StandardBackend) ListMessages(ctx context.Context, account Account, input MessageListRequest) (MessageListResponse, error) {
	imapClient, errorValue := backend.openIMAPClient(account)
	if errorValue != nil {
		return MessageListResponse{}, errorValue
	}
	defer closeIMAPClient(imapClient)
	return listMessagesWithClient(imapClient, input)
}

func (backend StandardBackend) ReadMessage(ctx context.Context, account Account, mailbox string, uid uint32) (MessageDetailResponse, error) {
	imapClient, errorValue := backend.openIMAPClient(account)
	if errorValue != nil {
		return MessageDetailResponse{}, errorValue
	}
	defer closeIMAPClient(imapClient)
	return readMessageWithClient(imapClient, mailbox, uid)
}

func (backend StandardBackend) ReadAttachment(ctx context.Context, account Account, mailbox string, uid uint32, partID string) (AttachmentContent, error) {
	imapClient, errorValue := backend.openIMAPClient(account)
	if errorValue != nil {
		return AttachmentContent{}, errorValue
	}
	defer closeIMAPClient(imapClient)
	return readAttachmentWithClient(imapClient, mailbox, uid, partID)
}

func (backend StandardBackend) SendMessage(ctx context.Context, account Account, input MessageSendRequest) (SendResult, error) {
	message, errorValue := createMessageDocument(account, input)
	if errorValue != nil {
		return SendResult{}, errorValue
	}
	if errorValue := backend.SendSMTPMessage(account, message.recipients, message.document); errorValue != nil {
		return SendResult{}, errorValue
	}
	result := SendResult{Sent: true, MessageID: message.messageID}
	if strings.TrimSpace(account.SentMailbox) == "" {
		return result, nil
	}
	if errorValue := backend.appendSentMessage(account, message.document); errorValue != nil {
		result.AppendWarning = errorValue.Error()
		return result, nil
	}
	result.AppendedTo = account.SentMailbox
	return result, nil
}

func (backend StandardBackend) MoveMessage(ctx context.Context, account Account, mailbox string, uid uint32, targetMailbox string) error {
	imapClient, errorValue := backend.openIMAPClient(account)
	if errorValue != nil {
		return errorValue
	}
	defer closeIMAPClient(imapClient)
	return moveMessageWithClient(imapClient, mailbox, uid, targetMailbox)
}

func (backend StandardBackend) MarkMessage(ctx context.Context, account Account, mailbox string, uid uint32, input MessageMarkRequest) error {
	imapClient, errorValue := backend.openIMAPClient(account)
	if errorValue != nil {
		return errorValue
	}
	defer closeIMAPClient(imapClient)
	return markMessageWithClient(imapClient, mailbox, uid, input)
}

func listMailboxesWithClient(ctx context.Context, imapClient *imapclient.Client) ([]MailboxResponse, error) {
	listData, errorValue := collectMailboxListData(ctx, imapClient)
	if errorValue != nil {
		return nil, errorValue
	}
	mailboxes := MailboxResponsesFromListData(listData)
	sort.SliceStable(mailboxes, func(firstIndex int, secondIndex int) bool {
		return MailboxSortKey(mailboxes[firstIndex].Name) < MailboxSortKey(mailboxes[secondIndex].Name)
	})
	return mailboxes, nil
}

func listMessagesWithClient(imapClient *imapclient.Client, input MessageListRequest) (MessageListResponse, error) {
	selectedMailbox, errorValue := imapClient.Select(input.Mailbox, &imap.SelectOptions{ReadOnly: true}).Wait()
	if errorValue != nil {
		return MessageListResponse{}, errorValue
	}
	if selectedMailbox == nil || selectedMailbox.NumMessages == 0 || input.BeforeUID == 1 {
		response := MessageListResponse{Messages: []MessageResponse{}}
		if selectedMailbox != nil {
			response.UIDNext = uint32(selectedMailbox.UIDNext)
			response.UIDValidity = uint32(selectedMailbox.UIDValidity)
		}
		return response, nil
	}
	fetchOptions := &imap.FetchOptions{
		UID:           true,
		Envelope:      true,
		Flags:         true,
		InternalDate:  true,
		BodyStructure: bodyStructureWithDisposition,
	}
	var messages []*imapclient.FetchMessageBuffer
	var hasMoreMessages bool
	if input.listsWholeMailbox() && input.BeforeUID == 0 {
		seqSet, hasMore := newestMessageSeqSet(selectedMailbox.NumMessages, input.Limit)
		hasMoreMessages = hasMore
		messages, errorValue = imapClient.Fetch(seqSet, fetchOptions).Collect()
		if errorValue != nil {
			return MessageListResponse{}, errorValue
		}
	} else {
		pageUIDs, uidError := messageListUIDs(imapClient, selectedMailbox, input)
		if uidError != nil {
			return MessageListResponse{}, uidError
		}
		var visibleUIDs []imap.UID
		visibleUIDs, hasMoreMessages = VisibleMessageUIDs(pageUIDs, input.Limit)
		if len(visibleUIDs) == 0 {
			return MessageListResponse{
				Messages:    []MessageResponse{},
				UIDNext:     uint32(selectedMailbox.UIDNext),
				UIDValidity: uint32(selectedMailbox.UIDValidity),
			}, nil
		}
		messages, errorValue = imapClient.Fetch(imap.UIDSetNum(visibleUIDs...), fetchOptions).Collect()
		if errorValue != nil {
			return MessageListResponse{}, errorValue
		}
	}
	responses := make([]MessageResponse, 0, len(messages))
	for _, message := range messages {
		response := messageResponseFromBuffer(input.Mailbox, message, nil)
		if response.UID != 0 {
			responses = append(responses, response)
		}
	}
	sort.SliceStable(responses, func(firstIndex int, secondIndex int) bool {
		return responses[firstIndex].UID > responses[secondIndex].UID
	})
	visibleUIDs := make([]imap.UID, 0, len(responses))
	for _, response := range responses {
		visibleUIDs = append(visibleUIDs, imap.UID(response.UID))
	}
	return MessageListResponse{
		Messages:    responses,
		NextCursor:  NextMessageCursor(input, visibleUIDs, hasMoreMessages),
		UIDNext:     uint32(selectedMailbox.UIDNext),
		UIDValidity: uint32(selectedMailbox.UIDValidity),
	}, nil
}

func readMessageWithClient(imapClient *imapclient.Client, mailbox string, uid uint32) (MessageDetailResponse, error) {
	if _, errorValue := imapClient.Select(mailbox, &imap.SelectOptions{ReadOnly: true}).Wait(); errorValue != nil {
		return MessageDetailResponse{}, errorValue
	}
	message, errorValue := fetchOneMessage(imapClient, uid, &imap.FetchOptions{
		UID:           true,
		Envelope:      true,
		Flags:         true,
		InternalDate:  true,
		BodyStructure: bodyStructureWithDisposition,
		BodySection:   []*imap.FetchItemBodySection{authenticationResultsSection},
	})
	if errorValue != nil {
		return MessageDetailResponse{}, errorValue
	}
	document, errorValue := readMessageDocument(imapClient, uid, message.BodyStructure)
	if errorValue != nil {
		return MessageDetailResponse{}, errorValue
	}
	return messageDetailFromBuffer(mailbox, message, document), nil
}

func fetchOneMessage(imapClient *imapclient.Client, uid uint32, options *imap.FetchOptions) (*imapclient.FetchMessageBuffer, error) {
	messages, errorValue := imapClient.Fetch(imap.UIDSetNum(imap.UID(uid)), options).Collect()
	if errorValue != nil {
		return nil, errorValue
	}
	if len(messages) == 0 {
		return nil, errors.New("message not found")
	}
	return messages[0], nil
}

func moveMessageWithClient(imapClient *imapclient.Client, mailbox string, uid uint32, targetMailbox string) error {
	if _, errorValue := imapClient.Select(mailbox, nil).Wait(); errorValue != nil {
		return errorValue
	}
	_, errorValue := imapClient.Move(imap.UIDSetNum(imap.UID(uid)), targetMailbox).Wait()
	return errorValue
}

func markMessageWithClient(imapClient *imapclient.Client, mailbox string, uid uint32, input MessageMarkRequest) error {
	if _, errorValue := imapClient.Select(mailbox, nil).Wait(); errorValue != nil {
		return errorValue
	}
	if input.Seen != nil {
		if errorValue := storeFlag(imapClient, uid, imap.FlagSeen, *input.Seen); errorValue != nil {
			return errorValue
		}
	}
	if input.Flagged != nil {
		return storeFlag(imapClient, uid, imap.FlagFlagged, *input.Flagged)
	}
	return nil
}

func appendSentMessageWithClient(imapClient *imapclient.Client, sentMailbox string, messageDocument []byte) error {
	appendCommand := imapClient.Append(sentMailbox, int64(len(messageDocument)), &imap.AppendOptions{
		Flags: []imap.Flag{imap.FlagSeen},
		Time:  time.Now(),
	})
	if _, errorValue := appendCommand.Write(messageDocument); errorValue != nil {
		_ = appendCommand.Close()
		return errorValue
	}
	if errorValue := appendCommand.Close(); errorValue != nil {
		return errorValue
	}
	_, errorValue := appendCommand.Wait()
	return errorValue
}
