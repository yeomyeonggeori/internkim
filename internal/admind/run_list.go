package admind

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

const (
	runListPath        = "/runs/api/list"
	runListPageSize    = 50
	runListMaximumPage = 100
	everyRunScope      = "all"
)

type runListRequest struct {
	Status       string `json:"status"`
	Scope        string `json:"scope"`
	Limit        int    `json:"limit"`
	Cursor       string `json:"cursor"`
	Offset       int    `json:"offset"`
	IncludeCosts bool   `json:"includeCosts"`
}

type recordedRunList struct {
	TaskRuns           []recordedRun `json:"taskRuns"`
	TotalCount         int           `json:"totalCount"`
	NextCursor         string        `json:"nextCursor"`
	DailyCostSummaries []dailyCost   `json:"dailyCostSummaries"`
	DailyCostScope     struct {
		TaskRunCount int `json:"taskRunCount"`
	} `json:"dailyCostScope"`
}

type dailyCost struct {
	Date         string  `json:"date"`
	CostUSD      float64 `json:"costUSD"`
	TaskRunCount int     `json:"taskRunCount"`
	LLMCallCount int     `json:"llmCallCount"`
}

type runListView struct {
	Runs              []listedRunView `json:"runs"`
	TotalCount        int             `json:"totalCount"`
	NextCursor        string          `json:"nextCursor,omitempty"`
	DailyCosts        []dailyCost     `json:"dailyCosts,omitempty"`
	DailyCostRunCount *int            `json:"dailyCostRunCount,omitempty"`
}

func (service *Service) listRuns(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	var listRequest runListRequest
	if !readRunRequest(responseWriter, request, &listRequest) {
		return
	}
	if refusal := listRequest.refusal(); refusal != "" {
		http.Error(responseWriter, refusal, http.StatusBadRequest)
		return
	}
	readsEveryone := listRequest.Scope == everyRunScope
	if readsEveryone && !isViewerAdmin {
		http.Error(responseWriter, "only an administrator reads everyone's runs; leave scope out to read your own", http.StatusForbidden)
		return
	}
	var recorded recordedRunList
	if !service.readBlueclawRun(responseWriter, request, "/admin/api/run?"+listRequest.queryAs(viewerEmail, readsEveryone).Encode(), &recorded) {
		return
	}
	service.writeJSON(responseWriter, runListViewOf(recorded, listRequest.IncludeCosts))
}

func (listRequest runListRequest) refusal() string {
	if listRequest.Scope != "" && listRequest.Scope != everyRunScope {
		return "scope takes only \"all\""
	}
	if listRequest.Limit < 0 || listRequest.Limit > runListMaximumPage || listRequest.Offset < 0 {
		return "limit is between 1 and " + strconv.Itoa(runListMaximumPage) + ", and offset is not negative"
	}
	if listRequest.Cursor != "" && listRequest.Offset > 0 {
		return "a page is asked for by cursor or by offset, not both"
	}
	return ""
}

func (listRequest runListRequest) queryAs(viewerEmail string, readsEveryone bool) url.Values {
	query := viewerQuery(viewerEmail, readsEveryone)
	query.Set("includeTotal", "true")
	query.Set("includeCost", strconv.FormatBool(listRequest.IncludeCosts))
	query.Set("limit", strconv.Itoa(listRequest.pageSize()))
	query.Set("offset", strconv.Itoa(listRequest.Offset))
	if status := strings.TrimSpace(listRequest.Status); status != "" {
		query.Set("status", status)
	}
	if listRequest.Cursor != "" {
		query.Set("cursor", listRequest.Cursor)
	}
	return query
}

func (listRequest runListRequest) pageSize() int {
	if listRequest.Limit == 0 {
		return runListPageSize
	}
	return listRequest.Limit
}

func runListViewOf(recorded recordedRunList, hasCosts bool) runListView {
	view := runListView{Runs: make([]listedRunView, 0, len(recorded.TaskRuns)), TotalCount: recorded.TotalCount, NextCursor: recorded.NextCursor}
	for _, run := range recorded.TaskRuns {
		view.Runs = append(view.Runs, listedRunViewOf(run))
	}
	if hasCosts {
		view.DailyCosts = recorded.DailyCostSummaries
		view.DailyCostRunCount = &recorded.DailyCostScope.TaskRunCount
	}
	return view
}

func readRunRequest(responseWriter http.ResponseWriter, request *http.Request, input any) bool {
	if request.Method != http.MethodPost {
		http.NotFound(responseWriter, request)
		return false
	}
	if json.NewDecoder(request.Body).Decode(input) != nil {
		http.Error(responseWriter, "invalid run request", http.StatusBadRequest)
		return false
	}
	return true
}
