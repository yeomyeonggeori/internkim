package capabilityd

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
)

func newNamedPluginTestRig(t *testing.T) *pluginTestRig {
	t.Helper()
	rig := newDirectoryTestRig(t)
	rig.fetcher.directory = map[string]string{
		"sample-calendar/plugin.json": directoryManifest("sample-calendar", "0.2.0", `,"displayName":"Sample Calendar","description":"Book meetings on a sample calendar."`),
		"sample-notes/plugin.json":    directoryManifest("sample-notes", "1.0.0", `,"displayName":"Sample Notes","description":"Keep meeting notes."`),
		"sample-ledger/plugin.json":   directoryManifest("sample-ledger", "1.0.0", `,"description":"Record expenses in a sample ledger."`),
	}
	rig.fetcher.files["plugin.json"] = `{"$schema":"` + blueclawworkspace.PluginSchemaWithServerExtensionsURL + `","name":"sample-calendar","version":"0.2.0"}`
	return rig
}

func pluginAddCallNaming(pluginHint string, extra string) string {
	return pluginCall(pluginAddToolName, `{"pluginHint":"`+pluginHint+`"`+extra+`}`)
}

func TestAPluginNamedByItsDisplayNameInstallsAtTheCommitReviewed(t *testing.T) {
	rig := newNamedPluginTestRig(t)
	reviewedCommit, laterCommit := strings.Repeat("d", 40), strings.Repeat("e", 40)
	rig.fetcher.references[externalplugin.DefaultBranchReference] = reviewedCommit
	call := pluginAddCallNaming("sample calendar", "")
	var target capabilities.ApprovalTarget
	json.Unmarshal(rig.resolve(t, call).Result, &target)
	if target.ID != reviewedCommit || target.Title != "sample-calendar 0.2.0" || !strings.Contains(string(target.Facts), `"repository":"`+pluginTestDirectoryRepository+`"`) {
		t.Fatalf("target = %+v", target)
	}
	rig.fetcher.references[externalplugin.DefaultBranchReference] = laterCommit
	if response := rig.invoke(t, narrowedToTheReviewedCommit(t, call, target)); response.IsError {
		t.Fatalf("response = %+v", response)
	}
	installed := externalplugin.Source{Repository: pluginTestDirectoryRepository, Commit: reviewedCommit, Path: "plugins/sample-calendar"}
	if !reflect.DeepEqual(rig.fetcher.sources, []externalplugin.Source{installed, installed}) || len(rig.fetcher.resolved) != 1 {
		t.Fatalf("fetched %+v after resolving %v", rig.fetcher.sources, rig.fetcher.resolved)
	}
	listedAt := pluginTestDirectoryRepository + "@" + reviewedCommit
	if !reflect.DeepEqual(rig.fetcher.listed, []string{listedAt, listedAt}) {
		t.Fatalf("listed %v", rig.fetcher.listed)
	}
}

func TestANameNoPluginCarriesAnswersWhatTheDirectoryOffers(t *testing.T) {
	rig := newNamedPluginTestRig(t)
	response := rig.resolve(t, pluginAddCallNaming("샘플 장부", ""))
	if !response.IsError || response.ErrorCode != "plugin_not_found" || len(rig.fetcher.sources) != 0 {
		t.Fatalf("response = %+v", response)
	}
	for _, offered := range []string{"sample-calendar (Sample Calendar): Book meetings on a sample calendar.", "sample-notes (Sample Notes)", "sample-ledger: Record expenses in a sample ledger."} {
		if !strings.Contains(response.Message, offered) {
			t.Fatalf("the refusal does not offer %q: %s", offered, response.Message)
		}
	}
}

func TestANameOneLetterOffOffersTheNearestAndInstallsNothing(t *testing.T) {
	rig := newNamedPluginTestRig(t)
	response := rig.resolve(t, pluginAddCallNaming("sample-calender", ""))
	if !response.IsError || response.ErrorCode != "interaction_required" || !strings.Contains(response.Message, "sample-calendar (Sample Calendar)") || len(rig.fetcher.sources) != 0 {
		t.Fatalf("response = %+v", response)
	}
}

func TestADisplayNameTwoPluginsShareIsAskedAbout(t *testing.T) {
	rig := newNamedPluginTestRig(t)
	rig.fetcher.directory["sample-notes/plugin.json"] = directoryManifest("sample-notes", "1.0.0", `,"displayName":"Sample Calendar"`)
	response := rig.resolve(t, pluginAddCallNaming("Sample Calendar", ""))
	if !response.IsError || response.ErrorCode != "interaction_required" || !strings.Contains(response.Message, "sample-notes") || len(rig.fetcher.sources) != 0 {
		t.Fatalf("response = %+v", response)
	}
}

func TestAPluginHintWithARepositoryReadsThatRepositoryAsTheDirectory(t *testing.T) {
	rig := newNamedPluginTestRig(t)
	if response := rig.resolve(t, pluginAddCallNaming("sample-calendar", `,"repository":"`+pluginTestRepository+`"`)); response.IsError {
		t.Fatalf("response = %+v", response)
	}
	expected := externalplugin.Source{Repository: pluginTestRepository, Commit: pluginTestCommit, Path: "plugins/sample-calendar"}
	if !reflect.DeepEqual(rig.fetcher.sources, []externalplugin.Source{expected}) {
		t.Fatalf("fetched %+v", rig.fetcher.sources)
	}
}

func TestAnInstallNamingNeitherAPluginNorARepositoryIsRefused(t *testing.T) {
	rig := newNamedPluginTestRig(t)
	for _, input := range []string{`{}`, `{"pluginHint":"sample-calendar","path":"plugins/sample-calendar"}`} {
		response := rig.resolve(t, pluginCall(pluginAddToolName, input))
		if !response.IsError || response.ErrorCode != "invalid_input" || len(rig.fetcher.resolved) != 0 {
			t.Fatalf("%s: response = %+v", input, response)
		}
	}
}
