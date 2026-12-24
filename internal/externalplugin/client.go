package externalplugin

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

const (
	ClientIDFieldLabel     = "client ID"
	ClientSecretFieldLabel = "client secret"
	ClientBindingKind      = "host"
	ClientSecretOwner      = "company"
)

//go:embed oauth-client.json
var oauthClientDocument []byte

type oauthClientShape struct {
	ClientMetadataDocumentPath string   `json:"clientMetadataDocumentPath"`
	RedirectPath               string   `json:"redirectPath"`
	ClientName                 string   `json:"clientName"`
	GrantTypes                 []string `json:"grantTypes"`
	ResponseTypes              []string `json:"responseTypes"`
}

var oauthClient = mustReadOAuthClientShape()

type RegisteredClient struct {
	ID     string `json:"client_id"`
	Secret string `json:"client_secret"`
}

func ClientHeldIn(readableFields map[string]string, withheldFields map[string]string) (OAuthClient, error) {
	if len(readableFields) != 1 || len(withheldFields) != 1 {
		return OAuthClient{}, fmt.Errorf("an OAuth client is one readable field, its ID, and one withheld field, its secret, and this secret has %d readable and %d withheld", len(readableFields), len(withheldFields))
	}
	return OAuthClient{ID: onlyValueOf(readableFields), Secret: onlyValueOf(withheldFields)}, nil
}

func onlyValueOf(fields map[string]string) string {
	for _, value := range fields {
		return value
	}
	return ""
}

type clientRegistration struct {
	ClientName              string   `json:"client_name"`
	RedirectURIs            []string `json:"redirect_uris"`
	GrantTypes              []string `json:"grant_types"`
	ResponseTypes           []string `json:"response_types"`
	TokenEndpointAuthMethod string   `json:"token_endpoint_auth_method"`
}

func mustReadOAuthClientShape() oauthClientShape {
	var shape oauthClientShape
	if errorValue := decodeStrictly(oauthClientDocument, &shape); errorValue != nil {
		panic(fmt.Errorf("oauth-client.json: %w", errorValue))
	}
	return shape
}

func ClientMetadataDocumentAddress(appURL string) string {
	return strings.TrimRight(appURL, "/") + oauthClient.ClientMetadataDocumentPath
}

func RedirectAddress(appURL string) string {
	return strings.TrimRight(appURL, "/") + oauthClient.RedirectPath
}

func ClientBindingTarget(tokenEndpoint string) (string, error) {
	parsed, errorValue := url.Parse(tokenEndpoint)
	if errorValue != nil || parsed.Hostname() == "" {
		return "", fmt.Errorf("token endpoint %q names no host", tokenEndpoint)
	}
	return parsed.Hostname(), nil
}

func RegisterClient(ctx context.Context, httpClient *http.Client, registrationEndpoint string, appURL string) (RegisteredClient, error) {
	body, errorValue := json.Marshal(clientRegistration{
		ClientName:              oauthClient.ClientName,
		RedirectURIs:            []string{RedirectAddress(appURL)},
		GrantTypes:              oauthClient.GrantTypes,
		ResponseTypes:           oauthClient.ResponseTypes,
		TokenEndpointAuthMethod: "client_secret_basic",
	})
	if errorValue != nil {
		return RegisteredClient{}, errorValue
	}
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, registrationEndpoint, bytes.NewReader(body))
	if errorValue != nil {
		return RegisteredClient{}, errorValue
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	response, errorValue := httpClient.Do(request)
	if errorValue != nil {
		return RegisteredClient{}, errorValue
	}
	defer response.Body.Close()
	return registeredClientOf(registrationEndpoint, response)
}

func registeredClientOf(registrationEndpoint string, response *http.Response) (RegisteredClient, error) {
	answer, errorValue := io.ReadAll(io.LimitReader(response.Body, maximumMetadataBytes))
	if errorValue != nil {
		return RegisteredClient{}, errorValue
	}
	if response.StatusCode != http.StatusCreated && response.StatusCode != http.StatusOK {
		return RegisteredClient{}, fmt.Errorf("%s refused the registration with %d: %s", registrationEndpoint, response.StatusCode, strings.TrimSpace(string(answer)))
	}
	var client RegisteredClient
	if errorValue := json.Unmarshal(answer, &client); errorValue != nil {
		return RegisteredClient{}, fmt.Errorf("%s: %w", registrationEndpoint, errorValue)
	}
	if client.ID == "" || client.Secret == "" {
		return RegisteredClient{}, fmt.Errorf("%s registered a client without both an ID and a secret (RFC 7591 section 3.2.1)", registrationEndpoint)
	}
	return client, nil
}
