package commandline

import (
	"strings"
	"testing"
)

func desktopReads(t *testing.T, output string, line ...string) string {
	t.Helper()
	call, errorValue := NewCall(KindRead, "agent-desktop", line)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return call.Readable(output)
}

func TestASnapshotIsReadAsOneLineForEachElementThatSaysSomething(t *testing.T) {
	read := desktopReads(t, strings.ReplaceAll(`{"ok":true,"command":"snapshot","data":{"app":"Notes","complete":false,"ref_count":2,"snapshot_id":"s1","window":{"id":"w-7","title":"메모"},"tree":{"role":"window","name":"메모","children":[
{"role":"group","available_actions":["Click"],"states":["collapsed"],"children":[{"role":"statictext","name":"불러오는 중…","value":"불러오는 중…"}]},
{"role":"textfield","name":"제목","value":"주간 <회의>","description":"title field","native_id":"_NS:8","states":["focused"],"available_actions":["SetValue"],"ref_id":"@s1:e1"},
{"role":"table","children_count":12,"ref_id":"@s1:e2","bounds":{"x":1}},
{"role":"group"}]}}}`, "\n", ""), "snapshot", "--app", "Notes")

	want := strings.Join([]string{
		"snapshot s1 Notes w-7 메모",
		"complete=false: part of this window was not read, so something missing here may still be there",
		`window "메모"`,
		`  statictext "불러오는 중…"`,
		`  textfield "제목" = "주간 <회의>" (title field) [focused] @s1:e1`,
		`  table children_count=12 {"bounds":{"x":1}} @s1:e2`,
	}, "\n")
	if read != want {
		t.Fatalf("read\n%s\nwanted\n%s", read, want)
	}
}

func TestListedWindowsAndAppsAreReadAsTheirNamesAndWhereTheyAre(t *testing.T) {
	windows := desktopReads(t, strings.ReplaceAll(`{"ok":true,"command":"list-windows","data":[
{"id":"w-1","app_name":"Finder","title":"문서","is_focused":true,"minimized":false,"visible":true,"pid":3,"process_instance":"macos-proc-v1:1:2","bounds":{"x":10,"y":-20.0,"width":300,"height":200}},
{"id":"w-2","app_name":"Mail","title":"","visible":false,"bounds":{"x":0,"y":0,"width":1,"height":1}}]}`, "\n", ""), "list-windows")
	if windows != "w-1 Finder \"문서\" at 10,-20 size 300x200 focused\nw-2 Mail \"\" at 0,0 size 1x1 hidden" {
		t.Fatalf("read %s", windows)
	}
	if none := desktopReads(t, `{"ok":true,"command":"list-windows","data":[]}`, "list-windows"); none != "no windows" {
		t.Fatalf("read %s", none)
	}
	apps := desktopReads(t, `{"ok":true,"command":"list-apps","data":{"apps":[{"name":"Dock","presentation":"background"},{"name":"Mail","presentation":"foreground"},{"name":"tool"},{"name":"Mail"}]}}`, "list-apps")
	if apps != "running: Mail, tool\nrunning in the background: Dock" {
		t.Fatalf("read %s", apps)
	}
}

func TestAnAnswerThatIsNoOutlineIsLeftAsItCame(t *testing.T) {
	for _, output := range []string{
		`{"ok":false,"command":"snapshot","error":{"code":"WINDOW_NOT_FOUND"}}`,
		`{"ok":true,"command":"clipboard-get","data":{"text":"copied"}}`,
		"Usage: agent-desktop snapshot",
	} {
		if read := desktopReads(t, output, "snapshot"); read != output {
			t.Errorf("%s was read as %s", output, read)
		}
	}
}

func TestAnActIsReadWithoutHowItWasDelivered(t *testing.T) {
	read := desktopReads(t, `{"version":"2.7","ok":true,"command":"click","data":{"action":"click","details":{"auto_wait":{"lease_hold_ms":387}},"disposition":{"delivery":"delivered_unverified","retry":"unsafe"},"effect":"not_observed","steps":[{"label":"AXPress"}]}}`, "snapshot")
	if read != `{"command":"click","data":{"action":"click","details":{},"disposition":{"delivery":"delivered_unverified","retry":"unsafe"},"effect":"not_observed"},"ok":true}` {
		t.Fatalf("read %s", read)
	}
}
