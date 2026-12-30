package capabilityd

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
)

const accessTokenRenewalMargin = 5 * time.Minute

var errSecretsUnavailable = errors.New("this host cannot open secrets yet, so it makes no call that needs a sign-in")

type externalAccessTokens struct {
	mutex  sync.Mutex
	grants map[externalGrantKey]*heldAccessToken
}

type externalGrantKey struct {
	requesterEmail string
	server         string
}

type heldAccessToken struct {
	mutex     sync.Mutex
	value     string
	expiresAt time.Time
}

func (tokens *externalAccessTokens) heldFor(key externalGrantKey) *heldAccessToken {
	tokens.mutex.Lock()
	defer tokens.mutex.Unlock()
	if tokens.grants == nil {
		tokens.grants = map[externalGrantKey]*heldAccessToken{}
	}
	held, isHeld := tokens.grants[key]
	if !isHeld {
		held = &heldAccessToken{}
		tokens.grants[key] = held
	}
	return held
}

func (tokens *externalAccessTokens) forget(key externalGrantKey) {
	held := tokens.heldFor(key)
	held.mutex.Lock()
	defer held.mutex.Unlock()
	held.value = ""
}

func (held *heldAccessToken) isFreshAt(now time.Time) bool {
	return held.value != "" && now.Add(accessTokenRenewalMargin).Before(held.expiresAt)
}

func (service Service) accessTokenFor(ctx context.Context, requesterEmail string, server installedServer) (string, error) {
	if server.Authorization == nil {
		return "", nil
	}
	held := service.externalTokens.heldFor(externalGrantKey{requesterEmail: requesterEmail, server: server.Name})
	held.mutex.Lock()
	defer held.mutex.Unlock()
	now := time.Now()
	if held.isFreshAt(now) {
		return held.value, nil
	}
	minted, errorValue := service.mintAccessToken(ctx, requesterEmail, server, now)
	if errorValue != nil {
		return "", errorValue
	}
	held.value, held.expiresAt = minted.Value, minted.ExpiresAt
	return minted.Value, nil
}

func (service Service) mintAccessToken(ctx context.Context, requesterEmail string, server installedServer, now time.Time) (externalplugin.AccessToken, error) {
	if service.secrets == nil {
		return externalplugin.AccessToken{}, errSecretsUnavailable
	}
	grant, errorValue := service.openGrant(ctx, requesterEmail, server)
	if errorValue != nil {
		return externalplugin.AccessToken{}, errorValue
	}
	client, errorValue := service.clientThatRenews(ctx, requesterEmail, *server.Authorization, grant)
	if errorValue != nil {
		return externalplugin.AccessToken{}, errorValue
	}
	minted, errorValue := externalplugin.RefreshAccessToken(ctx, client.httpClient, client.tokenEndpoint, client.OAuthClient, grant.refreshToken, now)
	if errors.Is(errorValue, externalplugin.ErrGrantRefused) {
		return externalplugin.AccessToken{}, fmt.Errorf("%w: %w", errNotConnected, errorValue)
	}
	if errorValue != nil {
		return externalplugin.AccessToken{}, errorValue
	}
	service.keepRenewedGrant(ctx, requesterEmail, server, grant, grant.renewedThrough(client.OAuthClient, minted))
	return minted, nil
}
