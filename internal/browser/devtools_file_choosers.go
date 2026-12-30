package browser

const (
	devtoolsInterceptFileChooser = "Page.setInterceptFileChooserDialog"
	devtoolsFileChooserOpened    = "Page.fileChooserOpened"
)

// Moli 1.1.36 publishes Page.fileChooserOpened only to the DevTools session that attached to the page first
// (moli-protocol/src/domains/input/file_chooser.rs); Chrome publishes it to every session that intercepts.
type fileChooserSharing struct {
	isNeeded        bool
	targetBySession map[string]string
	watching        map[string]bool
}

func newFileChooserSharing(kind DeviceBrowserKind) fileChooserSharing {
	return fileChooserSharing{isNeeded: kind == MoliBrowser, targetBySession: map[string]string{}, watching: map[string]bool{}}
}

func (sharing fileChooserSharing) attached(session string, targetID string) {
	sharing.targetBySession[session] = targetID
}

func (sharing fileChooserSharing) detached(session string) {
	delete(sharing.targetBySession, session)
	delete(sharing.watching, session)
}

func (sharing fileChooserSharing) alsoAskedOf(frame devtoolsFrame) []devtoolsFrame {
	if !sharing.isNeeded || frame.Method != devtoolsInterceptFileChooser {
		return nil
	}
	sharing.watching[frame.SessionID] = true
	asked := []devtoolsFrame{}
	for _, session := range sharing.sessionsBeside(frame.SessionID) {
		asked = append(asked, devtoolsFrame{Method: frame.Method, Params: frame.Params, SessionID: session})
	}
	return asked
}

func (sharing fileChooserSharing) toldTo(frame devtoolsFrame) []devtoolsFrame {
	if !sharing.isNeeded || frame.Method != devtoolsFileChooserOpened {
		return []devtoolsFrame{frame}
	}
	told := []devtoolsFrame{}
	for _, session := range append(sharing.sessionsBeside(frame.SessionID), frame.SessionID) {
		if sharing.watching[session] {
			told = append(told, devtoolsFrame{Method: frame.Method, Params: frame.Params, SessionID: session})
		}
	}
	return told
}

func (sharing fileChooserSharing) sessionsBeside(session string) []string {
	beside := []string{}
	targetID, isKnown := sharing.targetBySession[session]
	for other, otherTargetID := range sharing.targetBySession {
		if isKnown && other != session && otherTargetID == targetID {
			beside = append(beside, other)
		}
	}
	return beside
}
