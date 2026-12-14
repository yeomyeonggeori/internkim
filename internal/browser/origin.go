package browser

import "net/url"

func OriginOf(address string) string {
	parsed, errorValue := url.Parse(address)
	if errorValue != nil || parsed.Host == "" {
		return address
	}
	return parsed.Scheme + "://" + parsed.Host
}
