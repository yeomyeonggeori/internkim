package externalplugin

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
)

var standardAuthorizationParameters = []string{"response_type", "client_id", "redirect_uri", "scope", "state", "code_challenge", "code_challenge_method"}

type ProofKey struct {
	Verifier  string
	Challenge string
}

type ConsentRequest struct {
	AuthorizationEndpoint string
	ClientID              string
	RedirectURI           string
	Scopes                []string
	Parameters            map[string]string
	State                 string
	Challenge             string
}

func NewProofKey() (ProofKey, error) {
	random := make([]byte, 32)
	if _, errorValue := rand.Read(random); errorValue != nil {
		return ProofKey{}, errorValue
	}
	verifier := base64.RawURLEncoding.EncodeToString(random)
	return ProofKey{Verifier: verifier, Challenge: ChallengeOf(verifier)}, nil
}

func ChallengeOf(verifier string) string {
	digest := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(digest[:])
}

func AuthorizationAddress(request ConsentRequest) (string, error) {
	address, errorValue := url.Parse(request.AuthorizationEndpoint)
	if errorValue != nil || !isSecureAddress(request.AuthorizationEndpoint) {
		return "", fmt.Errorf("authorization endpoint %q is not an https address", request.AuthorizationEndpoint)
	}
	query := address.Query()
	for name, value := range request.Parameters {
		if slices.Contains(standardAuthorizationParameters, name) {
			return "", fmt.Errorf("the plugin names the authorization parameter %s, which the company's computer sets itself", name)
		}
		query.Set(name, value)
	}
	query.Set("response_type", "code")
	query.Set("client_id", request.ClientID)
	query.Set("redirect_uri", request.RedirectURI)
	query.Set("state", request.State)
	query.Set("code_challenge", request.Challenge)
	query.Set("code_challenge_method", "S256")
	if len(request.Scopes) > 0 {
		query.Set("scope", strings.Join(request.Scopes, " "))
	}
	address.RawQuery = query.Encode()
	return address.String(), nil
}

func ExchangeCode(ctx context.Context, httpClient *http.Client, tokenEndpoint string, client OAuthClient, code string, verifier string, redirectURI string) (string, error) {
	form := url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"code_verifier": {verifier},
		"redirect_uri":  {redirectURI},
	}
	status, answer, errorValue := postToAuthorizationServer(ctx, httpClient, tokenEndpoint, client, form)
	if errorValue != nil {
		return "", errorValue
	}
	var token tokenAnswer
	if errorValue := json.Unmarshal(answer, &token); errorValue != nil {
		return "", fmt.Errorf("%s answered %d in a shape that is not a token response: %w", tokenEndpoint, status, errorValue)
	}
	if status != http.StatusOK {
		return "", fmt.Errorf("%s refused the code with %d: %s", tokenEndpoint, status, strings.TrimSpace(token.Error+" "+token.ErrorDescription))
	}
	if token.RefreshToken == "" {
		return "", fmt.Errorf("%s issued no refresh token (RFC 6749 section 5.1 leaves it optional), so nothing could be kept to act as the person later", tokenEndpoint)
	}
	return token.RefreshToken, nil
}

func RevokeToken(ctx context.Context, httpClient *http.Client, revocationEndpoint string, client OAuthClient, refreshToken string) error {
	form := url.Values{"token": {refreshToken}, "token_type_hint": {"refresh_token"}}
	status, answer, errorValue := postToAuthorizationServer(ctx, httpClient, revocationEndpoint, client, form)
	if errorValue != nil {
		return errorValue
	}
	if status != http.StatusOK {
		return fmt.Errorf("%s refused the revocation with %d: %s", revocationEndpoint, status, strings.TrimSpace(string(answer)))
	}
	return nil
}
