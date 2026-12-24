package capabilityd

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/box"
)

const (
	resolverTestCompanyID     = "00000000-0000-4000-8000-00000000000a"
	resolverTestHolder        = "sample@example.com"
	resolverTestColleague     = "colleague@example.com"
	resolverTestAdministrator = "administrator@example.com"
)

var resolverTestBinding = secretBinding{Kind: "host", Target: "oauth.example.com"}

type secretRecordStandIn struct {
	mutex         sync.Mutex
	memberIDs     map[string]string
	administrator string
	kept          map[string][]answeredSecret
	writes        []string
	misanswer     func(owner string, email string, kept secretsAnswer) secretsAnswer
}

func newSecretRecordStandIn() *secretRecordStandIn {
	return &secretRecordStandIn{
		memberIDs: map[string]string{
			resolverTestHolder:        "00000000-0000-4000-8000-0000000000b1",
			resolverTestColleague:     "00000000-0000-4000-8000-0000000000b2",
			resolverTestAdministrator: "00000000-0000-4000-8000-0000000000b3",
		},
		administrator: resolverTestAdministrator,
		kept:          map[string][]answeredSecret{},
	}
}

func (record *secretRecordStandIn) ownerIDOf(owner string, email string) string {
	if owner == companySecretOwner {
		return resolverTestCompanyID
	}
	return record.memberIDs[email]
}

func (record *secretRecordStandIn) refusalToKeep(owner string, email string) string {
	if owner == companySecretOwner && email != record.administrator {
		return "only an administrator may enter or delete the company's secrets"
	}
	return ""
}

func (record *secretRecordStandIn) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	record.mutex.Lock()
	defer record.mutex.Unlock()
	if request.URL.Path != keptSecretsPath || request.Header.Get("Authorization") != "Bearer host-session" {
		http.Error(writer, "not the host", http.StatusUnauthorized)
		return
	}
	if request.Method == http.MethodPut {
		record.keep(writer, request)
		return
	}
	query := request.URL.Query()
	ownerID := record.ownerIDOf(query.Get("owner"), query.Get("email"))
	answer := secretsAnswer{OwnerID: ownerID, Secrets: []answeredSecret{}, KeepRefusal: record.refusalToKeep(query.Get("owner"), query.Get("email"))}
	for _, secret := range record.kept[ownerID] {
		isNamed := query.Get("name") == "" || secret.Name == query.Get("name")
		isBound := query.Get("bindingKind") == "" || (secret.BindingKind == query.Get("bindingKind") && secret.BindingTarget == query.Get("bindingTarget"))
		if isNamed && isBound {
			answer.Secrets = append(answer.Secrets, secret)
		}
	}
	if record.misanswer != nil {
		answer = record.misanswer(query.Get("owner"), query.Get("email"), answer)
	}
	json.NewEncoder(writer).Encode(answer)
}

func (record *secretRecordStandIn) keep(writer http.ResponseWriter, request *http.Request) {
	var written secretWrite
	document, _ := io.ReadAll(request.Body)
	record.writes = append(record.writes, string(document))
	json.Unmarshal(document, &written)
	if refusal := record.refusalToKeep(written.Owner, written.Email); refusal != "" {
		http.Error(writer, refusal, http.StatusForbidden)
		return
	}
	ownerID := record.ownerIDOf(written.Owner, written.Email)
	secret := answeredSecret{Name: written.Name, BindingKind: written.BindingKind, BindingTarget: written.BindingTarget, PlainFields: written.PlainFields, SecretFields: written.SecretFields}
	others := []answeredSecret{}
	for _, kept := range record.kept[ownerID] {
		if kept.Name != written.Name {
			others = append(others, kept)
		}
	}
	record.kept[ownerID] = append(others, secret)
	json.NewEncoder(writer).Encode(secretsAnswer{OwnerID: ownerID, Secrets: []answeredSecret{secret}})
}

type secretResolverRig struct {
	record  *secretRecordStandIn
	secrets recordSecrets
}

func newSecretResolverRig(t *testing.T) secretResolverRig {
	t.Helper()
	directory := t.TempDir()
	identity, errorValue := box.LoadOrCreateIdentity(filepath.Join(directory, "identity.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	keyring, errorValue := box.KeyringFor(identity, directory, resolverTestCompanyID, identity.EncryptionPublicKey(), nil)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	sessionPath := filepath.Join(directory, "host-session")
	if errorValue := os.WriteFile(sessionPath, []byte("host-session\n"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	record := newSecretRecordStandIn()
	server := httptest.NewServer(record)
	t.Cleanup(server.Close)
	return secretResolverRig{
		record: record,
		secrets: recordSecrets{
			configuration: Configuration{CentralPlaneAppURL: server.URL, HostSessionPath: sessionPath},
			httpClient:    server.Client(),
			connected: func() (box.Connected, error) {
				return box.Connected{Keyring: keyring, CompanyID: resolverTestCompanyID}, nil
			},
		},
	}
}

func requesterOwning(email string) secretOwner {
	return secretOwner{requesterEmail: email}
}

func theCompanyAsAskedBy(email string) secretOwner {
	return secretOwner{requesterEmail: email, isTheCompany: true}
}

func (rig secretResolverRig) keepTheHoldersGrant(t *testing.T) {
	t.Helper()
	errorValue := rig.secrets.Keep(t.Context(), requesterOwning(resolverTestHolder), "calendar", resolverTestBinding,
		map[string]string{"account": "sample@example.com"},
		map[string]string{"refresh token": "sample-refresh-token"})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
}

func TestASecretKeptForARequesterIsSealedOnTheWayAndOpensForThem(t *testing.T) {
	rig := newSecretResolverRig(t)
	rig.keepTheHoldersGrant(t)

	opened, errorValue := rig.secrets.Open(t.Context(), requesterOwning(resolverTestHolder), "calendar", resolverTestBinding)

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if opened.readableFields["account"] != "sample@example.com" || opened.withheldFields["refresh token"] != "sample-refresh-token" {
		t.Fatalf("opened %v", opened)
	}
	if written := strings.Join(rig.record.writes, "\n"); strings.Contains(written, "sample-refresh-token") {
		t.Fatalf("the company app was sent the withheld value: %s", written)
	}
}

func TestARequestersSecretIsNotKeptForAnyoneElse(t *testing.T) {
	rig := newSecretResolverRig(t)
	rig.keepTheHoldersGrant(t)

	_, byAColleague := rig.secrets.Open(t.Context(), requesterOwning(resolverTestColleague), "calendar", resolverTestBinding)
	_, asTheCompanys := rig.secrets.OpenBoundTo(t.Context(), theCompanyAsAskedBy(resolverTestHolder), resolverTestBinding)

	if !errors.Is(byAColleague, errSecretNotKept) || !errors.Is(asTheCompanys, errSecretNotKept) {
		t.Fatalf("a colleague was answered %v and the company %v", byAColleague, asTheCompanys)
	}
}

func TestASecretIsNotOpenedForAPlaceItIsNotBoundTo(t *testing.T) {
	rig := newSecretResolverRig(t)
	rig.keepTheHoldersGrant(t)

	_, errorValue := rig.secrets.Open(t.Context(), requesterOwning(resolverTestHolder), "calendar", secretBinding{Kind: "host", Target: "oauth.example.net"})

	if errorValue == nil || errors.Is(errorValue, errSecretNotKept) {
		t.Fatalf("a secret bound elsewhere answered %v", errorValue)
	}
}

func TestTheCompanysSecretIsKeptByAnAdministratorAndFoundByWhereItIsBound(t *testing.T) {
	rig := newSecretResolverRig(t)
	client := map[string]string{"client ID": "sample-client"}
	withheld := map[string]string{"client secret": "sample-client-secret"}

	byAMember := rig.secrets.Keep(t.Context(), theCompanyAsAskedBy(resolverTestHolder), "oauth.example.com", resolverTestBinding, client, withheld)
	byAnAdministrator := rig.secrets.Keep(t.Context(), theCompanyAsAskedBy(resolverTestAdministrator), "oauth.example.com", resolverTestBinding, client, withheld)
	opened, errorValue := rig.secrets.OpenBoundTo(t.Context(), theCompanyAsAskedBy(resolverTestHolder), resolverTestBinding)

	if byAMember == nil || byAnAdministrator != nil {
		t.Fatalf("kept by a member: %v, by an administrator: %v", byAMember, byAnAdministrator)
	}
	if errorValue != nil || !reflect.DeepEqual(opened, openedSecret{readableFields: client, withheldFields: withheld}) {
		t.Fatalf("opened %v, %v", opened, errorValue)
	}
}

func TestTwoSecretsBoundToOnePlaceAreNotChosenBetween(t *testing.T) {
	rig := newSecretResolverRig(t)
	for _, name := range []string{"first client", "second client"} {
		if errorValue := rig.secrets.Keep(t.Context(), theCompanyAsAskedBy(resolverTestAdministrator), name, resolverTestBinding, map[string]string{}, map[string]string{"client secret": name}); errorValue != nil {
			t.Fatal(errorValue)
		}
	}

	_, errorValue := rig.secrets.OpenBoundTo(t.Context(), theCompanyAsAskedBy(resolverTestHolder), resolverTestBinding)

	if errorValue == nil || errors.Is(errorValue, errSecretNotKept) {
		t.Fatalf("two secrets bound to one place answered %v", errorValue)
	}
}

func TestASecretTheCompanyAppAnswersForTheWrongOwnerIsNotOpened(t *testing.T) {
	rig := newSecretResolverRig(t)
	if errorValue := rig.secrets.Keep(t.Context(), theCompanyAsAskedBy(resolverTestAdministrator), "calendar", resolverTestBinding, map[string]string{}, map[string]string{"client secret": "sample-client-secret"}); errorValue != nil {
		t.Fatal(errorValue)
	}
	companys := rig.record.kept[resolverTestCompanyID]
	answers := map[string]func(string, string, secretsAnswer) secretsAnswer{
		"naming the company": func(string, string, secretsAnswer) secretsAnswer {
			return secretsAnswer{OwnerID: resolverTestCompanyID, Secrets: companys}
		},
		"naming the requester": func(_ string, email string, _ secretsAnswer) secretsAnswer {
			return secretsAnswer{OwnerID: rig.record.memberIDs[email], Secrets: companys}
		},
	}

	for answered, misanswer := range answers {
		rig.record.misanswer = misanswer
		fields, errorValue := rig.secrets.Open(t.Context(), requesterOwning(resolverTestHolder), "calendar", resolverTestBinding)
		if errorValue == nil {
			t.Fatalf("the company's secret, answered %s, opened as the requester's own: %v", answered, fields)
		}
	}
}
