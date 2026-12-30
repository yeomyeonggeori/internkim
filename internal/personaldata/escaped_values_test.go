package personaldata

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

var valuesAModelMustNotSee = []string{
	"010-1234-5678",
	"+82-10-1234-5678",
	"+1 (415) 555-2671",
	"900101-1234567",
	"4111 1111 1111 1111",
	"ik_" + strings.Repeat("0123456789abcdef", 4),
}

func asJSONText(t *testing.T, text string, depth int) string {
	t.Helper()
	for range depth {
		document, errorValue := json.Marshal(map[string]string{"text": text})
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		text = string(document)
	}
	return text
}

func fromJSONText(t *testing.T, text string, depth int) string {
	t.Helper()
	for range depth {
		var document map[string]string
		if errorValue := json.Unmarshal([]byte(text), &document); errorValue != nil {
			t.Fatalf("%s is no longer JSON: %v", text, errorValue)
		}
		text = document["text"]
	}
	return text
}

func withEveryCharacterEscaped(text string) string {
	var escaped strings.Builder
	for _, character := range text {
		fmt.Fprintf(&escaped, "\\u%04x", character)
	}
	return escaped.String()
}

func TestAValueIsMaskedBesideAnyCharacterAtAnyDepthOfJSON(t *testing.T) {
	for _, value := range valuesAModelMustNotSee {
		for _, beside := range []string{"\n", "\t", "\r", "\b", "\f", "\"", "\\", "/", "<", "&", "\x01", " ", "호"} {
			text := "이샘플" + beside + value + beside + "끝"
			for depth := range 4 {
				written := asJSONText(t, text, depth)
				substitutions := NewSubstitutions()
				masked := NewMasker().MaskText(written, substitutions)
				if seen := fromJSONText(t, masked, depth); strings.Contains(seen, value) || len(anyToken.FindAllString(seen, -1)) != 1 {
					t.Errorf("%q written %d deep reached the model as %s", text, depth, masked)
				}
				if restored := fromJSONText(t, substitutions.UnmaskText(masked), depth); restored != text {
					t.Errorf("%q written %d deep came back as %q", text, depth, restored)
				}
			}
		}
	}
}

func TestAValueWrittenInEscapesIsMasked(t *testing.T) {
	for _, value := range valuesAModelMustNotSee {
		document := `{"content":"` + withEveryCharacterEscaped("번호 "+value) + `"}`
		nested, _ := json.Marshal(map[string]string{"arguments": document})
		for _, body := range []string{document, string(nested)} {
			masked, substitutions := maskedOnce(t, NewMasker(), body)
			token := anyToken.FindString(masked)
			if token == "" || substitutions.UnmaskText(token) != value {
				t.Errorf("%q written in escapes reached the model as %s", value, masked)
			}
		}
	}
}

func TestAValueIsMaskedInJSONThatWasCutShort(t *testing.T) {
	written := asJSONText(t, "이샘플\n010-1234-5678\n박예시", 2)
	cut := "bash " + written[:strings.Index(written, "5678")+len("5678")]
	if masked := NewMasker().MaskText(cut, NewSubstitutions()); strings.Contains(masked, "1234-5678") {
		t.Fatalf("the number reached the model as %s", masked)
	}
}

func TestAMaskedValueNeverHoldsACharacterJSONWritesAsAnEscape(t *testing.T) {
	masker, refusals := NewMasker().WithCompanyRules([]CompanyRule{{Name: "contract", Pattern: `계약번호\s*"?\d+"?`}})
	if len(refusals) > 0 {
		t.Fatal(refusals)
	}
	text := "계약번호\n\"4821\" 확인"
	for depth := range 3 {
		substitutions := NewSubstitutions()
		masked := masker.MaskText(asJSONText(t, text, depth), substitutions)
		if strings.Contains(masked, "4821") || strings.Contains(masked, "계약번호") {
			t.Fatalf("the contract number reached the model as %s", masked)
		}
		for _, token := range anyToken.FindAllString(masked, -1) {
			answer := asJSONText(t, "", 1)
			answer = strings.Replace(answer, `""`, `"`+token+`"`, 1)
			fromJSONText(t, substitutions.UnmaskText(answer), 1)
		}
		if restored := fromJSONText(t, substitutions.UnmaskText(masked), depth); restored != text {
			t.Fatalf("%q written %d deep came back as %q", text, depth, restored)
		}
	}
}

func TestASlashWrittenAsAnEscapeComesBackAsWritten(t *testing.T) {
	masker, _ := NewMasker().WithCompanyRules([]CompanyRule{{Name: "intranet", Pattern: `https://intranet[^\s"]*`}})
	text := `sed 's/https:\/\/intranet.example.com\/pay/x/'`
	substitutions := NewSubstitutions()
	masked := masker.MaskText(text, substitutions)
	if strings.Contains(masked, "intranet") {
		t.Fatalf("the address reached the model as %s", masked)
	}
	if restored := substitutions.UnmaskText(masked); restored != text {
		t.Fatalf("the command came back as %s", restored)
	}
}

func TestARuleMayNameTextThatOnlyLooksLikeAnEscape(t *testing.T) {
	masker, _ := NewMasker().WithCompanyRules([]CompanyRule{{Name: "share", Pattern: `C:\\\\new\\\\[a-z]+`}})
	substitutions := NewSubstitutions()
	masked := masker.MaskText(`열어 줘 C:\\new\\budget 부탁해`, substitutions)
	if strings.Contains(masked, "budget") || !strings.HasSuffix(masked, " 부탁해") {
		t.Fatalf("the path reached the model as %s", masked)
	}
	if restored := substitutions.UnmaskText(masked); restored != `열어 줘 C:\\new\\budget 부탁해` {
		t.Fatalf("the path came back as %s", restored)
	}
}
