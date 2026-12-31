package capabilityd

import (
	"strings"
)

const (
	channelOpen    = "open"
	channelPrivate = "private"
)

type chatdChannel struct {
	ChannelID   string `json:"channelID"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Visibility  string `json:"visibility,omitempty"`
}

func visibilityOf(isPrivate bool) string {
	if isPrivate {
		return channelPrivate
	}
	return channelOpen
}

func (channel chatdChannel) hintIdentifiers() []string { return []string{channel.ChannelID} }

func (channel chatdChannel) hintRank(hint string) int {
	if canonicalChannelHint(hint) == "" || canonicalChannelHint(hint) != canonicalChannelHint(channel.Name) {
		return 0
	}
	return 1
}

func (channel chatdChannel) hintNearness(hint string) float64 {
	canonicalHint := canonicalChannelHint(hint)
	canonicalName := canonicalChannelHint(channel.Name)
	nearness := typoNearness(canonicalHint, canonicalName)
	if canonicalHint != "" && canonicalName != "" && strings.Contains(canonicalName, canonicalHint) && nearness == 0 {
		return 0.5
	}
	return nearness
}

func canonicalChannelHint(value string) string {
	return strings.ToLower(strings.TrimSpace(strings.TrimLeft(strings.TrimSpace(value), "#")))
}

func channelTitle(channel chatdChannel) string {
	return "#" + canonicalChannelHint(channel.Name)
}

func channelCandidate(channel chatdChannel) string {
	return channelTitle(channel) + " (" + strings.TrimSpace(channel.ChannelID) + ")"
}
