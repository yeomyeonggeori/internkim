package box

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

type sealedSecretValue struct {
	Value  string       `json:"value"`
	Sealed SealedSecret `json:"sealed"`
}

type secretSealingVector struct {
	BoxSecretKey string `json:"boxSecretKey"`
	CompanyID    string `json:"companyID"`
	MemberID     string `json:"memberID"`
	Name         string `json:"name"`
	Field        string `json:"field"`
	Binding      struct {
		Kind   string `json:"kind"`
		Target string `json:"target"`
	} `json:"binding"`
	Requester sealedSecretValue `json:"requester"`
	Company   sealedSecretValue `json:"company"`
}

func readSecretSealingVector(t *testing.T) secretSealingVector {
	t.Helper()
	document, errorValue := os.ReadFile(filepath.Join("testdata", "sealed-secret.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var vector secretSealingVector
	if errorValue := json.Unmarshal(document, &vector); errorValue != nil {
		t.Fatal(errorValue)
	}
	return vector
}

func (vector secretSealingVector) placeOwnedBy(ownerID string) SecretPlace {
	return SecretPlace{CompanyID: vector.CompanyID, OwnerID: ownerID, Name: vector.Name, BindingKind: vector.Binding.Kind, BindingTarget: vector.Binding.Target}
}

func TestBoxOpensTheSecretTheWebAppSealedForAMemberAndForTheCompany(t *testing.T) {
	vector := readSecretSealingVector(t)
	identity := identityWithEncryptionSeed(t, vector.BoxSecretKey)
	sealedFor := map[string]sealedSecretValue{vector.MemberID: vector.Requester, vector.CompanyID: vector.Company}

	for ownerID, sealed := range sealedFor {
		opened, errorValue := identity.OpenSecret(sealed.Sealed, SecretPurpose(vector.placeOwnedBy(ownerID), vector.Field))
		if errorValue != nil {
			t.Fatalf("the secret owned by %s: %v", ownerID, errorValue)
		}
		if opened != sealed.Value {
			t.Fatalf("opened %q, sealed %q", opened, sealed.Value)
		}
	}
}

func TestTheSecretTheWebAppSealedOpensForNoOtherOwnerNameFieldOrBinding(t *testing.T) {
	vector := readSecretSealingVector(t)
	identity := identityWithEncryptionSeed(t, vector.BoxSecretKey)
	owned := vector.placeOwnedBy(vector.MemberID)
	renamed, rebound, retargeted := owned, owned, owned
	renamed.Name = "another-service"
	rebound.BindingKind = "origin"
	retargeted.BindingTarget = "api.example.net:443"
	elsewhere := map[string]SealPurpose{
		"the company":   SecretPurpose(vector.placeOwnedBy(vector.CompanyID), vector.Field),
		"another name":  SecretPurpose(renamed, vector.Field),
		"another field": SecretPurpose(owned, "아이디"),
		"another kind":  SecretPurpose(rebound, vector.Field),
		"another place": SecretPurpose(retargeted, vector.Field),
	}

	for asked, purpose := range elsewhere {
		if _, errorValue := identity.OpenSecret(vector.Requester.Sealed, purpose); errorValue == nil {
			t.Fatalf("a member's secret opened for %s", asked)
		}
	}
}
