package externalplugin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	RefreshTokenFieldLabel = "refresh token"
	GrantBindingKind       = ClientBindingKind
)

var ErrGrantRefused = errors.New("the authorization server no longer honours the grant (invalid_grant)")

type OAuthClient struct {
	ID     string
	Secret string
}

type AccessToken struct {
	Value        string
	ExpiresAt    time.Time
	RefreshToken string
}

type tokenAnswer struct {
	AccessToken      string `json:"access_token"`
	ExpiresIn        int64  `json:"expires_in"`
	RefreshToken     string `json:"refresh_token"`
	Error            string `json:"error"`
	ErrorDescription string `json:"error_description"`
}

func GrantBindingTarget(serverURL string) (string, error) {
	parsed, errorValue := url.Parse(serverURL)
	if errorValue != nil || parsed.Hostname() == "" {
		return "", fmt.Errorf("server address %q names no host", serverURL)
	}
	return parsed.Hostname(), nil
}

func RefreshAccessToken(ctx context.Context, httpClient *http.Client, tokenEndpoint string, client OAuthClient, refreshToken string, now time.Time) (AccessToken, error) {
	form := url.Values{"grant_type": {"refresh_token"}, "refresh_token": {refreshToken}}
	status, answer, errorValue := postToAuthorizationServer(ctx, httpClient, tokenEndpoint, client, form)
	if errorValue != nil {
		return AccessToken{}, fmt.Errorf("%s: %w", tokenEndpoint, errorValue)
	}
	return accessTokenOf(tokenEndpoint, status, answer, now)
}

func accessTokenOf(tokenEndpoint string, status int, document []byte, now time.Time) (AccessToken, error) {
	var answer tokenAnswer
	decodingError := json.Unmarshal(document, &answer)
	if status != http.StatusOK {
		return AccessToken{}, refusedRefresh(tokenEndpoint, status, answer.Error)
	}
	if decodingError != nil {
		return AccessToken{}, fmt.Errorf("%s answered a token that is not JSON: %w", tokenEndpoint, decodingError)
	}
	if answer.AccessToken == "" {
		return AccessToken{}, fmt.Errorf("%s answered no access_token (RFC 6749 section 5.1)", tokenEndpoint)
	}
	return AccessToken{
		Value:        answer.AccessToken,
		ExpiresAt:    now.Add(time.Duration(answer.ExpiresIn) * time.Second),
		RefreshToken: answer.RefreshToken,
	}, nil
}

func refusedRefresh(tokenEndpoint string, status int, errorCode string) error {
	if errorCode == "invalid_grant" {
		return fmt.Errorf("%s: %w", tokenEndpoint, ErrGrantRefused)
	}
	return fmt.Errorf("%s refused the refresh with %d %s", tokenEndpoint, status, errorCode)
}

func postToAuthorizationServer(ctx context.Context, httpClient *http.Client, endpoint string, client OAuthClient, form url.Values) (int, []byte, error) {
	if client.Secret == "" {
		form.Set("client_id", client.ID)
	}
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if errorValue != nil {
		return 0, nil, errorValue
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	request.Header.Set("Accept", "application/json")
	if client.Secret != "" {
		// RFC 6749 section 2.3.1: the client ID and secret are form-encoded before they are joined for Basic.
		request.SetBasicAuth(url.QueryEscape(client.ID), url.QueryEscape(client.Secret))
	}
	response, errorValue := httpClient.Do(request)
	if errorValue != nil {
		return 0, nil, errorValue
	}
	defer response.Body.Close()
	answer, errorValue := io.ReadAll(io.LimitReader(response.Body, maximumMetadataBytes))
	if errorValue != nil {
		return 0, nil, errorValue
	}
	return response.StatusCode, answer, nil
}
