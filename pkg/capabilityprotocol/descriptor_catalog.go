package capabilityprotocol

var browserToolNames = []string{
	"browser_read",
	"browser_act",
	"browser_handoff",
}

func BrowserToolDescriptors() []Descriptor {
	return MustCanonicalizeBuiltInDescriptors(MustGeneratedToolDescriptors(browserToolNames...))
}

var desktopToolNames = []string{
	"desktop_read",
	"desktop_act",
}

func DesktopToolDescriptors() []Descriptor {
	return MustCanonicalizeBuiltInDescriptors(MustGeneratedToolDescriptors(desktopToolNames...))
}
