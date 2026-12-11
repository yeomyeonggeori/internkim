package mail

import "testing"

func TestBIMIRecordNamesAnHTTPSLogo(t *testing.T) {
	cases := []struct {
		name         string
		records      []string
		logoURL      string
		hasAssertion bool
	}{
		{
			name:         "assertion with a logo",
			records:      []string{"v=BIMI1; l=https://example.com/logo.svg; a=https://example.com/vmc.pem"},
			logoURL:      "https://example.com/logo.svg",
			hasAssertion: true,
		},
		{
			name:         "unrelated TXT records beside it",
			records:      []string{"v=spf1 -all", "v=BIMI1;l=https://example.com/logo.svg"},
			logoURL:      "https://example.com/logo.svg",
			hasAssertion: true,
		},
		{
			name:         "declined with an empty location",
			records:      []string{"v=BIMI1; l=; a=;"},
			hasAssertion: true,
		},
		{
			name:         "plain http location",
			records:      []string{"v=BIMI1; l=http://example.com/logo.svg"},
			hasAssertion: true,
		},
		{
			name:    "version not first",
			records: []string{"l=https://example.com/logo.svg; v=BIMI1"},
		},
		{
			name:    "another version",
			records: []string{"v=BIMI2; l=https://example.com/logo.svg"},
		},
		{
			name:    "two assertions",
			records: []string{"v=BIMI1; l=https://example.com/one.svg", "v=BIMI1; l=https://example.com/two.svg"},
		},
		{
			name: "nothing",
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			logoURL, hasAssertion := bimiLogoLocation(testCase.records)
			if logoURL != testCase.logoURL || hasAssertion != testCase.hasAssertion {
				t.Fatalf("logo = %q, assertion = %v; want %q, %v", logoURL, hasAssertion, testCase.logoURL, testCase.hasAssertion)
			}
		})
	}
}
