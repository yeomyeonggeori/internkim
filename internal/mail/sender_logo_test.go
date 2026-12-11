package mail

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/mail/mailtest"
)

type fakeTXTResolver struct {
	mutex   sync.Mutex
	records map[string][]string
	asked   []string
}

func (resolver *fakeTXTResolver) LookupTXT(_ context.Context, name string) ([]string, error) {
	resolver.mutex.Lock()
	defer resolver.mutex.Unlock()
	resolver.asked = append(resolver.asked, name)
	records, isPublished := resolver.records[name]
	if !isPublished {
		return nil, errors.New("no such host")
	}
	return records, nil
}

type fakeLogoFetcher struct {
	mutex     sync.Mutex
	documents map[string]string
	fetches   int
}

func (fetcher *fakeLogoFetcher) FetchLogo(_ context.Context, logoURL string) ([]byte, error) {
	fetcher.mutex.Lock()
	defer fetcher.mutex.Unlock()
	fetcher.fetches++
	document, isServed := fetcher.documents[logoURL]
	if !isServed {
		return nil, errors.New("logo answered 404")
	}
	return []byte(document), nil
}

type steppedClock struct {
	current time.Time
}

func (clock *steppedClock) now() time.Time {
	return clock.current
}

const sampleLogoURL = "https://example.com/logo.svg"

func publishedSampleLogo() (*fakeTXTResolver, *fakeLogoFetcher) {
	resolver := &fakeTXTResolver{records: map[string][]string{
		"default._bimi.example.com": {"v=BIMI1; l=https://example.com/logo.svg"},
	}}
	fetcher := &fakeLogoFetcher{documents: map[string]string{"https://example.com/logo.svg": sampleSVGLogo}}
	return resolver, fetcher
}

func attachedLogo(logos *SenderLogos, domain string) string {
	return logos.Attach(context.Background(), MessageDetailResponse{DMARCPassedDomain: domain}).SenderLogoURL
}

func TestAFoundLogoIsHeldForADay(t *testing.T) {
	resolver, fetcher := publishedSampleLogo()
	clock := &steppedClock{current: time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)}
	logos := NewSenderLogos(resolver, fetcher, clock.now)

	if logo := attachedLogo(logos, "example.com"); logo != sampleLogoURL {
		t.Fatalf("logo = %q", logo)
	}
	clock.current = clock.current.Add(senderLogoFoundLifetime - time.Second)
	if logo := attachedLogo(logos, "example.com"); logo != sampleLogoURL || fetcher.fetches != 1 || len(resolver.asked) != 1 {
		t.Fatalf("within a day: logo = %q, fetches = %d, lookups = %v", logo, fetcher.fetches, resolver.asked)
	}
	clock.current = clock.current.Add(time.Second)
	attachedLogo(logos, "example.com")
	if fetcher.fetches != 2 || len(resolver.asked) != 2 {
		t.Fatalf("after a day: fetches = %d, lookups = %v", fetcher.fetches, resolver.asked)
	}
}

func TestAMissIsHeldForSixHours(t *testing.T) {
	resolver := &fakeTXTResolver{}
	clock := &steppedClock{current: time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)}
	logos := NewSenderLogos(resolver, &fakeLogoFetcher{}, clock.now)

	attachedLogo(logos, "example.com")
	clock.current = clock.current.Add(senderLogoMissLifetime - time.Second)
	if logo := attachedLogo(logos, "example.com"); logo != "" || len(resolver.asked) != 1 {
		t.Fatalf("within six hours: logo = %q, lookups = %v", logo, resolver.asked)
	}
	clock.current = clock.current.Add(time.Second)
	attachedLogo(logos, "example.com")
	if len(resolver.asked) != 2 {
		t.Fatalf("after six hours: lookups = %v", resolver.asked)
	}
}

func TestASubdomainWithoutAnAssertionUsesItsOrganizationalDomain(t *testing.T) {
	resolver, fetcher := publishedSampleLogo()
	logos := NewSenderLogos(resolver, fetcher, time.Now)

	if logo := attachedLogo(logos, "news.example.com"); logo != sampleLogoURL {
		t.Fatalf("logo = %q, lookups = %v", logo, resolver.asked)
	}
	if want := []string{"default._bimi.news.example.com", "default._bimi.example.com"}; strings.Join(resolver.asked, ",") != strings.Join(want, ",") {
		t.Fatalf("lookups = %v, want %v", resolver.asked, want)
	}
}

func TestASubdomainThatDeclinesDoesNotFallBackToItsOrganizationalDomain(t *testing.T) {
	resolver, fetcher := publishedSampleLogo()
	resolver.records["default._bimi.news.example.com"] = []string{"v=BIMI1; l=;"}
	logos := NewSenderLogos(resolver, fetcher, time.Now)

	if logo := attachedLogo(logos, "news.example.com"); logo != "" || fetcher.fetches != 0 {
		t.Fatalf("logo = %q, fetches = %d", logo, fetcher.fetches)
	}
}

func TestALogoThatIsNotSVGIsNoLogo(t *testing.T) {
	resolver, fetcher := publishedSampleLogo()
	fetcher.documents["https://example.com/logo.svg"] = "<html>moved</html>"
	logos := NewSenderLogos(resolver, fetcher, time.Now)

	if logo := attachedLogo(logos, "example.com"); logo != "" {
		t.Fatalf("logo = %q", logo)
	}
}

func TestAMessageThatDidNotPassDMARCIsNeverLookedUp(t *testing.T) {
	resolver, fetcher := publishedSampleLogo()
	logos := NewSenderLogos(resolver, fetcher, time.Now)

	if logo := attachedLogo(logos, ""); logo != "" || len(resolver.asked) != 0 {
		t.Fatalf("logo = %q, lookups = %v", logo, resolver.asked)
	}
}

func TestTheLogoFetcherRefusesALoopbackHost(t *testing.T) {
	server := httptest.NewTLSServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, _ *http.Request) {
		_, _ = responseWriter.Write([]byte(sampleSVGLogo))
	}))
	defer server.Close()

	if _, errorValue := newHTTPSLogoFetcher().FetchLogo(context.Background(), server.URL+"/logo.svg"); errorValue == nil {
		t.Fatal("fetched a logo from a loopback address")
	}
}

func letterFromSampleSender(authenticationResults ...string) string {
	lines := append([]string{}, authenticationResults...)
	lines = append(lines,
		"From: Sample Sender <news@example.com>",
		"To: first@example.com",
		"Subject: Sample",
		"Content-Type: text/plain; charset=utf-8",
		"",
		"Body",
		"",
	)
	return letterOf(lines...)
}

func TestReadMessageCarriesTheLogoOfASenderThatPassedDMARC(t *testing.T) {
	cases := []struct {
		name   string
		letter string
		logo   string
	}{
		{
			name:   "provider says pass",
			letter: letterFromSampleSender("Authentication-Results: mx.example.net; dkim=pass header.i=@example.com; dmarc=pass header.from=example.com"),
			logo:   sampleLogoURL,
		},
		{
			name: "pass forged below the provider's fail",
			letter: letterFromSampleSender(
				"Authentication-Results: mx.example.net; dmarc=fail header.from=example.com",
				"Authentication-Results: mx.example.net; dmarc=pass header.from=example.com",
			),
		},
		{
			name:   "no Authentication-Results",
			letter: letterFromSampleSender(),
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			server := mailtest.Start(t, firstMailUser)
			server.DeliverLetter(t, firstMailUser.Username, "INBOX", testCase.letter)
			resolver, fetcher := publishedSampleLogo()
			backend := NewPooledBackend(NewSenderLogos(resolver, fetcher, time.Now))
			defer backend.Close()

			detail, errorValue := backend.ReadMessage(t.Context(), accountOn(server, firstMailUser), "INBOX", 1)
			if errorValue != nil {
				t.Fatal(errorValue)
			}
			if detail.SenderLogoURL != testCase.logo {
				t.Fatalf("sender logo URL = %q, want %q", detail.SenderLogoURL, testCase.logo)
			}
			document, errorValue := json.Marshal(detail)
			if errorValue != nil {
				t.Fatal(errorValue)
			}
			if hasField := strings.Contains(string(document), `"senderLogoURL":`); hasField != (testCase.logo != "") {
				t.Fatalf("answer %s carries senderLogoURL = %v", document, hasField)
			}
		})
	}
}
