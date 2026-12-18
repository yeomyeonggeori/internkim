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
	"desktop_handoff",
	"desktop_run",
}

func DesktopToolDescriptors() []Descriptor {
	return MustCanonicalizeBuiltInDescriptors(MustGeneratedToolDescriptors(desktopToolNames...))
}

var secretToolNames = []string{
	"secret_request",
}

func SecretToolDescriptors() []Descriptor {
	return MustCanonicalizeBuiltInDescriptors(MustGeneratedToolDescriptors(secretToolNames...))
}

var connectionToolNames = []string{
	"connection_request",
}

func ConnectionToolDescriptors() []Descriptor {
	return MustCanonicalizeBuiltInDescriptors(MustGeneratedToolDescriptors(connectionToolNames...))
}
