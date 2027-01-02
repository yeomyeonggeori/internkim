package capabilityd

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestAMessageAWebhookPostedIsNamedAfterTheWebhook(t *testing.T) {
	sharedWebhookPubkeyHex := strings.Repeat("e", 64)
	var candidate chatdMessageSearchCandidate
	if errorValue := json.Unmarshal([]byte(`{"messageID":"m-1","authorPubkeyHex":"`+sharedWebhookPubkeyHex+`","authoredByAssistant":false,"text":"배포 끝","webhook":{"name":"배포 알림"}}`), &candidate); errorValue != nil {
		t.Fatal(errorValue)
	}
	names := messengerNames{agentAccount: messengerAccountKey(theAgentsPubkeyHex)}

	shown := canonicalChatdMessageSearchResult(chatdMessageSearchResponse{Candidates: []chatdMessageSearchCandidate{candidate}}, platformMessageSearchInput{}, "currentChannel", requesterPubkeyHex, names).Candidates[0]

	if shown.AuthoredBy != "anyone" || shown.Author == nil || *shown.Author != (messengerPersonShown{Name: "배포 알림"}) {
		t.Fatalf("expected the webhook as the author, got %+v", shown)
	}
	if shown.Webhook == nil || shown.Webhook.Name != "배포 알림" {
		t.Fatalf("expected the message to say it came through a webhook, got %+v", shown)
	}
}
