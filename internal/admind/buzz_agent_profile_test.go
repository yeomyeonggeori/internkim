package admind

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/agentname"
)

type fakeAgentProfileMessenger struct {
	held           buzzProfileContent
	uploadedType   string
	uploads        int
	publishedName  string
	publishedImage string
	publishes      int
}

const fakeAgentPictureURL = "https://relay.example.com/sample-digest.png"

func (messenger *fakeAgentProfileMessenger) heldProfile(context.Context) (buzzProfileContent, error) {
	return messenger.held, nil
}

func (messenger *fakeAgentProfileMessenger) uploadPicture(_ context.Context, mimeType string) (string, error) {
	messenger.uploads++
	messenger.uploadedType = mimeType
	return fakeAgentPictureURL, nil
}

func (messenger *fakeAgentProfileMessenger) publishProfile(_ context.Context, displayName string, pictureURL string) error {
	messenger.publishes++
	messenger.publishedName = displayName
	messenger.publishedImage = pictureURL
	return nil
}

func shippedAgentPicture(t *testing.T) []byte {
	t.Helper()
	picture, errorValue := os.ReadFile(filepath.Join("..", "..", "assets", "internkim.square.png"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return picture
}

func TestAnAgentTheRelayHoldsNoProfileForIsPublishedByNameWithTheDefaultPicture(t *testing.T) {
	messenger := &fakeAgentProfileMessenger{}

	published, errorValue := giveTheAgentADefaultPicture(context.Background(), messenger, shippedAgentPicture(t))

	if errorValue != nil || !published {
		t.Fatalf("published %v, error %v; want the profile published", published, errorValue)
	}
	if messenger.publishedName != agentname.Primary || messenger.publishedImage != fakeAgentPictureURL {
		t.Fatalf("published %q with %q, want %q with the uploaded picture", messenger.publishedName, messenger.publishedImage, agentname.Primary)
	}
	if messenger.uploadedType != "image/png" {
		t.Fatalf("uploaded the picture as %q, want image/png", messenger.uploadedType)
	}
}

func TestAnAgentWithAPictureKeepsItAndNothingIsUploaded(t *testing.T) {
	messenger := &fakeAgentProfileMessenger{held: buzzProfileContent{Name: "Sample", Picture: "https://relay.example.com/chosen.png"}}

	published, errorValue := giveTheAgentADefaultPicture(context.Background(), messenger, shippedAgentPicture(t))

	if errorValue != nil || published {
		t.Fatalf("published %v, error %v; want nothing written", published, errorValue)
	}
	if messenger.uploads != 0 || messenger.publishes != 0 {
		t.Fatalf("uploaded %d and published %d times over a picture somebody set", messenger.uploads, messenger.publishes)
	}
}

func TestANamedAgentWithoutAPictureGainsOneUnderTheNameItHas(t *testing.T) {
	messenger := &fakeAgentProfileMessenger{held: buzzProfileContent{Name: "박예시", Display: "최견본"}}

	published, errorValue := giveTheAgentADefaultPicture(context.Background(), messenger, shippedAgentPicture(t))

	if errorValue != nil || !published {
		t.Fatalf("published %v, error %v; want the picture added", published, errorValue)
	}
	if messenger.publishedName != "최견본" || messenger.publishedImage != fakeAgentPictureURL {
		t.Fatalf("published %q with %q, want the name it already had with the uploaded picture", messenger.publishedName, messenger.publishedImage)
	}
}

func TestADefaultPictureThatIsNotAnImageIsRefusedBeforeAnythingIsUploaded(t *testing.T) {
	messenger := &fakeAgentProfileMessenger{}

	_, errorValue := giveTheAgentADefaultPicture(context.Background(), messenger, []byte("not an image"))

	if !errors.Is(errorValue, errAgentPictureIsNotAnImage) || messenger.uploads != 0 {
		t.Fatalf("error %v after %d uploads, want the picture refused before any upload", errorValue, messenger.uploads)
	}
}

func TestTheMessengerKeepsTheAgentsPictureFromWhereThisComputerServesIt(t *testing.T) {
	var askedPath string
	var asked map[string]string
	chatd := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		askedPath = request.URL.Path
		_ = json.NewDecoder(request.Body).Decode(&asked)
		_, _ = responseWriter.Write([]byte(`{"media":{"address":"http://relay.example.com/media/agent.png"}}`))
	}))
	t.Cleanup(chatd.Close)
	service := &Service{Configuration: Configuration{ChatdEndpoint: chatd.URL, ChatdPlatform: "buzz", ListenAddress: "127.0.0.1:18080"}}

	address, errorValue := relayAgentProfile{service: service}.uploadPicture(context.Background(), "image/png")

	if errorValue != nil || address != "http://relay.example.com/media/agent.png" {
		t.Fatalf("address = %q, error = %v", address, errorValue)
	}
	if askedPath != "/v1/platform/buzz/agent.media.upload" || asked["sourceURL"] != "http://127.0.0.1:18080"+agentPicturePath || asked["contentType"] != "image/png" {
		t.Fatalf("chatd was asked %s %v", askedPath, asked)
	}
}

func TestTheAgentsPictureIsServedOnlyToThisComputer(t *testing.T) {
	service := &Service{Configuration: Configuration{AgentProfilePicturePath: filepath.Join("..", "..", "assets", "internkim.square.png")}}
	fromHere := httptest.NewRequest(http.MethodGet, agentPicturePath, nil)
	fromHere.RemoteAddr = "127.0.0.1:50000"
	fromElsewhere := httptest.NewRequest(http.MethodGet, agentPicturePath, nil)
	fromElsewhere.RemoteAddr = "203.0.113.5:50000"
	served, refused := httptest.NewRecorder(), httptest.NewRecorder()

	service.serveTheAgentPicture(served, fromHere)
	service.serveTheAgentPicture(refused, fromElsewhere)

	if served.Code != http.StatusOK || !bytes.Equal(served.Body.Bytes(), shippedAgentPicture(t)) {
		t.Fatalf("served %d with %d bytes", served.Code, served.Body.Len())
	}
	if refused.Code != http.StatusNotFound {
		t.Fatalf("a request from elsewhere was answered %d", refused.Code)
	}
}
