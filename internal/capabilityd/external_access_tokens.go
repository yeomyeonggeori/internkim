package capabilityd

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
)

const accessTokenRenewalMargin = 5 * time.Minute

var (
	errNotConnected       = errors.New("the requester has not connected this server")
	errSecretsUnavailable = errors.New("this host cannot open secrets yet, so it makes no call that needs a sign-in")
	errClientMissing      = errors.New("the company holds no OAuth client bound to this server's token endpoint")
)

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
	bindingTarget, errorValue := externalplugin.GrantBindingTarget(server.URL)
	if errorValue != nil {
		return externalplugin.AccessToken{}, errorValue
	}
	binding := secretBinding{Kind: externalplugin.GrantBindingKind, Target: bindingTarget}
	grant, errorValue := service.secrets.Open(ctx, theRequestersOwn(requesterEmail), server.Name, binding)
	if errors.Is(errorValue, errSecretNotKept) {
		return externalplugin.AccessToken{}, errNotConnected
	}
	if errorValue != nil {
		return externalplugin.AccessToken{}, fmt.Errorf("opening %s's grant to %s: %w", requesterEmail, server.Name, errorValue)
	}
	refreshToken := grant[externalplugin.RefreshTokenFieldLabel]
	if refreshToken == "" {
		return externalplugin.AccessToken{}, errNotConnected
	}
	client, errorValue := service.oauthClientOf(ctx, requesterEmail, *server.Authorization)
	if errorValue != nil {
		return externalplugin.AccessToken{}, errorValue
	}
	minted, errorValue := externalplugin.RefreshAccessToken(ctx, service.pluginHTTPClient(), server.Authorization.TokenEndpoint, client, refreshToken, now)
	if errors.Is(errorValue, externalplugin.ErrGrantRefused) {
		return externalplugin.AccessToken{}, fmt.Errorf("%w: %w", errNotConnected, errorValue)
	}
	if errorValue != nil {
		return externalplugin.AccessToken{}, errorValue
	}
	service.keepRotatedRefreshToken(ctx, requesterEmail, server.Name, binding, refreshToken, minted.RefreshToken)
	return minted, nil
}

func (service Service) oauthClientOf(ctx context.Context, requesterEmail string, authorization installedServerAuthorization) (externalplugin.OAuthClient, error) {
	if authorization.ClientSource == clientSourceMetadataDocument {
		return externalplugin.OAuthClient{ID: externalplugin.ClientMetadataDocumentAddress(service.Configuration.CentralPlaneAppURL)}, nil
	}
	bindingTarget, errorValue := externalplugin.ClientBindingTarget(authorization.TokenEndpoint)
	if errorValue != nil {
		return externalplugin.OAuthClient{}, errorValue
	}
	fields, errorValue := service.secrets.OpenBoundTo(ctx, theCompanysOwn(requesterEmail), secretBinding{Kind: externalplugin.ClientBindingKind, Target: bindingTarget})
	if errors.Is(errorValue, errSecretNotKept) {
		return externalplugin.OAuthClient{}, fmt.Errorf("%w: %s", errClientMissing, bindingTarget)
	}
	if errorValue != nil {
		return externalplugin.OAuthClient{}, fmt.Errorf("opening the company's client for %s: %w", bindingTarget, errorValue)
	}
	if fields[externalplugin.ClientIDFieldLabel] == "" {
		return externalplugin.OAuthClient{}, fmt.Errorf("%w: %s", errClientMissing, bindingTarget)
	}
	return externalplugin.OAuthClient{ID: fields[externalplugin.ClientIDFieldLabel], Secret: fields[externalplugin.ClientSecretFieldLabel]}, nil
}

func (service Service) keepRotatedRefreshToken(ctx context.Context, requesterEmail string, serverName string, binding secretBinding, previous string, rotated string) {
	if rotated == "" || rotated == previous {
		return
	}
	secretFields := map[string]string{externalplugin.RefreshTokenFieldLabel: rotated}
	if errorValue := service.secrets.Keep(ctx, theRequestersOwn(requesterEmail), serverName, binding, map[string]string{}, secretFields); errorValue != nil {
		log.Printf("capability.external_grant_unkept: server=%s requester=%s error=%v", serverName, requesterEmail, errorValue)
	}
}
