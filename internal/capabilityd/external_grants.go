package capabilityd

import (
	"context"
	"errors"
	"fmt"
	"log"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
)

var (
	errNotConnected   = errors.New("the requester has not connected this server")
	errClientReplaced = errors.New("the requester connected this server through an OAuth client the company has since replaced")
)

type externalGrant struct {
	refreshToken string
	clientID     string
}

func (grant externalGrant) isRenewableThrough(client externalplugin.OAuthClient) bool {
	return grant.clientID == "" || grant.clientID == client.ID
}

func (grant externalGrant) renewedThrough(client externalplugin.OAuthClient, minted externalplugin.AccessToken) externalGrant {
	renewed := externalGrant{refreshToken: grant.refreshToken, clientID: client.ID}
	if minted.RefreshToken != "" {
		renewed.refreshToken = minted.RefreshToken
	}
	return renewed
}

func (service Service) openGrant(ctx context.Context, requesterEmail string, server installedServer) (externalGrant, error) {
	binding, errorValue := grantBindingOf(server)
	if errorValue != nil {
		return externalGrant{}, errorValue
	}
	kept, errorValue := service.secrets.Open(ctx, theRequestersOwn(requesterEmail), server.Name, binding)
	if errors.Is(errorValue, errSecretNotKept) {
		return externalGrant{}, errNotConnected
	}
	if errorValue != nil {
		return externalGrant{}, fmt.Errorf("opening %s's grant to %s: %w", requesterEmail, server.Name, errorValue)
	}
	grant := externalGrant{
		refreshToken: kept.withheldFields[externalplugin.RefreshTokenFieldLabel],
		clientID:     kept.readableFields[externalplugin.ClientIDFieldLabel],
	}
	if grant.refreshToken == "" {
		return externalGrant{}, errNotConnected
	}
	return grant, nil
}

func (service Service) keepGrant(ctx context.Context, requesterEmail string, server installedServer, grant externalGrant) error {
	binding, errorValue := grantBindingOf(server)
	if errorValue != nil {
		return errorValue
	}
	return service.secrets.Keep(ctx, theRequestersOwn(requesterEmail), server.Name, binding,
		map[string]string{externalplugin.ClientIDFieldLabel: grant.clientID},
		map[string]string{externalplugin.RefreshTokenFieldLabel: grant.refreshToken},
	)
}

func (service Service) keepRenewedGrant(ctx context.Context, requesterEmail string, server installedServer, previous externalGrant, renewed externalGrant) {
	if renewed == previous {
		return
	}
	if errorValue := service.keepGrant(ctx, requesterEmail, server, renewed); errorValue != nil {
		log.Printf("capability.external_grant_unkept: server=%s requester=%s error=%v", server.Name, requesterEmail, errorValue)
	}
}

func grantBindingOf(server installedServer) (secretBinding, error) {
	host, errorValue := externalplugin.GrantBindingTarget(server.URL)
	if errorValue != nil {
		return secretBinding{}, errorValue
	}
	return secretBinding{Kind: externalplugin.GrantBindingKind, Target: host}, nil
}
