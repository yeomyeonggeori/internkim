package box

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/companyhost"
)

type Configuration struct {
	SchemaVersion int                      `json:"schemaVersion"`
	AppURL        string                   `json:"appURL"`
	Company       companyhost.Company      `json:"company"`
	CentralPlane  companyhost.CentralPlane `json:"centralPlane"`
	GatewayURL    string                   `json:"gatewayURL"`
}

type HostSession struct {
	CompanyID   string `json:"companyID"`
	AccessToken string `json:"accessToken"`
	ExpiresAt   int64  `json:"expiresAt"`
}

type Session struct {
	Configuration         Configuration   `json:"configuration"`
	Session               HostSession     `json:"session"`
	HoldsTheCompany       bool            `json:"holdsTheCompany"`
	SealingKey            string          `json:"sealingKey"`
	SealedCompanyKey      *SealedSecret   `json:"sealedCompanyKey"`
	SealedModelKey        *SealedModelKey `json:"sealedModelKey"`
	AwaitingCompanyKey    []string        `json:"awaitingCompanyKey"`
	AwaitsAnAdministrator bool            `json:"awaitsAnAdministrator"`
	KeepsBackups          bool            `json:"keepsBackups"`
	Lease                 *Lease          `json:"lease"`
	TargetVersion         string          `json:"targetVersion"`

	askedAt time.Time
}

type BoxShortOfRelease struct {
	PublicKey      string `json:"publicKey"`
	HostName       string `json:"hostName"`
	PackageVersion string `json:"packageVersion"`
}

type Client struct {
	AppURL     string
	HTTPClient *http.Client
	Now        func() time.Time
}

type Announcement struct {
	IsClaimed   bool
	PairingCode *PairingCode
}

type LocalPage struct {
	HostName  string
	Addresses []string
}

type AnnouncementRequest struct {
	WantsPairingCode bool
	LocalPage        LocalPage
}

func (client Client) Announce(ctx context.Context, identity Identity, asked AnnouncementRequest) (Announcement, error) {
	announcement := map[string]any{
		"encryptionKey":    identity.EncryptionPublicKey(),
		"wantsPairingCode": asked.WantsPairingCode,
	}
	if asked.LocalPage.HostName != "" {
		announcement["hostName"] = asked.LocalPage.HostName
	}
	if len(asked.LocalPage.Addresses) > 0 {
		announcement["pairingPageAddresses"] = asked.LocalPage.Addresses
	}
	body, errorValue := json.Marshal(announcement)
	if errorValue != nil {
		return Announcement{}, errorValue
	}
	response, errorValue := client.post(ctx, identity, "/api/box/announce", body)
	if errorValue != nil {
		return Announcement{}, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return Announcement{}, refusalOf(response, "announcing this box")
	}
	var announced struct {
		IsClaimed            bool      `json:"isClaimed"`
		PairingCode          string    `json:"pairingCode"`
		PairingCodeExpiresAt time.Time `json:"pairingCodeExpiresAt"`
	}
	if errorValue := json.NewDecoder(response.Body).Decode(&announced); errorValue != nil {
		return Announcement{}, fmt.Errorf("announcing this box: %w", errorValue)
	}
	if announced.PairingCode == "" {
		return Announcement{IsClaimed: announced.IsClaimed}, nil
	}
	return Announcement{
		IsClaimed:   announced.IsClaimed,
		PairingCode: &PairingCode{Code: announced.PairingCode, ExpiresAt: announced.PairingCodeExpiresAt},
	}, nil
}

func (client Client) Claim(ctx context.Context, identity Identity, connectionKey string) error {
	body, errorValue := json.Marshal(map[string]string{"encryptionKey": identity.EncryptionPublicKey(), "connectionKey": connectionKey})
	if errorValue != nil {
		return errorValue
	}
	response, errorValue := client.post(ctx, identity, "/api/box/claim", body)
	if errorValue != nil {
		return errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return refusalOf(response, "claiming this computer with the connection file")
	}
	return nil
}

type sessionRequest struct {
	PackageVersion              string `json:"packageVersion"`
	AcknowledgedLeaseTransition *int64 `json:"acknowledgedLeaseTransition,omitempty"`
}

func (client Client) Session(ctx context.Context, identity Identity, packageVersion string, acknowledgedLeaseTransition *int64) (Session, bool, error) {
	body, errorValue := json.Marshal(sessionRequest{PackageVersion: packageVersion, AcknowledgedLeaseTransition: acknowledgedLeaseTransition})
	if errorValue != nil {
		return Session{}, false, errorValue
	}
	askedAt := client.now()
	response, errorValue := client.post(ctx, identity, "/api/box/session", body)
	if errorValue != nil {
		return Session{}, false, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusNotFound {
		return Session{}, false, unlessItSaysThisBoxHasNoCompany(response)
	}
	if response.StatusCode != http.StatusOK {
		return Session{}, false, refusalOf(response, "asking for this box's session")
	}
	var session Session
	if errorValue := json.NewDecoder(response.Body).Decode(&session); errorValue != nil {
		return Session{}, false, fmt.Errorf("asking for this box's session: %w", errorValue)
	}
	session.askedAt = askedAt
	return session, true, nil
}

func unlessItSaysThisBoxHasNoCompany(response *http.Response) error {
	document, errorValue := io.ReadAll(io.LimitReader(response.Body, 1024))
	if errorValue != nil {
		return fmt.Errorf("asking for this box's session: %w", errorValue)
	}
	var answer struct {
		HasNoCompany bool `json:"hasNoCompany"`
	}
	if json.Unmarshal(document, &answer) == nil && answer.HasNoCompany {
		return nil
	}
	return fmt.Errorf("asking for this box's session: something other than the company app answered 404, so this box keeps what it holds: %s", refusalSentence(document))
}

func (client Client) TakeTheCompany(ctx context.Context, identity Identity) (LeaseClaim, error) {
	response, errorValue := client.post(ctx, identity, "/api/box/lease", []byte("{}"))
	if errorValue != nil {
		return LeaseClaim{}, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return LeaseClaim{}, refusalOf(response, "asking whether this box may take the company")
	}
	var claim LeaseClaim
	if errorValue := json.NewDecoder(response.Body).Decode(&claim); errorValue != nil {
		return LeaseClaim{}, fmt.Errorf("asking whether this box may take the company: %w", errorValue)
	}
	return claim, nil
}

func (client Client) ReleaseTheCompany(ctx context.Context, identity Identity, epoch int64) (bool, error) {
	body, errorValue := json.Marshal(map[string]int64{"epoch": epoch})
	if errorValue != nil {
		return false, errorValue
	}
	response, errorValue := client.post(ctx, identity, "/api/box/lease/released", body)
	if errorValue != nil {
		return false, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return false, refusalOf(response, "releasing the company")
	}
	var answer struct {
		IsReleased bool `json:"isReleased"`
	}
	if errorValue := json.NewDecoder(response.Body).Decode(&answer); errorValue != nil {
		return false, fmt.Errorf("releasing the company: %w", errorValue)
	}
	return answer.IsReleased, nil
}

func (client Client) AimTheOtherBoxesAt(ctx context.Context, identity Identity, targetVersion string) ([]BoxShortOfRelease, error) {
	body, errorValue := json.Marshal(map[string]string{"targetVersion": targetVersion})
	if errorValue != nil {
		return nil, errorValue
	}
	response, errorValue := client.post(ctx, identity, "/api/box/release", body)
	if errorValue != nil {
		return nil, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, refusalOf(response, "aiming the other boxes at "+targetVersion)
	}
	var answer struct {
		OtherBoxesShortOfIt []BoxShortOfRelease `json:"otherBoxesShortOfIt"`
	}
	if errorValue := json.NewDecoder(response.Body).Decode(&answer); errorValue != nil {
		return nil, fmt.Errorf("aiming the other boxes at %s: %w", targetVersion, errorValue)
	}
	return answer.OtherBoxesShortOfIt, nil
}

func (client Client) HandOnCompanyKey(ctx context.Context, identity Identity, sealed []SealedSecret) error {
	body, errorValue := json.Marshal(map[string][]SealedSecret{"sealedKeys": sealed})
	if errorValue != nil {
		return errorValue
	}
	response, errorValue := client.post(ctx, identity, "/api/box/company-key", body)
	if errorValue != nil {
		return errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return refusalOf(response, "handing on the company key")
	}
	return nil
}

func (client Client) post(ctx context.Context, identity Identity, path string, body []byte) (*http.Response, error) {
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(client.AppURL, "/")+path, bytes.NewReader(body))
	if errorValue != nil {
		return nil, errorValue
	}
	request.Header.Set("Authorization", "Bearer "+identity.Assertion(client.now()))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	return client.httpClient().Do(request)
}

func (client Client) now() time.Time {
	if client.Now == nil {
		return time.Now()
	}
	return client.Now()
}

func (client Client) httpClient() *http.Client {
	if client.HTTPClient == nil {
		return &http.Client{Timeout: 15 * time.Second}
	}
	return client.HTTPClient
}

func refusalOf(response *http.Response, doing string) error {
	detail, _ := io.ReadAll(io.LimitReader(response.Body, 1024))
	return fmt.Errorf("%s: the central plane answered %d: %s", doing, response.StatusCode, refusalSentence(detail))
}

func refusalSentence(detail []byte) string {
	var refusal struct {
		Message string `json:"message"`
	}
	if json.Unmarshal(detail, &refusal) == nil && refusal.Message != "" {
		return refusal.Message
	}
	return strings.TrimSpace(string(detail))
}
