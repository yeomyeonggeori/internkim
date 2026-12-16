package admind

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const (
	mediaHeldPath          = "/media/api/held"
	mostDigestsAskedAtOnce = 500
)

var mediaDigestPattern = regexp.MustCompile("^[0-9a-f]{64}$")

type mediaHeldQuestion struct {
	Digests []string `json:"digests"`
}

type mediaHeldAnswer struct {
	Held []string `json:"held"`
}

func (service *Service) handleMediaHeld(responseWriter http.ResponseWriter, request *http.Request) {
	if !arrivedOnRequesterSocket(request) {
		http.Error(responseWriter, "only the relay asks what the media store holds", http.StatusForbidden)
		return
	}
	if request.Method != http.MethodPost {
		http.Error(responseWriter, "POST only", http.StatusMethodNotAllowed)
		return
	}
	var question mediaHeldQuestion
	if errorValue := json.NewDecoder(io.LimitReader(request.Body, 1<<20)).Decode(&question); errorValue != nil {
		http.Error(responseWriter, "a question names the digests it asks about", http.StatusBadRequest)
		return
	}
	if len(question.Digests) > mostDigestsAskedAtOnce {
		http.Error(responseWriter, "ask about at most 500 digests at once", http.StatusBadRequest)
		return
	}
	service.writeJSON(responseWriter, mediaHeldAnswer{Held: digestsHeldIn(service.mediaBucketPath(), question.Digests)})
}

func (service *Service) mediaBucketPath() string {
	if path := strings.TrimSpace(service.Configuration.MediaBucketPath); path != "" {
		return path
	}
	return DefaultConfiguration().MediaBucketPath
}

func digestsHeldIn(bucketPath string, digests []string) []string {
	held := []string{}
	for _, digest := range digests {
		if mediaDigestPattern.MatchString(digest) && bucketHoldsTheBytesOf(bucketPath, digest) {
			held = append(held, digest)
		}
	}
	return held
}

func bucketHoldsTheBytesOf(bucketPath, digest string) bool {
	candidates, _ := filepath.Glob(filepath.Join(bucketPath, digest+".*"))
	candidates = append(candidates, filepath.Join(bucketPath, digest))
	for _, candidate := range candidates {
		if strings.Contains(filepath.Base(candidate), ".thumb.") {
			continue
		}
		if digestOfFile(candidate) == digest {
			return true
		}
	}
	return false
}

func digestOfFile(path string) string {
	opened, errorValue := os.Open(path)
	if errorValue != nil {
		return ""
	}
	defer opened.Close()
	hasher := sha256.New()
	if _, errorValue := io.Copy(hasher, opened); errorValue != nil {
		return ""
	}
	return hex.EncodeToString(hasher.Sum(nil))
}
