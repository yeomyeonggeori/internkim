package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
)

const (
	keptSecretsPath           = "/api/agent/secret"
	keptSecretsTimeout        = 30 * time.Second
	maximumRefusedSecretBytes = 4 << 10
	requesterSecretOwner      = "requester"
	companySecretOwner        = "company"
)

type recordSecrets struct {
	configuration Configuration
	httpClient    *http.Client
	connected     func() (box.Connected, error)
}

type secretsAnswer struct {
	OwnerID     string           `json:"ownerID"`
	Secrets     []answeredSecret `json:"secrets"`
	KeepRefusal string           `json:"keepRefusal,omitempty"`
}

type answeredSecret struct {
	Name          string              `json:"name"`
	BindingKind   string              `json:"bindingKind"`
	BindingTarget string              `json:"bindingTarget"`
	PlainFields   []plainSecretField  `json:"plainFields"`
	SecretFields  []sealedSecretField `json:"secretFields"`
}

type openedSecret struct {
	readableFields map[string]string
	withheldFields map[string]string
}

type plainSecretField struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

type sealedSecretField struct {
	Label  string           `json:"label"`
	Sealed box.SealedSecret `json:"sealed"`
}

type secretWrite struct {
	Email         string              `json:"email"`
	Owner         string              `json:"owner"`
	Name          string              `json:"name"`
	BindingKind   string              `json:"bindingKind"`
	BindingTarget string              `json:"bindingTarget"`
	PlainFields   []plainSecretField  `json:"plainFields"`
	SecretFields  []sealedSecretField `json:"secretFields"`
}

func secretKeeperOf(configuration Configuration) secretKeeper {
	if strings.TrimSpace(configuration.CentralPlaneAppURL) == "" {
		return nil
	}
	return recordSecrets{
		configuration: configuration,
		httpClient:    &http.Client{Timeout: keptSecretsTimeout},
		connected:     func() (box.Connected, error) { return box.LoadConnected(configuration.BoxStatePath) },
	}
}

func companyKeyringOf(configuration Configuration) func() (box.Keyring, error) {
	return func() (box.Keyring, error) {
		connected, errorValue := box.LoadConnected(configuration.BoxStatePath)
		return connected.Keyring, errorValue
	}
}

func (secrets recordSecrets) Open(ctx context.Context, owner secretOwner, name string, binding secretBinding) (openedSecret, error) {
	kept, errorValue := secrets.read(ctx, owner, url.Values{"name": {name}})
	if errorValue != nil {
		return openedSecret{}, errorValue
	}
	if len(kept.Secrets) == 0 {
		return openedSecret{}, errSecretNotKept
	}
	secret := kept.Secrets[0]
	if secret.binding() != binding {
		return openedSecret{}, fmt.Errorf("the secret %s is bound to the %s %s, so it is not opened for the %s %s", name, secret.BindingKind, secret.BindingTarget, binding.Kind, binding.Target)
	}
	return secrets.opened(owner, kept.OwnerID, secret)
}

func (secrets recordSecrets) OpenBoundTo(ctx context.Context, owner secretOwner, binding secretBinding) (openedSecret, error) {
	kept, errorValue := secrets.read(ctx, owner, url.Values{"bindingKind": {binding.Kind}, "bindingTarget": {binding.Target}})
	if errorValue != nil {
		return openedSecret{}, errorValue
	}
	if len(kept.Secrets) == 0 {
		return openedSecret{}, errSecretNotKept
	}
	if len(kept.Secrets) > 1 {
		return openedSecret{}, fmt.Errorf("%d secrets are bound to the %s %s (%s), so none is chosen", len(kept.Secrets), binding.Kind, binding.Target, strings.Join(namesOf(kept.Secrets), ", "))
	}
	if kept.Secrets[0].binding() != binding {
		return openedSecret{}, fmt.Errorf("asked for a secret bound to the %s %s, the company app answered one bound to the %s %s", binding.Kind, binding.Target, kept.Secrets[0].BindingKind, kept.Secrets[0].BindingTarget)
	}
	return secrets.opened(owner, kept.OwnerID, kept.Secrets[0])
}

func (secrets recordSecrets) Keep(ctx context.Context, owner secretOwner, name string, binding secretBinding, plainFields map[string]string, secretFields map[string]string) error {
	connected, errorValue := secrets.connected()
	if errorValue != nil {
		return fmt.Errorf("a secret is sealed to the company key this box holds: %w", errorValue)
	}
	kept, errorValue := secrets.read(ctx, owner, url.Values{"name": {name}})
	if errorValue != nil {
		return errorValue
	}
	ownerID, errorValue := ownerIDOf(owner, kept.OwnerID, connected.CompanyID)
	if errorValue != nil {
		return errorValue
	}
	place := box.SecretPlace{CompanyID: connected.CompanyID, OwnerID: ownerID, Name: name, BindingKind: binding.Kind, BindingTarget: binding.Target}
	sealed, errorValue := sealedFieldsOf(connected.Keyring, place, secretFields)
	if errorValue != nil {
		return errorValue
	}
	return secrets.write(ctx, secretWrite{
		Email:         owner.requesterEmail,
		Owner:         ownerNameOf(owner),
		Name:          name,
		BindingKind:   binding.Kind,
		BindingTarget: binding.Target,
		PlainFields:   plainFieldsOf(plainFields),
		SecretFields:  sealed,
	})
}

func (secrets recordSecrets) RefusalToKeep(ctx context.Context, owner secretOwner, name string) (string, error) {
	kept, errorValue := secrets.read(ctx, owner, url.Values{"name": {name}})
	return kept.KeepRefusal, errorValue
}

func (secrets recordSecrets) opened(owner secretOwner, answeredOwnerID string, secret answeredSecret) (openedSecret, error) {
	connected, errorValue := secrets.connected()
	if errorValue != nil {
		return openedSecret{}, fmt.Errorf("the secret %s is sealed to the company key this box holds: %w", secret.Name, errorValue)
	}
	ownerID, errorValue := ownerIDOf(owner, answeredOwnerID, connected.CompanyID)
	if errorValue != nil {
		return openedSecret{}, errorValue
	}
	place := box.SecretPlace{CompanyID: connected.CompanyID, OwnerID: ownerID, Name: secret.Name, BindingKind: secret.BindingKind, BindingTarget: secret.BindingTarget}
	opened := openedSecret{readableFields: map[string]string{}, withheldFields: map[string]string{}}
	for _, field := range secret.PlainFields {
		opened.readableFields[field.Label] = field.Value
	}
	for _, field := range secret.SecretFields {
		value, errorValue := connected.Keyring.OpenSecret(field.Sealed, box.SecretPurpose(place, field.Label))
		if errorValue != nil {
			return openedSecret{}, fmt.Errorf("the %s of the secret %s: %w", field.Label, secret.Name, errorValue)
		}
		opened.withheldFields[field.Label] = value
	}
	return opened, nil
}

func ownerIDOf(owner secretOwner, answeredOwnerID string, companyID string) (string, error) {
	if owner.isTheCompany {
		if answeredOwnerID != companyID {
			return "", fmt.Errorf("asked for a secret of the company %s, the company app answered one of %s", companyID, answeredOwnerID)
		}
		return companyID, nil
	}
	if answeredOwnerID == "" || answeredOwnerID == companyID {
		return "", fmt.Errorf("asked for a secret of %s's own, the company app answered one of %q", owner.requesterEmail, answeredOwnerID)
	}
	return answeredOwnerID, nil
}

func sealedFieldsOf(keyring box.Keyring, place box.SecretPlace, secretFields map[string]string) ([]sealedSecretField, error) {
	sealingKey, isHeld := keyring.SealingKey()
	if !isHeld {
		return nil, box.ErrCompanyKeyNotHeld
	}
	sealed := make([]sealedSecretField, 0, len(secretFields))
	for _, label := range slices.Sorted(maps.Keys(secretFields)) {
		value, errorValue := box.SealSecretTo(sealingKey, []byte(secretFields[label]), box.SecretPurpose(place, label))
		if errorValue != nil {
			return nil, fmt.Errorf("sealing the %s of the secret %s: %w", label, place.Name, errorValue)
		}
		sealed = append(sealed, sealedSecretField{Label: label, Sealed: value})
	}
	return sealed, nil
}

func plainFieldsOf(plainFields map[string]string) []plainSecretField {
	fields := make([]plainSecretField, 0, len(plainFields))
	for _, label := range slices.Sorted(maps.Keys(plainFields)) {
		fields = append(fields, plainSecretField{Label: label, Value: plainFields[label]})
	}
	return fields
}

func (secrets recordSecrets) read(ctx context.Context, owner secretOwner, query url.Values) (secretsAnswer, error) {
	query.Set("email", owner.requesterEmail)
	query.Set("owner", ownerNameOf(owner))
	request, errorValue := companyAppRequest(ctx, secrets.configuration, http.MethodGet, keptSecretsPath+"?"+query.Encode(), nil)
	if errorValue != nil {
		return secretsAnswer{}, errorValue
	}
	var kept secretsAnswer
	return kept, secrets.answered(request, &kept)
}

func (secrets recordSecrets) write(ctx context.Context, written secretWrite) error {
	document, errorValue := json.Marshal(written)
	if errorValue != nil {
		return errorValue
	}
	request, errorValue := companyAppRequest(ctx, secrets.configuration, http.MethodPut, keptSecretsPath, bytes.NewReader(document))
	if errorValue != nil {
		return errorValue
	}
	request.Header.Set("Content-Type", "application/json")
	var kept secretsAnswer
	return secrets.answered(request, &kept)
}

func (secrets recordSecrets) answered(request *http.Request, answer *secretsAnswer) error {
	response, errorValue := secrets.httpClient.Do(request)
	if errorValue != nil {
		return fmt.Errorf("asking the company app for a secret: %w", errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		refusal, _ := io.ReadAll(io.LimitReader(response.Body, maximumRefusedSecretBytes))
		return fmt.Errorf("the company app answered %s for a secret: %s", response.Status, strings.TrimSpace(string(refusal)))
	}
	if errorValue := json.NewDecoder(response.Body).Decode(answer); errorValue != nil {
		return errors.Join(errors.New("the company app's answer for a secret could not be read"), errorValue)
	}
	return nil
}

func (secret answeredSecret) binding() secretBinding {
	return secretBinding{Kind: secret.BindingKind, Target: secret.BindingTarget}
}

func ownerNameOf(owner secretOwner) string {
	if owner.isTheCompany {
		return companySecretOwner
	}
	return requesterSecretOwner
}

func namesOf(secrets []answeredSecret) []string {
	names := make([]string, 0, len(secrets))
	for _, secret := range secrets {
		names = append(names, secret.Name)
	}
	return names
}
