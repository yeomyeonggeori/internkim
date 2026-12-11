package mail

import (
	"context"
	"net"
	"sync"
	"time"

	"golang.org/x/net/publicsuffix"
)

const (
	senderLogoFoundLifetime = 24 * time.Hour
	senderLogoMissLifetime  = 6 * time.Hour
	bimiLookupTimeout       = time.Second
	senderLogoFetchTimeout  = 2 * time.Second
)

type TXTResolver interface {
	LookupTXT(ctx context.Context, name string) ([]string, error)
}

type LogoFetcher interface {
	FetchLogo(ctx context.Context, logoURL string) ([]byte, error)
}

type SenderLogos struct {
	resolver TXTResolver
	fetcher  LogoFetcher
	now      func() time.Time
	mutex    sync.Mutex
	held     map[string]heldSenderLogo
}

type heldSenderLogo struct {
	logoURL   string
	expiresAt time.Time
}

func NewSenderLogos(resolver TXTResolver, fetcher LogoFetcher, now func() time.Time) *SenderLogos {
	return &SenderLogos{resolver: resolver, fetcher: fetcher, now: now, held: map[string]heldSenderLogo{}}
}

func NewInternetSenderLogos() *SenderLogos {
	return NewSenderLogos(&net.Resolver{}, newHTTPSLogoFetcher(), time.Now)
}

func (logos *SenderLogos) Attach(ctx context.Context, detail MessageDetailResponse) MessageDetailResponse {
	if logos == nil || detail.DMARCPassedDomain == "" {
		return detail
	}
	detail.SenderLogoURL = logos.logoFor(ctx, detail.DMARCPassedDomain)
	return detail
}

func (logos *SenderLogos) logoFor(ctx context.Context, domain string) string {
	if logoURL, isHeld := logos.heldLogo(domain); isHeld {
		return logoURL
	}
	logoURL := logos.lookUpLogo(context.WithoutCancel(ctx), domain)
	logos.hold(domain, logoURL)
	return logoURL
}

func (logos *SenderLogos) heldLogo(domain string) (string, bool) {
	logos.mutex.Lock()
	defer logos.mutex.Unlock()
	held, isHeld := logos.held[domain]
	if !isHeld || !logos.now().Before(held.expiresAt) {
		return "", false
	}
	return held.logoURL, true
}

func (logos *SenderLogos) hold(domain string, logoURL string) {
	lifetime := senderLogoMissLifetime
	if logoURL != "" {
		lifetime = senderLogoFoundLifetime
	}
	logos.mutex.Lock()
	defer logos.mutex.Unlock()
	now := logos.now()
	for heldDomain, held := range logos.held {
		if !now.Before(held.expiresAt) {
			delete(logos.held, heldDomain)
		}
	}
	logos.held[domain] = heldSenderLogo{logoURL: logoURL, expiresAt: now.Add(lifetime)}
}

func (logos *SenderLogos) lookUpLogo(ctx context.Context, domain string) string {
	logoURL := logos.assertedLogoURL(ctx, domain)
	if logoURL == "" {
		return ""
	}
	fetchContext, cancel := context.WithTimeout(ctx, senderLogoFetchTimeout)
	defer cancel()
	document, errorValue := logos.fetcher.FetchLogo(fetchContext, logoURL)
	if errorValue != nil || !isSVGLogo(document) {
		return ""
	}
	return logoURL
}

func (logos *SenderLogos) assertedLogoURL(ctx context.Context, domain string) string {
	for _, assertionDomain := range bimiAssertionDomains(domain) {
		if logoURL, hasAssertion := logos.assertionAt(ctx, assertionDomain); hasAssertion {
			return logoURL
		}
	}
	return ""
}

func (logos *SenderLogos) assertionAt(ctx context.Context, domain string) (string, bool) {
	lookupContext, cancel := context.WithTimeout(ctx, bimiLookupTimeout)
	defer cancel()
	records, errorValue := logos.resolver.LookupTXT(lookupContext, "default._bimi."+domain)
	if errorValue != nil {
		return "", false
	}
	return bimiLogoLocation(records)
}

func bimiAssertionDomains(domain string) []string {
	organizationalDomain, errorValue := publicsuffix.EffectiveTLDPlusOne(domain)
	if errorValue != nil || organizationalDomain == domain {
		return []string{domain}
	}
	return []string{domain, organizationalDomain}
}
