package mail

import (
	"strings"
	"testing"
)

const sampleSVGLogo = `<svg xmlns="http://www.w3.org/2000/svg" version="1.2" baseProfile="tiny-ps" viewBox="0 0 10 10"><title>Sample</title><rect width="10" height="10"/></svg>`

func TestOnlyAnSVGRootWithinTheSizeLimitBecomesALogo(t *testing.T) {
	cases := []struct {
		name     string
		document string
		isLogo   bool
	}{
		{name: "bare svg", document: sampleSVGLogo, isLogo: true},
		{name: "after a byte order mark, a prolog, a comment and a document type", document: "\xef\xbb\xbf  <?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!-- logo -->\n<!DOCTYPE svg PUBLIC \"-//W3C//DTD SVG 1.1//EN\" \"http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd\">\n" + sampleSVGLogo, isLogo: true},
		{name: "document type with an internal subset", document: "<!DOCTYPE svg [ <!ENTITY name \"value\"> ]>" + sampleSVGLogo, isLogo: true},
		{name: "html", document: "<html><body>" + sampleSVGLogo + "</body></html>"},
		{name: "element merely starting with svg", document: "<svgx/>"},
		{name: "unterminated prolog", document: "<?xml version=\"1.0\"" + sampleSVGLogo},
		{name: "png", document: "\x89PNG\r\n\x1a\n"},
		{name: "empty"},
		{name: "exactly the limit", document: sampleSVGLogo + strings.Repeat(" ", maximumSenderLogoBytes-len(sampleSVGLogo)), isLogo: true},
		{name: "one byte over the limit", document: sampleSVGLogo + strings.Repeat(" ", maximumSenderLogoBytes-len(sampleSVGLogo)+1)},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			if isLogo := isSVGLogo([]byte(testCase.document)); isLogo != testCase.isLogo {
				t.Fatalf("is logo = %v, want %v", isLogo, testCase.isLogo)
			}
		})
	}
}
