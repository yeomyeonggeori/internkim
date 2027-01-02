package admind

import (
	"context"
	"fmt"

	"github.com/yeomyeonggeori/internkim/internal/buzzidentity"
)

const webhookProfileName = "Webhook"

func (service *Service) letWebhooksOntoTheRelay(ctx context.Context) error {
	seed := service.buzzKeySeed()
	if seed == "" {
		return nil
	}
	webhookSecret := buzzidentity.Secret(seed, buzzidentity.WebhookSubject)
	webhookPubkey, errorValue := buzzPublicKey(webhookSecret)
	if errorValue != nil {
		return errorValue
	}
	if errorValue := service.letOntoTheRelay(ctx, []string{webhookPubkey}); errorValue != nil {
		return errorValue
	}
	relay, errorValue := service.buzzDatabase()
	if errorValue != nil {
		return errorValue
	}
	profiles, errorValue := latestProfilesByPubkey(ctx, relay)
	if errorValue != nil {
		return fmt.Errorf("reading what webhooks are called: %w", errorValue)
	}
	if firstNonEmpty(profiles[webhookPubkey].Display, profiles[webhookPubkey].Name) != "" {
		return nil
	}
	return service.publishBuzzProfile(ctx, webhookSecret, webhookProfileName, "")
}
