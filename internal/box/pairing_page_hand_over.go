package box

import (
	"html/template"
	"net/url"
	"regexp"
	"strings"
)

const appHandOverAddress = "ai.intern.kim.box:/code"

var companySlugShape = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$`)

func handOverAddress(asked url.Values, appURL, publicKey, code string) template.URL {
	carried := url.Values{"box": {publicKey}, "code": {code}}.Encode()
	switch asked.Get("to") {
	case "app":
		return template.URL(appHandOverAddress + "?" + carried)
	case "web":
		if !companySlugShape.MatchString(asked.Get("company")) {
			return ""
		}
		return template.URL(strings.TrimSuffix(appURL, "/") + "/" + asked.Get("company") + "/settings/setup/#" + carried)
	default:
		return ""
	}
}
