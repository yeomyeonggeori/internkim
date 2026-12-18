package externalplugin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
)

func TestToolsAreListedFromAServerAnsweringInJSONOrInAnEventStream(t *testing.T) {
	for _, isEventStream := range []bool{false, true} {
		provider := externalplugintest.StartProvider(t, externalplugintest.ProviderScript{ToolList: externalplugintest.CalendarToolList, AnswersInEventStream: isEventStream})
		tools, errorValue := ListTools(context.Background(), provider.Server.Client(), provider.ServerURL())
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		names := []string{}
		for _, tool := range tools {
			names = append(names, tool.Name)
		}
		if !reflect.DeepEqual(names, []string{"list_events", "list_calendars", "create_event"}) {
			t.Fatalf("event stream %v listed %v", isEventStream, names)
		}
	}
}

func TestAServerThatListsOnlyToASignedInCallerSaysSo(t *testing.T) {
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		response.WriteHeader(http.StatusUnauthorized)
	}))
	defer server.Close()
	_, errorValue := ListTools(context.Background(), server.Client(), server.URL+"/mcp")
	if errorValue == nil || !strings.Contains(errorValue.Error(), "only to a signed-in caller") {
		t.Fatalf("error = %v", errorValue)
	}
}

func TestAuthorizationIsDiscoveredFromTheServersOwnMetadata(t *testing.T) {
	provider := externalplugintest.StartProvider(t, externalplugintest.ProviderScript{IsProtected: true, HasRegistration: true})
	authorization, isProtected, errorValue := DiscoverAuthorization(context.Background(), provider.Server.Client(), provider.ServerURL())
	if errorValue != nil || !isProtected {
		t.Fatalf("protected %v, error %v", isProtected, errorValue)
	}
	expected := Authorization{
		Issuer:                provider.Server.URL,
		AuthorizationEndpoint: provider.Server.URL + "/authorize",
		TokenEndpoint:         provider.Server.URL + "/token",
		RevocationEndpoint:    provider.Server.URL + "/revoke",
		RegistrationEndpoint:  provider.Server.URL + externalplugintest.RegistrationPath,
		ScopesSupported:       []string{"scripted.read", "scripted.write", "scripted.everything"},
	}
	if !reflect.DeepEqual(authorization, expected) {
		t.Fatalf("authorization = %+v, want %+v", authorization, expected)
	}
}

func TestAnIssuerNamedWithATrailingSlashIsTheIssuerItsMetadataStates(t *testing.T) {
	provider := externalplugintest.StartProvider(t, externalplugintest.ProviderScript{
		IsProtected:              true,
		IssuerInResourceMetadata: func(issuer string) string { return issuer + "/" },
	})
	authorization, isProtected, errorValue := DiscoverAuthorization(context.Background(), provider.Server.Client(), provider.ServerURL())
	if errorValue != nil || !isProtected {
		t.Fatalf("protected %v, error %v", isProtected, errorValue)
	}
	if authorization.Issuer != provider.Server.URL {
		t.Fatalf("issuer = %q, want the one the metadata states, %q", authorization.Issuer, provider.Server.URL)
	}
}

func TestMetadataStatingAnotherIssuerIsRefused(t *testing.T) {
	statedIssuers := map[string]func(issuer string) string{
		"another host": func(issuer string) string { return strings.Replace(issuer, "127.0.0.1", "localhost", 1) },
		"another path": func(issuer string) string { return issuer + "/tenant" },
		"http":         func(issuer string) string { return strings.Replace(issuer, "https://", "http://", 1) },
	}
	for name, statedIssuer := range statedIssuers {
		provider := externalplugintest.StartProvider(t, externalplugintest.ProviderScript{
			IsProtected:              true,
			IssuerInResourceMetadata: func(issuer string) string { return issuer + "/" },
			IssuerInServerMetadata:   statedIssuer,
		})
		_, _, errorValue := DiscoverAuthorization(context.Background(), provider.Server.Client(), provider.ServerURL())
		if errorValue == nil || !strings.Contains(errorValue.Error(), "RFC 8414 section 3.3") {
			t.Fatalf("%s: error = %v", name, errorValue)
		}
	}
}

func TestIssuersCompareAsEquivalentAddresses(t *testing.T) {
	cases := []struct {
		first  string
		second string
		isSame bool
	}{
		{"https://accounts.google.com/", "https://accounts.google.com", true},
		{"HTTPS://Accounts.Google.com:443", "https://accounts.google.com/", true},
		{"https://accounts.example.com/tenant", "https://accounts.example.com/tenant", true},
		{"https://accounts.example.com/tenant/", "https://accounts.example.com/tenant", false},
		{"https://accounts.example.com/tenant", "https://accounts.example.com/Tenant", false},
		{"https://accounts.example.com:8443", "https://accounts.example.com", false},
		{"http://accounts.example.com", "https://accounts.example.com", false},
		{"https://accounts.example.com?tenant=1", "https://accounts.example.com?tenant=1", false},
		{"https://accounts.example.com#tenant", "https://accounts.example.com#tenant", false},
		{"https://accounts.example.com", "https://login.example.com", false},
	}
	for _, testCase := range cases {
		if isSameIssuer(testCase.first, testCase.second) != testCase.isSame {
			t.Errorf("isSameIssuer(%q, %q) = %v", testCase.first, testCase.second, !testCase.isSame)
		}
	}
}

func TestAServerWithoutProtectedResourceMetadataAsksNoOneToSignIn(t *testing.T) {
	provider := externalplugintest.StartProvider(t, externalplugintest.ProviderScript{})
	_, isProtected, errorValue := DiscoverAuthorization(context.Background(), provider.Server.Client(), provider.ServerURL())
	if errorValue != nil || isProtected {
		t.Fatalf("protected %v, error %v", isProtected, errorValue)
	}
}

func TestMetadataNamingAnotherResourceIsRefused(t *testing.T) {
	server := httptest.NewTLSServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		json.NewEncoder(response).Encode(map[string]any{"resource": "https://elsewhere.example.com/mcp", "authorization_servers": []string{"https://accounts.example.com"}})
	}))
	defer server.Close()
	_, _, errorValue := DiscoverAuthorization(context.Background(), server.Client(), server.URL+"/mcp")
	if errorValue == nil || !strings.Contains(errorValue.Error(), "RFC 9728 section 3.3") {
		t.Fatalf("error = %v", errorValue)
	}
}

func TestOfferingAServerTakesThePluginsScopesOverEveryScopeItsMetadataLists(t *testing.T) {
	provider := externalplugintest.StartProvider(t, externalplugintest.ProviderScript{ToolList: externalplugintest.CalendarToolList, IsProtected: true})
	server := Server{Name: "googlecalendar", URL: provider.ServerURL(), OAuth: ServerOAuth{Scopes: []string{"scripted.read"}}}
	offered, errorValue := Offer(context.Background(), provider.Server.Client(), []Server{server, {Name: "everything", URL: provider.ServerURL()}})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !reflect.DeepEqual(offered[0].Scopes, []string{"scripted.read"}) || len(offered[1].Scopes) != 3 {
		t.Fatalf("scopes = %v and %v", offered[0].Scopes, offered[1].Scopes)
	}
}

func TestARegisteredClientAsksToBeSentBackToTheCallbackPage(t *testing.T) {
	provider := externalplugintest.StartProvider(t, externalplugintest.ProviderScript{IsProtected: true, HasRegistration: true})
	client, errorValue := RegisterClient(context.Background(), provider.Server.Client(), provider.Server.URL+externalplugintest.RegistrationPath, "https://intern.example.com")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if client.ID != externalplugintest.ScriptedClientID || client.Secret == "" {
		t.Fatalf("client = %+v", client)
	}
	registration := provider.Registrations()[0]
	if !reflect.DeepEqual(registration["redirect_uris"], []any{"https://intern.example.com/oauth/callback"}) {
		t.Fatalf("registration = %v", registration)
	}
}

func TestTheClientIsBoundToTheBareTokenEndpointHost(t *testing.T) {
	host, errorValue := ClientBindingTarget("https://oauth2.example.com:8443/token")
	if errorValue != nil || host != "oauth2.example.com" {
		t.Fatalf("host = %q, error = %v", host, errorValue)
	}
}
