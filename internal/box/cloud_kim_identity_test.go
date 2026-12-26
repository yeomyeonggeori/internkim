package box

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestABoxHandedItsIdentityByCloudKimHoldsTheKeysThatWereClaimed(t *testing.T) {
	document, errorValue := os.ReadFile(filepath.Join("..", "..", "workers", "cloud-kim", "src", "box-identity-fixture.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var fixture struct {
		Document string `json:"document"`
		Identity struct {
			PublicKeys struct {
				PublicKey     string `json:"publicKey"`
				EncryptionKey string `json:"encryptionKey"`
			} `json:"publicKeys"`
		} `json:"identity"`
	}
	if errorValue := json.Unmarshal(document, &fixture); errorValue != nil {
		t.Fatal(errorValue)
	}
	identityPath := filepath.Join(t.TempDir(), "identity.json")
	if errorValue := os.WriteFile(identityPath, []byte(fixture.Document), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}

	identity, errorValue := LoadOrCreateIdentity(identityPath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	claimed := fixture.Identity.PublicKeys
	if identity.PublicKey() != claimed.PublicKey || identity.EncryptionPublicKey() != claimed.EncryptionKey {
		t.Fatalf("the box answers as %s and %s, and %s and %s were claimed", identity.PublicKey(), identity.EncryptionPublicKey(), claimed.PublicKey, claimed.EncryptionKey)
	}
}
