package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
	"github.com/yeomyeonggeori/internkim/internal/servicetoken"
)

const (
	sharedClientsPath                = "/api/agent/oauth/clients"
	sharedClientTokenPath            = "/api/agent/oauth/token"
	sharedClientRevocationPath       = "/api/agent/oauth/revoke"
	maximumRefusedSharedClientsBytes = 4 << 10
)

var errClientMissing = errors.New("the company holds no OAuth client bound to this server's token endpoint, and none is shared with it")

type signInClient struct {
	externalplugin.OAuthClient
	tokenEndpoint      string
	revocationEndpoint string
	httpClient         *http.Client
}

type sharedClientsAnswer struct {
	Clients []sharedClient `json:"clients"`
}

type sharedClient struct {
	ClientID      string `json:"clientID"`
	TokenEndpoint string `json:"tokenEndpoint"`
}

func (service Service) clientToConnectThrough(ctx context.Context, requesterEmail string, authorization installedServerAuthorization) (signInClient, error) {
	own, errorValue := service.companysOwnClient(ctx, requesterEmail, authorization)
	if !errors.Is(errorValue, errClientMissing) {
		return own, errorValue
	}
	return service.clientSharedWithTheCompany(ctx, authorization)
}

func (service Service) clientThatRenews(ctx context.Context, requesterEmail string, authorization installedServerAuthorization, grant externalGrant) (signInClient, error) {
	client, errorValue := service.clientToConnectThrough(ctx, requesterEmail, authorization)
	if errorValue != nil || grant.isRenewableThrough(client.OAuthClient) {
		return client, errorValue
	}
	shared, errorValue := service.clientSharedWithTheCompany(ctx, authorization)
	if errorValue == nil && grant.isRenewableThrough(shared.OAuthClient) {
		return shared, nil
	}
	if errorValue == nil || errors.Is(errorValue, errClientMissing) {
		return signInClient{}, errClientReplaced
	}
	return signInClient{}, errorValue
}

func (service Service) companysOwnClient(ctx context.Context, requesterEmail string, authorization installedServerAuthorization) (signInClient, error) {
	if authorization.ClientSource == clientSourceMetadataDocument {
		return service.askingTheProvider(authorization, externalplugin.OAuthClient{ID: externalplugin.ClientMetadataDocumentAddress(service.Configuration.CentralPlaneAppURL)}), nil
	}
	bindingTarget, errorValue := externalplugin.ClientBindingTarget(authorization.TokenEndpoint)
	if errorValue != nil {
		return signInClient{}, errorValue
	}
	kept, errorValue := service.secrets.OpenBoundTo(ctx, theCompanysOwn(requesterEmail), secretBinding{Kind: externalplugin.ClientBindingKind, Target: bindingTarget})
	if errors.Is(errorValue, errSecretNotKept) {
		return signInClient{}, fmt.Errorf("%w: %s", errClientMissing, bindingTarget)
	}
	if errorValue != nil {
		return signInClient{}, fmt.Errorf("opening the company's client for %s: %w", bindingTarget, errorValue)
	}
	client, errorValue := externalplugin.ClientHeldIn(kept.readableFields, kept.withheldFields)
	if errorValue != nil {
		return signInClient{}, fmt.Errorf("reading the company's secret bound to %s: %w", bindingTarget, errorValue)
	}
	return service.askingTheProvider(authorization, client), nil
}

func (service Service) askingTheProvider(authorization installedServerAuthorization, client externalplugin.OAuthClient) signInClient {
	return signInClient{
		OAuthClient:        client,
		tokenEndpoint:      authorization.TokenEndpoint,
		revocationEndpoint: authorization.RevocationEndpoint,
		httpClient:         service.pluginHTTPClient(),
	}
}

func (service Service) clientSharedWithTheCompany(ctx context.Context, authorization installedServerAuthorization) (signInClient, error) {
	clientID, errorValue := service.sharedClientIDFor(ctx, authorization.TokenEndpoint)
	if errorValue != nil {
		return signInClient{}, errorValue
	}
	appURL := companyAppURL(service.Configuration)
	return signInClient{
		OAuthClient:        externalplugin.OAuthClient{ID: clientID},
		tokenEndpoint:      appURL + sharedClientTokenPath,
		revocationEndpoint: appURL + sharedClientRevocationPath,
		httpClient:         service.companyAppHTTPClient(),
	}, nil
}

func (service Service) companyAppHTTPClient() *http.Client {
	client := *service.pluginHTTPClient()
	client.Transport = fromTheSameOrigin{carriedBy: client.Transport}
	return servicetoken.Client(&client, service.Configuration.HostSessionPath, companyAppURL(service.Configuration))
}

type fromTheSameOrigin struct {
	carriedBy http.RoundTripper
}

func (transport fromTheSameOrigin) RoundTrip(request *http.Request) (*http.Response, error) {
	carriedBy := transport.carriedBy
	if carriedBy == nil {
		carriedBy = http.DefaultTransport
	}
	named := request.Clone(request.Context())
	// SvelteKit's csrf.checkOrigin answers 403 to a form posted without the app's own Origin.
	named.Header.Set("Origin", request.URL.Scheme+"://"+request.URL.Host)
	return carriedBy.RoundTrip(named)
}

func (service Service) sharedClientIDFor(ctx context.Context, tokenEndpoint string) (string, error) {
	shared, errorValue := service.sharedClients(ctx)
	if errorValue != nil {
		return "", errorValue
	}
	for _, client := range shared {
		if client.TokenEndpoint == tokenEndpoint {
			return client.ClientID, nil
		}
	}
	return "", fmt.Errorf("%w: %s", errClientMissing, hostOf(tokenEndpoint))
}

func (service Service) sharedClients(ctx context.Context) ([]sharedClient, error) {
	request, errorValue := companyAppRequest(ctx, service.Configuration, http.MethodGet, sharedClientsPath, nil)
	if errorValue != nil {
		return nil, errorValue
	}
	response, errorValue := service.pluginHTTPClient().Do(request)
	if errorValue != nil {
		return nil, fmt.Errorf("asking the company app which OAuth clients it shares: %w", errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		refusal, _ := io.ReadAll(io.LimitReader(response.Body, maximumRefusedSharedClientsBytes))
		return nil, fmt.Errorf("the company app answered %s for the OAuth clients it shares: %s", response.Status, strings.TrimSpace(string(refusal)))
	}
	var answer sharedClientsAnswer
	if errorValue := json.NewDecoder(response.Body).Decode(&answer); errorValue != nil {
		return nil, fmt.Errorf("the OAuth clients the company app shares could not be read: %w", errorValue)
	}
	return answer.Clients, nil
}
