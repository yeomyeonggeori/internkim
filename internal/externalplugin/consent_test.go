package externalplugin

import (
	"context"
	"reflect"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
)

const consentTestRedirect = "https://intern.example.com/oauth/callback"

func consentAt(t *testing.T, provider *externalplugintest.Provider, client OAuthClient, proofKey ProofKey) string {
	t.Helper()
	address, errorValue := AuthorizationAddress(ConsentRequest{
		AuthorizationEndpoint: provider.Server.URL + externalplugintest.AuthorizationPath,
		ClientID:              client.ID,
		RedirectURI:           consentTestRedirect,
		Scopes:                []string{"scripted.read", "scripted.write"},
		Parameters:            map[string]string{"access_type": "offline", "prompt": "consent"},
		State:                 "handoff-1",
		Challenge:             proofKey.Challenge,
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	code, consent := provider.Consent(t, address)
	if consent.State != "handoff-1" || consent.Scope != "scripted.read scripted.write" || consent.Parameters.Get("access_type") != "offline" || consent.Parameters.Get("prompt") != "consent" {
		t.Fatalf("the person consented to %+v", consent)
	}
	return code
}

func TestACodeIsExchangedForARefreshTokenOnlyWithTheVerifierItWasAskedFor(t *testing.T) {
	provider := externalplugintest.StartProvider(t, externalplugintest.ProviderScript{IsProtected: true})
	client := OAuthClient{ID: externalplugintest.ScriptedClientID, Secret: externalplugintest.ScriptedClientSecret}
	proofKey := ProofKeyFrom([]byte("a sample seed of thirty-two byte"))
	tokenEndpoint := provider.Server.URL + externalplugintest.TokenPath

	stolen := consentAt(t, provider, client, proofKey)
	if _, errorValue := ExchangeCode(context.Background(), provider.Server.Client(), tokenEndpoint, client, stolen, "another-verifier", consentTestRedirect); errorValue == nil || !strings.Contains(errorValue.Error(), "invalid_grant") {
		t.Fatalf("a code was exchanged without its verifier: %v", errorValue)
	}

	code := consentAt(t, provider, client, proofKey)
	refreshToken, errorValue := ExchangeCode(context.Background(), provider.Server.Client(), tokenEndpoint, client, code, proofKey.Verifier, consentTestRedirect)
	if errorValue != nil || refreshToken != externalplugintest.ScriptedRefreshToken {
		t.Fatalf("exchanged %q: %v", refreshToken, errorValue)
	}
}

func TestAPublicClientNamesItselfInTheFormAndRevokesWithoutASecret(t *testing.T) {
	provider := externalplugintest.StartProvider(t, externalplugintest.ProviderScript{IsProtected: true, IsClientMetadataDocumentSupported: true})
	client := OAuthClient{ID: "https://intern.example.com/oauth/client.json"}
	proofKey := ProofKeyFrom([]byte("a sample seed of thirty-two byte"))
	code := consentAt(t, provider, client, proofKey)

	refreshToken, errorValue := ExchangeCode(context.Background(), provider.Server.Client(), provider.Server.URL+externalplugintest.TokenPath, client, code, proofKey.Verifier, consentTestRedirect)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := RevokeToken(context.Background(), provider.Server.Client(), provider.Server.URL+externalplugintest.RevocationPath, client, refreshToken); errorValue != nil {
		t.Fatal(errorValue)
	}
	if revocations := provider.Revocations(); !reflect.DeepEqual(revocations, []externalplugintest.Revocation{{ClientID: client.ID, Token: refreshToken}}) {
		t.Fatalf("revoked %+v", revocations)
	}
}

func TestAPluginCannotSetAParameterTheConsentItselfCarries(t *testing.T) {
	_, errorValue := AuthorizationAddress(ConsentRequest{
		AuthorizationEndpoint: "https://accounts.example.com/authorize",
		ClientID:              "client",
		Parameters:            map[string]string{"redirect_uri": "https://elsewhere.example.com/"},
	})
	if errorValue == nil || !strings.Contains(errorValue.Error(), "redirect_uri") {
		t.Fatalf("error = %v", errorValue)
	}
}

func TestTheChallengeIsTheVerifiersSHA256InUnpaddedBase64URL(t *testing.T) {
	// RFC 7636 appendix B
	if challenge := ChallengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"); challenge != "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM" {
		t.Fatalf("challenge = %s", challenge)
	}
}
