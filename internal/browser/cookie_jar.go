package browser

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"time"
)

const cookieJarReadTimeout = 5 * time.Second

func CookieJarDigest(ctx context.Context, devtoolsURL string, address string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, cookieJarReadTimeout)
	defer cancel()
	connection, errorValue := dialDevtools(ctx, devtoolsURL)
	if errorValue != nil {
		return "", errorValue
	}
	defer connection.close()
	sessionID, errorValue := connection.attachToAPage(ctx)
	if errorValue != nil {
		return "", errorValue
	}
	answer, errorValue := connection.call(ctx, sessionID, "Network.getCookies", map[string]any{"urls": []string{address}})
	if errorValue != nil {
		return "", errorValue
	}
	return digestOfCookies(answer)
}

func digestOfCookies(answer json.RawMessage) (string, error) {
	var jar struct {
		Cookies []struct {
			Name   string `json:"name"`
			Value  string `json:"value"`
			Domain string `json:"domain"`
			Path   string `json:"path"`
		} `json:"cookies"`
	}
	if errorValue := json.Unmarshal(answer, &jar); errorValue != nil {
		return "", errors.New("the device browser listed its cookies in a shape it never uses")
	}
	lines := make([]string, 0, len(jar.Cookies))
	for _, cookie := range jar.Cookies {
		lines = append(lines, strings.Join([]string{cookie.Domain, cookie.Path, cookie.Name, cookie.Value}, "\x00"))
	}
	sort.Strings(lines)
	digest := sha256.Sum256([]byte(strings.Join(lines, "\n")))
	return hex.EncodeToString(digest[:]), nil
}
