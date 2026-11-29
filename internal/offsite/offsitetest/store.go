package offsitetest

import (
	"encoding/json"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/offsite"
)

const accessToken = "box.session.token"

type storedObject struct {
	body      []byte
	createdAt time.Time
}

type memoryStore struct {
	mutex   sync.Mutex
	objects map[string]storedObject
}

func NewStore(t *testing.T) offsite.Store {
	t.Helper()
	store := &memoryStore{objects: map[string]storedObject{}}
	server := httptest.NewServer(http.HandlerFunc(store.answer))
	t.Cleanup(server.Close)
	return offsite.Store{ProjectURL: server.URL, PublishableKey: "publishable", AccessToken: func() (string, error) { return accessToken, nil }}
}

func (store *memoryStore) answer(writer http.ResponseWriter, request *http.Request) {
	store.mutex.Lock()
	defer store.mutex.Unlock()
	if request.Header.Get("Authorization") != "Bearer "+accessToken {
		http.Error(writer, "not this company's box", http.StatusForbidden)
		return
	}
	escaped := strings.TrimPrefix(request.URL.EscapedPath(), "/storage/v1")
	path, errorValue := url.PathUnescape(escaped)
	if errorValue != nil {
		http.Error(writer, errorValue.Error(), http.StatusBadRequest)
		return
	}
	switch {
	case request.Method == http.MethodPost && strings.HasPrefix(path, "/object/list/"+offsite.Bucket):
		store.list(writer, request)
	case request.Method == http.MethodPost && strings.HasPrefix(path, "/object/"+offsite.Bucket+"/"):
		body, _ := io.ReadAll(request.Body)
		store.objects[strings.TrimPrefix(path, "/object/"+offsite.Bucket+"/")] = storedObject{body: body, createdAt: time.Now()}
		writer.Write([]byte("{}"))
	case request.Method == http.MethodGet && strings.HasPrefix(path, "/object/authenticated/"+offsite.Bucket+"/"):
		object, isKept := store.objects[strings.TrimPrefix(path, "/object/authenticated/"+offsite.Bucket+"/")]
		if !isKept {
			http.Error(writer, "not found", http.StatusBadRequest)
			return
		}
		writer.Write(object.body)
	case request.Method == http.MethodDelete && path == "/object/"+offsite.Bucket:
		var removal struct{ Prefixes []string }
		json.NewDecoder(request.Body).Decode(&removal)
		for _, removed := range removal.Prefixes {
			delete(store.objects, removed)
		}
		writer.Write([]byte("[]"))
	default:
		http.Error(writer, "the store answers no "+request.Method+" "+path, http.StatusNotFound)
	}
}

func (store *memoryStore) list(writer http.ResponseWriter, request *http.Request) {
	var asked struct {
		Prefix string `json:"prefix"`
		Limit  int    `json:"limit"`
		Offset int    `json:"offset"`
		SortBy struct {
			Order string `json:"order"`
		} `json:"sortBy"`
	}
	json.NewDecoder(request.Body).Decode(&asked)
	listed := map[string]offsite.StoredObject{}
	for path, object := range store.objects {
		rest, isUnder := strings.CutPrefix(path, asked.Prefix)
		if !isUnder {
			continue
		}
		if folder, _, isNested := strings.Cut(rest, "/"); isNested {
			listed[folder] = offsite.StoredObject{Name: folder}
			continue
		}
		identifier := "object-" + path
		listed[rest] = offsite.StoredObject{ID: &identifier, Name: rest, CreatedAt: object.createdAt}
	}
	names := slices.Sorted(maps.Keys(listed))
	if asked.SortBy.Order == "desc" {
		slices.Reverse(names)
	}
	page := []offsite.StoredObject{}
	for index := asked.Offset; index < len(names) && index < asked.Offset+asked.Limit; index++ {
		page = append(page, listed[names[index]])
	}
	json.NewEncoder(writer).Encode(page)
}
