package externalplugin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
)

const (
	protectedResourceWellKnown   = "/.well-known/oauth-protected-resource"
	authorizationServerWellKnown = "/.well-known/oauth-authorization-server"
	openIDConfigurationWellKnown = "/.well-known/openid-configuration"
	maximumMetadataBytes         = 1 << 20
)

var errMetadataAbsent = errors.New("no metadata at that address")

var defaultPorts = map[string]string{"http": "80", "https": "443"}

type Authorization struct {
	Issuer                            string
	AuthorizationEndpoint             string
	TokenEndpoint                     string
	RevocationEndpoint                string
	RegistrationEndpoint              string
	IsClientMetadataDocumentSupported bool
	ScopesSupported                   []string
}

type protectedResourceMetadata struct {
	Resource             string   `json:"resource"`
	AuthorizationServers []string `json:"authorization_servers"`
	ScopesSupported      []string `json:"scopes_supported"`
}

type authorizationServerMetadata struct {
	Issuer                            string   `json:"issuer"`
	AuthorizationEndpoint             string   `json:"authorization_endpoint"`
	TokenEndpoint                     string   `json:"token_endpoint"`
	RevocationEndpoint                string   `json:"revocation_endpoint"`
	RegistrationEndpoint              string   `json:"registration_endpoint"`
	CodeChallengeMethodsSupported     []string `json:"code_challenge_methods_supported"`
	ClientIDMetadataDocumentSupported bool     `json:"client_id_metadata_document_supported"`
}

func DiscoverAuthorization(ctx context.Context, httpClient *http.Client, serverURL string) (Authorization, bool, error) {
	resource, errorValue := protectedResourceOf(ctx, httpClient, serverURL)
	if errors.Is(errorValue, errMetadataAbsent) {
		return Authorization{}, false, nil
	}
	if errorValue != nil {
		return Authorization{}, false, errorValue
	}
	if len(resource.AuthorizationServers) == 0 {
		return Authorization{}, false, fmt.Errorf("%s publishes protected resource metadata naming no authorization server", serverURL)
	}
	server, errorValue := authorizationServerOf(ctx, httpClient, resource.AuthorizationServers[0])
	if errorValue != nil {
		return Authorization{}, false, errorValue
	}
	return Authorization{
		Issuer:                            server.Issuer,
		AuthorizationEndpoint:             server.AuthorizationEndpoint,
		TokenEndpoint:                     server.TokenEndpoint,
		RevocationEndpoint:                server.RevocationEndpoint,
		RegistrationEndpoint:              server.RegistrationEndpoint,
		IsClientMetadataDocumentSupported: server.ClientIDMetadataDocumentSupported,
		ScopesSupported:                   resource.ScopesSupported,
	}, true, nil
}

func protectedResourceOf(ctx context.Context, httpClient *http.Client, serverURL string) (protectedResourceMetadata, error) {
	for _, address := range wellKnownAddresses(serverURL, protectedResourceWellKnown) {
		var metadata protectedResourceMetadata
		errorValue := readMetadata(ctx, httpClient, address, &metadata)
		if errors.Is(errorValue, errMetadataAbsent) {
			continue
		}
		if errorValue != nil {
			return protectedResourceMetadata{}, errorValue
		}
		if !sameResource(metadata.Resource, serverURL) {
			return protectedResourceMetadata{}, fmt.Errorf("%s names resource %q, not %s (RFC 9728 section 3.3)", address, metadata.Resource, serverURL)
		}
		return metadata, nil
	}
	return protectedResourceMetadata{}, errMetadataAbsent
}

func authorizationServerOf(ctx context.Context, httpClient *http.Client, issuer string) (authorizationServerMetadata, error) {
	if !isSecureAddress(issuer) {
		return authorizationServerMetadata{}, fmt.Errorf("authorization server %q is not an https address", issuer)
	}
	for _, address := range authorizationServerMetadataAddresses(issuer) {
		var metadata authorizationServerMetadata
		errorValue := readMetadata(ctx, httpClient, address, &metadata)
		if errors.Is(errorValue, errMetadataAbsent) {
			continue
		}
		if errorValue != nil {
			return authorizationServerMetadata{}, errorValue
		}
		return metadata, validAuthorizationServer(address, issuer, metadata)
	}
	return authorizationServerMetadata{}, fmt.Errorf("authorization server %s publishes no metadata (RFC 8414)", issuer)
}

func validAuthorizationServer(address string, issuer string, metadata authorizationServerMetadata) error {
	if !isSameIssuer(metadata.Issuer, issuer) {
		return fmt.Errorf("%s names issuer %q, not %s (RFC 8414 section 3.3)", address, metadata.Issuer, issuer)
	}
	for _, endpoint := range []string{metadata.AuthorizationEndpoint, metadata.TokenEndpoint} {
		if !isSecureAddress(endpoint) {
			return fmt.Errorf("%s names endpoint %q, which is not an https address", address, endpoint)
		}
	}
	if !slices.Contains(metadata.CodeChallengeMethodsSupported, "S256") {
		return fmt.Errorf("%s does not offer the S256 code challenge a sign-in requires", address)
	}
	return nil
}

func authorizationServerMetadataAddresses(issuer string) []string {
	addresses := wellKnownAddresses(issuer, authorizationServerWellKnown)
	addresses = append(addresses, wellKnownAddresses(issuer, openIDConfigurationWellKnown)...)
	parsed, errorValue := url.Parse(issuer)
	if errorValue == nil && strings.Trim(parsed.Path, "/") != "" {
		addresses = append(addresses, strings.TrimRight(issuer, "/")+openIDConfigurationWellKnown)
	}
	return addresses
}

func wellKnownAddresses(address string, wellKnown string) []string {
	parsed, errorValue := url.Parse(address)
	if errorValue != nil {
		return nil
	}
	root := parsed.Scheme + "://" + parsed.Host + wellKnown
	resourcePath := strings.TrimRight(parsed.Path, "/")
	if resourcePath == "" {
		return []string{root}
	}
	return []string{root + resourcePath, root}
}

func isSameIssuer(first string, second string) bool {
	firstIdentifier, isFirstIssuer := issuerIdentifierOf(first)
	secondIdentifier, isSecondIssuer := issuerIdentifierOf(second)
	return isFirstIssuer && isSecondIssuer && firstIdentifier == secondIdentifier
}

func issuerIdentifierOf(issuer string) (string, bool) {
	parsed, errorValue := url.Parse(issuer)
	if errorValue != nil || parsed.Host == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" {
		return "", false
	}
	path := parsed.EscapedPath()
	if path == "" {
		path = "/"
	}
	return parsed.Scheme + "://" + hostWithoutDefaultPort(parsed) + path, true
}

func hostWithoutDefaultPort(parsed *url.URL) string {
	host := strings.ToLower(parsed.Host)
	port := parsed.Port()
	if port != "" && port != defaultPorts[parsed.Scheme] {
		return host
	}
	return strings.TrimSuffix(strings.TrimSuffix(host, port), ":")
}

func sameResource(first string, second string) bool {
	return strings.TrimRight(first, "/") == strings.TrimRight(second, "/")
}

func readMetadata(ctx context.Context, httpClient *http.Client, address string, target any) error {
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if errorValue != nil {
		return errorValue
	}
	request.Header.Set("Accept", "application/json")
	response, errorValue := httpClient.Do(request)
	if errorValue != nil {
		return errorValue
	}
	defer response.Body.Close()
	if response.StatusCode >= http.StatusBadRequest && response.StatusCode < http.StatusInternalServerError {
		return errMetadataAbsent
	}
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("%s answered %d", address, response.StatusCode)
	}
	if errorValue := json.NewDecoder(io.LimitReader(response.Body, maximumMetadataBytes)).Decode(target); errorValue != nil {
		return fmt.Errorf("%s: %w", address, errorValue)
	}
	return nil
}
