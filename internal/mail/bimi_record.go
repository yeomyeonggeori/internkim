package mail

import (
	"net/url"
	"strings"
)

func bimiLogoLocation(records []string) (string, bool) {
	assertions := []map[string]string{}
	for _, record := range records {
		if tags, isAssertion := bimiAssertionTags(record); isAssertion {
			assertions = append(assertions, tags)
		}
	}
	if len(assertions) != 1 {
		return "", false
	}
	return httpsLogoURL(assertions[0]["l"]), true
}

func bimiAssertionTags(record string) (map[string]string, bool) {
	tags := map[string]string{}
	isFirstTag := true
	for _, tag := range strings.Split(record, ";") {
		name, value, hasValue := strings.Cut(strings.TrimSpace(tag), "=")
		if !hasValue {
			continue
		}
		name = strings.ToLower(strings.TrimSpace(name))
		value = strings.TrimSpace(value)
		if isFirstTag && (name != "v" || !strings.EqualFold(value, "BIMI1")) {
			return nil, false
		}
		isFirstTag = false
		tags[name] = value
	}
	return tags, !isFirstTag
}

func httpsLogoURL(location string) string {
	parsed, errorValue := url.Parse(location)
	if errorValue != nil || parsed.Scheme != "https" || parsed.Host == "" {
		return ""
	}
	return parsed.String()
}
