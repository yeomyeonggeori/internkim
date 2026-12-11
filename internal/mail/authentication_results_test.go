package mail

import "testing"

func authenticationResultsHeader(lines ...string) []byte {
	return []byte(letterOf(lines...) + "\r\n")
}

func passesDMARCInHeader(header []byte, fromDomain string) bool {
	topmost, isPresent := topmostAuthenticationResults(header)
	return isPresent && passesDMARCFor(topmost, fromDomain)
}

func TestDMARCJudgementReadsOnlyTheTopmostAuthenticationResults(t *testing.T) {
	cases := []struct {
		name       string
		header     []byte
		fromDomain string
		passes     bool
	}{
		{
			name: "pass for the From domain",
			header: authenticationResultsHeader(
				"Authentication-Results: mx.example.net;",
				"       dkim=pass header.i=@example.com header.s=selector1;",
				"       spf=pass (example.net: domain of bounce@example.com designates 192.0.2.1 as permitted sender) smtp.mailfrom=bounce@example.com;",
				"       dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=example.com",
			),
			fromDomain: "example.com",
			passes:     true,
		},
		{
			name:       "header.from compared without case",
			header:     authenticationResultsHeader("Authentication-Results: mx.example.net; DMARC=Pass header.from=\"Example.COM\""),
			fromDomain: "example.com",
			passes:     true,
		},
		{
			name:       "fail",
			header:     authenticationResultsHeader("Authentication-Results: mx.example.net; dmarc=fail (p=NONE) header.from=example.com"),
			fromDomain: "example.com",
		},
		{
			name:       "no Authentication-Results at all",
			header:     nil,
			fromDomain: "example.com",
		},
		{
			name:       "no result",
			header:     authenticationResultsHeader("Authentication-Results: mx.example.net; none"),
			fromDomain: "example.com",
		},
		{
			name: "a forged pass below the provider's fail",
			header: authenticationResultsHeader(
				"Authentication-Results: mx.example.net; dmarc=fail header.from=example.com",
				"Authentication-Results: mx.example.net; dmarc=pass header.from=example.com",
			),
			fromDomain: "example.com",
		},
		{
			name: "the provider's pass above an older fail",
			header: authenticationResultsHeader(
				"Authentication-Results: mx.example.net; dmarc=pass header.from=example.com",
				"Authentication-Results: relay.example.org; dmarc=fail header.from=example.com",
			),
			fromDomain: "example.com",
			passes:     true,
		},
		{
			name:       "pass for another domain",
			header:     authenticationResultsHeader("Authentication-Results: mx.example.net; dmarc=pass header.from=example.org"),
			fromDomain: "example.com",
		},
		{
			name:       "pass for a subdomain of the From domain",
			header:     authenticationResultsHeader("Authentication-Results: mx.example.net; dmarc=pass header.from=mail.example.com"),
			fromDomain: "example.com",
		},
		{
			name:       "pass hidden in a comment",
			header:     authenticationResultsHeader("Authentication-Results: mx.example.net; dmarc=fail (dmarc=pass header.from=example.com) header.from=example.com"),
			fromDomain: "example.com",
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			if passes := passesDMARCInHeader(testCase.header, testCase.fromDomain); passes != testCase.passes {
				t.Fatalf("passes = %v, want %v", passes, testCase.passes)
			}
		})
	}
}
