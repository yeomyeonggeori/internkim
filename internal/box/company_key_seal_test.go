package box

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type companyKeyFixture struct {
	CompanyKey   string       `json:"companyKey"`
	SealingKey   string       `json:"sealingKey"`
	BoxSecretKey string       `json:"boxSecretKey"`
	CompanyID    string       `json:"companyID"`
	Sealed       SealedSecret `json:"sealed"`
}

func readCompanyKeyFixture(t *testing.T) companyKeyFixture {
	t.Helper()
	document, errorValue := os.ReadFile(filepath.Join("testdata", "sealed-company-key.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var fixture companyKeyFixture
	if errorValue := json.Unmarshal(document, &fixture); errorValue != nil {
		t.Fatal(errorValue)
	}
	return fixture
}

func TestABoxTakesTheCompanyKeyAnAdministratorUnsealedForIt(t *testing.T) {
	fixture := readCompanyKeyFixture(t)
	identity := identityWithEncryptionSeed(t, fixture.BoxSecretKey)

	keyring, errorValue := KeyringFor(identity, t.TempDir(), fixture.CompanyID, fixture.SealingKey, &fixture.Sealed)

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !keyring.HoldsCompanyKey(fixture.SealingKey) {
		t.Fatal("the box does not hold the company key the browser sealed to it")
	}
}

func TestAServiceBoxSealsTheCompanyKeyToAnAdministratorsPasskey(t *testing.T) {
	passkeyKey, errorValue := ecdh.X25519().GenerateKey(rand.Reader)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	recipient := encodedKey(passkeyKey.PublicKey().Bytes())
	plane := &fakePlane{isClaimed: true, accessToken: "service.session.token", awaiting: []string{recipient}}
	daemon, places := daemonFor(t, plane, &installs{})
	own := identityOf(t, places)

	runSteps(t, daemon, 1)

	if len(plane.handedOn) != 1 || len(plane.handedOn[0]) != 1 || plane.handedOn[0][0].Recipient != recipient {
		t.Fatalf("handed on %+v", plane.handedOn)
	}
	opened, errorValue := openSecretWith(passkeyKey, plane.handedOn[0][0], CompanyKeyPurpose(sampleCompanyID, recipient))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !bytes.Equal([]byte(opened), own.encryptionKey.Bytes()) {
		t.Fatal("the passkey's seal does not hold the company key")
	}
}

func TestABoxNoOtherBoxCanHandTheKeyToWaitsForAnAdministratorAndThenTakesOver(t *testing.T) {
	companyKey := freshTestIdentity(t).encryptionKey
	sealingKey := encodedKey(companyKey.PublicKey().Bytes())
	plane := &fakePlane{isClaimed: true, accessToken: "fresh.session.token", sealingKey: sealingKey, awaitsAdmin: true, keepsBackups: true}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	tookOver := 0
	daemon.TakeOver = func(_ context.Context, session Session, keyring Keyring) error {
		tookOver++
		if !keyring.HoldsCompanyKey(session.SealingKey) {
			t.Fatal("took over without the company key")
		}
		return ErrTakeOverUnderway
	}
	said := logsOf(t, func() { runSteps(t, daemon, 1) })

	if !strings.Contains(said, "waiting for an admin to unseal") || tookOver != 0 || len(recorded.requests) != 0 {
		t.Fatalf("took over %d times, installed %d times, said %q", tookOver, len(recorded.requests), said)
	}

	recipient := identityOf(t, places).EncryptionPublicKey()
	unsealed, errorValue := SealSecretTo(recipient, companyKey.Bytes(), CompanyKeyPurpose(sampleCompanyID, recipient))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	plane.sealedCompanyKey = &unsealed
	runSteps(t, daemon, 1)

	if tookOver != 1 {
		t.Fatalf("took over %d times once an administrator unsealed the company key", tookOver)
	}
}

func logsOf(t *testing.T, run func()) string {
	t.Helper()
	var said bytes.Buffer
	log.SetOutput(&said)
	defer log.SetOutput(os.Stderr)
	run()
	return said.String()
}
