package browser

import "testing"

func sharingBetweenTwoSessionsOfOnePage(kind DeviceBrowserKind) fileChooserSharing {
	sharing := newFileChooserSharing(kind)
	sharing.attached("oldest", "page-1")
	sharing.attached("watching", "page-1")
	sharing.attached("elsewhere", "page-2")
	return sharing
}

func TestMolisOldestSessionIsAskedForWhatALaterOneWatchesAndOnlyTheWatcherIsTold(t *testing.T) {
	sharing := sharingBetweenTwoSessionsOfOnePage(MoliBrowser)

	asked := sharing.alsoAskedOf(devtoolsFrame{Method: devtoolsInterceptFileChooser, SessionID: "watching"})
	told := sharing.toldTo(devtoolsFrame{Method: devtoolsFileChooserOpened, SessionID: "oldest"})

	if len(asked) != 1 || asked[0].SessionID != "oldest" || asked[0].Method != devtoolsInterceptFileChooser {
		t.Fatalf("also asked %+v", asked)
	}
	if len(told) != 1 || told[0].SessionID != "watching" {
		t.Fatalf("told %+v", told)
	}
}

func TestNobodyIsToldOfAFileChooserOnceTheirSessionLeft(t *testing.T) {
	sharing := sharingBetweenTwoSessionsOfOnePage(MoliBrowser)
	sharing.alsoAskedOf(devtoolsFrame{Method: devtoolsInterceptFileChooser, SessionID: "watching"})

	sharing.detached("watching")

	if told := sharing.toldTo(devtoolsFrame{Method: devtoolsFileChooserOpened, SessionID: "oldest"}); len(told) != 0 {
		t.Fatalf("told %+v", told)
	}
}

func TestChromeTellsEachSessionItselfSoNothingIsShared(t *testing.T) {
	sharing := sharingBetweenTwoSessionsOfOnePage(ChromeBrowser)
	opened := devtoolsFrame{Method: devtoolsFileChooserOpened, SessionID: "watching"}

	asked := sharing.alsoAskedOf(devtoolsFrame{Method: devtoolsInterceptFileChooser, SessionID: "watching"})
	told := sharing.toldTo(opened)

	if len(asked) != 0 || len(told) != 1 || told[0].SessionID != "watching" {
		t.Fatalf("also asked %+v and told %+v", asked, told)
	}
}
