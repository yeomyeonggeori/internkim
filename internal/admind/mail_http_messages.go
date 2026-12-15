package admind

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/yeomyeonggeori/internkim/internal/mail"
	"log/slog"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func (service *Service) writeMailboxes(responseWriter http.ResponseWriter, request *http.Request) {
	account, _, errorValue := service.readConfiguredMailAccount(request)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	mailboxes, errorValue := service.mailBackend.ListMailboxes(request.Context(), account)
	if errorValue != nil {
		service.evictCachedMailAccount(account.ActorEmail)
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	if errorValue := service.saveCachedMailboxes(request.Context(), account.ActorEmail, mailboxes); errorValue != nil {
		logMailCacheFailure("save mailboxes", account.ActorEmail, errorValue)
	}
	service.writeJSON(responseWriter, map[string]any{"mailboxes": mailboxes})
}

func (service *Service) writeMailMessages(responseWriter http.ResponseWriter, request *http.Request) {
	account, _, errorValue := service.readConfiguredMailAccount(request)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	input, errorValue := mail.MessageListRequestFromURL(request)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	result, errorValue := service.mailBackend.ListMessages(request.Context(), account, input)
	if errorValue != nil {
		service.evictCachedMailAccount(account.ActorEmail)
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	if errorValue := service.saveCachedMailMessages(request.Context(), account.ActorEmail, input, result); errorValue != nil {
		logMailCacheFailure("save message list", account.ActorEmail, errorValue)
	}
	service.writeJSON(responseWriter, result)
}

func (service *Service) writeMailMessage(responseWriter http.ResponseWriter, request *http.Request) {
	account, _, errorValue := service.readConfiguredMailAccount(request)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	mailbox, uid, errorValue := mail.MessagePathParts(request, "")
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	if cachedMessage, found, cacheError := service.readCachedMailMessageDetail(request.Context(), account.ActorEmail, mailbox, uid); cacheError != nil {
		logMailCacheFailure("read message detail", account.ActorEmail, cacheError)
	} else if found {
		service.writeJSON(responseWriter, service.senderLogos.Attach(request.Context(), cachedMessage))
		return
	}
	message, errorValue := service.mailBackend.ReadMessage(request.Context(), account, mailbox, uid)
	if errorValue != nil {
		service.evictCachedMailAccount(account.ActorEmail)
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	if errorValue := service.saveCachedMailMessageDetail(request.Context(), account.ActorEmail, message); errorValue != nil {
		logMailCacheFailure("save message detail", account.ActorEmail, errorValue)
	}
	service.writeJSON(responseWriter, message)
}

const (
	mailAttachmentSuffix     = "/attachment"
	mailAttachmentFileSuffix = "/attachment/file"
)

func (service *Service) writeMailAttachment(responseWriter http.ResponseWriter, request *http.Request) {
	part, isRead := service.readMailAttachmentPart(responseWriter, request, mailAttachmentSuffix)
	if !isRead {
		return
	}
	service.writeJSON(responseWriter, part.Encoded())
}

func (service *Service) serveMailAttachmentFile(responseWriter http.ResponseWriter, request *http.Request) {
	part, isRead := service.readMailAttachmentPart(responseWriter, request, mailAttachmentFileSuffix)
	if !isRead {
		return
	}
	responseWriter.Header().Set("Content-Type", part.ContentType)
	responseWriter.Header().Set("Content-Disposition", attachmentDisposition(part.Filename))
	http.ServeContent(responseWriter, request, "", time.Time{}, bytes.NewReader(part.Bytes))
}

func (service *Service) readMailAttachmentPart(responseWriter http.ResponseWriter, request *http.Request, suffix string) (mail.AttachmentPart, bool) {
	account, _, errorValue := service.readConfiguredMailAccount(request)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return mail.AttachmentPart{}, false
	}
	mailbox, uid, errorValue := mail.MessagePathParts(request, suffix)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return mail.AttachmentPart{}, false
	}
	part, errorValue := service.mailBackend.ReadAttachment(request.Context(), account, mailbox, uid, request.URL.Query().Get("part"))
	if status, isRefusal := mail.RefusalStatus(errorValue); isRefusal {
		http.Error(responseWriter, errorValue.Error(), status)
		return mail.AttachmentPart{}, false
	}
	if errorValue != nil {
		service.evictCachedMailAccount(account.ActorEmail)
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return mail.AttachmentPart{}, false
	}
	return part, true
}

func attachmentDisposition(filename string) string {
	if disposition := mime.FormatMediaType("attachment", map[string]string{"filename": filename}); filename != "" && disposition != "" {
		return disposition
	}
	return "attachment"
}

func (service *Service) sendMailMessage(responseWriter http.ResponseWriter, request *http.Request) {
	account, _, errorValue := service.readConfiguredMailAccount(request)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	var payload mail.MessageSendRequest
	if errorValue := json.NewDecoder(request.Body).Decode(&payload); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	payload, errorValue = mail.ValidateMessageSendRequest(payload)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	payload.Files, errorValue = service.filesToAttach(request.Context(), account.ActorEmail, payload.Attachments)
	if status, isRefusal := mail.RefusalStatus(errorValue); isRefusal {
		http.Error(responseWriter, errorValue.Error(), status)
		return
	}
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	result, errorValue := service.mailBackend.SendMessage(request.Context(), account, payload)
	if status, isRefusal := mail.RefusalStatus(errorValue); isRefusal {
		http.Error(responseWriter, errorValue.Error(), status)
		return
	}
	if errorValue != nil {
		service.evictCachedMailAccount(account.ActorEmail)
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	service.writeJSON(responseWriter, result)
}

func (service *Service) moveMailMessage(responseWriter http.ResponseWriter, request *http.Request) {
	account, _, errorValue := service.readConfiguredMailAccount(request)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	mailbox, uid, errorValue := mail.MessagePathParts(request, "/move")
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	var payload mail.MessageMoveRequest
	if errorValue := json.NewDecoder(request.Body).Decode(&payload); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	payload.TargetMailbox = strings.TrimSpace(payload.TargetMailbox)
	if payload.TargetMailbox == "" {
		http.Error(responseWriter, "targetMailbox is required", http.StatusBadRequest)
		return
	}
	if errorValue := service.mailBackend.MoveMessage(request.Context(), account, mailbox, uid, payload.TargetMailbox); errorValue != nil {
		service.evictCachedMailAccount(account.ActorEmail)
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	if errorValue := service.deleteCachedMailMessage(request.Context(), account.ActorEmail, mailbox, uid); errorValue != nil {
		logMailCacheFailure("delete moved message", account.ActorEmail, errorValue)
		service.clearMailCacheBestEffort(request.Context(), account.ActorEmail)
	}
	service.writeJSON(responseWriter, map[string]any{"moved": true, "uid": strconv.FormatUint(uint64(uid), 10)})
}

func (service *Service) markMailMessage(responseWriter http.ResponseWriter, request *http.Request) {
	account, _, errorValue := service.readConfiguredMailAccount(request)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	mailbox, uid, errorValue := mail.MessagePathParts(request, "/flags")
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	var payload mail.MessageMarkRequest
	if errorValue := json.NewDecoder(request.Body).Decode(&payload); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	if payload.Seen == nil && payload.Flagged == nil {
		http.Error(responseWriter, "seen or flagged is required", http.StatusBadRequest)
		return
	}
	if errorValue := service.mailBackend.MarkMessage(request.Context(), account, mailbox, uid, payload); errorValue != nil {
		service.evictCachedMailAccount(account.ActorEmail)
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	if errorValue := service.updateCachedMailMessageFlags(request.Context(), account.ActorEmail, mailbox, uid, payload); errorValue != nil {
		logMailCacheFailure("update message flags", account.ActorEmail, errorValue)
		service.clearMailCacheBestEffort(request.Context(), account.ActorEmail)
	}
	service.writeJSON(responseWriter, map[string]any{"marked": true, "uid": strconv.FormatUint(uint64(uid), 10)})
}

func logMailCacheFailure(operation string, actorEmail string, errorValue error) {
	slog.Warn("mail cache operation failed", "operation", operation, "actor_email", strings.ToLower(strings.TrimSpace(actorEmail)), "error", errorValue.Error())
}

func (service *Service) clearMailCacheBestEffort(ctx context.Context, actorEmail string) {
	if errorValue := service.clearMailCache(ctx, actorEmail); errorValue != nil {
		logMailCacheFailure("clear", actorEmail, errorValue)
	}
}
