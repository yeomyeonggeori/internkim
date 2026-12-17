package box

import (
	"bytes"
	"errors"
	"testing"
)

func TestEveryBoxOfACompanyDerivesOneConsentProofSeedPerHandoff(t *testing.T) {
	holder := freshTestIdentity(t)
	holding, errorValue := KeyringFor(holder, t.TempDir(), sampleCompanyID, holder.EncryptionPublicKey(), nil)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	followingDirectory := t.TempDir()
	if errorValue := storeCompanyKey(followingDirectory, sampleCompanyID, holder.encryptionKey); errorValue != nil {
		t.Fatal(errorValue)
	}
	following, errorValue := LoadKeyring(freshTestIdentity(t), followingDirectory, sampleCompanyID)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	stranger := freshTestIdentity(t)
	anotherCompany, errorValue := KeyringFor(stranger, t.TempDir(), sampleCompanyID, stranger.EncryptionPublicKey(), nil)
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	seed := consentProofSeedOf(t, holding, "handoff-1")

	if len(seed) != consentProofSeedByteLength || !bytes.Equal(seed, consentProofSeedOf(t, following, "handoff-1")) {
		t.Fatalf("the holder and a following box derived different seeds for one handoff")
	}
	if bytes.Equal(seed, consentProofSeedOf(t, holding, "handoff-2")) || bytes.Equal(seed, consentProofSeedOf(t, anotherCompany, "handoff-1")) {
		t.Fatal("another handoff or another company's key derived the same seed")
	}
	if _, errorValue := (Keyring{Identity: holder}).ConsentProofSeed("handoff-1"); !errors.Is(errorValue, ErrCompanyKeyNotHeld) {
		t.Fatalf("a box without the company key derived a seed: %v", errorValue)
	}
}

func consentProofSeedOf(t *testing.T, keyring Keyring, handoffID string) []byte {
	t.Helper()
	seed, errorValue := keyring.ConsentProofSeed(handoffID)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return seed
}
