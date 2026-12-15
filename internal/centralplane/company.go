package centralplane

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
)

// Company is what the company calls itself. The messenger a host happens to run
// carries a name of its own, and it is the messenger's name rather than the
// company's — reading it from there is how a company ends up introduced by the
// product it uses.
type Company struct {
	Name         string           `json:"name"`
	ProfileImage string           `json:"profileImage"`
	Timezone     string           `json:"timezone"`
	Locale       string           `json:"locale"`
	ModelRules   []ModelRule      `json:"modelRules"`
	ModelData    *ModelDataPolicy `json:"modelDataPolicy"`
}

type ModelDataPolicy struct {
	RefusesTraining   bool `json:"refusesTraining"`
	ZeroDataRetention bool `json:"zeroDataRetention"`
}

const (
	ModelRuleMatcherRegex = "regex"
	ModelRuleMatcherJev   = "jev"
)

type ModelRule struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Matcher     string `json:"matcher"`
	Pattern     string `json:"pattern,omitempty"`
	Description string `json:"description,omitempty"`
	Action      string `json:"action"`
}

func (client *Client) Company(ctx context.Context) (Company, bool, error) {
	if client == nil || !client.settings.Configured() {
		return Company{}, false, fmt.Errorf("central plane is not configured")
	}
	return FetchCompany(ctx, client.httpClient, client.settings.AppURL, client.settings.HostCredential())
}

func FetchCompany(ctx context.Context, httpClient *http.Client, appURL string, credential string) (Company, bool, error) {
	requestURL := strings.TrimSuffix(appURL, "/") + "/api/agent/company"
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, requestURL, nil)
	if errorValue != nil {
		return Company{}, false, errorValue
	}
	request.Header.Set("Authorization", "Bearer "+strings.TrimSpace(credential))
	request.Header.Set("Accept", "application/json")

	response, errorValue := httpClient.Do(request)
	if errorValue != nil {
		return Company{}, false, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode >= 300 {
		return Company{}, false, fmt.Errorf("central plane refused the company lookup: %s", response.Status)
	}

	var answer struct {
		Company *Company `json:"company"`
	}
	if errorValue := json.NewDecoder(response.Body).Decode(&answer); errorValue != nil {
		return Company{}, false, errorValue
	}
	if answer.Company == nil {
		return Company{}, false, nil
	}
	return *answer.Company, true, nil
}
