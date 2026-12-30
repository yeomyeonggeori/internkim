package personaldata

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"regexp"
	"slices"
	"strings"
)

const (
	shortestTokenDigest  = 8
	fewestDigitsInAValue = 9
)

const HiddenValueMarker = "{{hidden}}"

var tokenPattern = regexp.MustCompile(`\{\{[A-Za-z]+:[0-9a-f]{8,64}\}\}`)

type Masker struct {
	key              []byte
	companyRuleKinds []kind
}

func NewMasker() Masker {
	key := make([]byte, 32)
	rand.Read(key)
	return Masker{key: key}
}

type Substitutions struct {
	valueByToken      map[string]string
	identityByToken   map[string]string
	maskedCountByKind map[string]int
	restoredCount     int
	inventedCount     int
}

func NewSubstitutions() *Substitutions {
	return &Substitutions{valueByToken: map[string]string{}, identityByToken: map[string]string{}, maskedCountByKind: map[string]int{}}
}

func (masker Masker) MaskText(text string, substitutions *Substitutions) string {
	readings := readingsOf(text)
	for depth := len(readings) - 1; depth >= 0; depth = min(depth, len(readings)) - 1 {
		found := masker.valuesIn(readings[depth].text)
		if len(found) == 0 {
			continue
		}
		text = masker.withTokens(readings, depth, found, substitutions)
		readings = readingsOf(text)
	}
	return text
}

func (masker Masker) withTokens(readings []*reading, depth int, found []foundValue, substitutions *Substitutions) string {
	written, deepest := readings[0].text, readings[len(readings)-1]
	var masked strings.Builder
	copiedUntil := 0
	for _, value := range found {
		substitutions.maskedCountByKind[value.kind.name]++
		for _, part := range deepest.partsToReplace(deepest.spanReadFrom(readings[depth].writtenSpanOf(value.span))) {
			replaced := deepest.writtenSpanOf(part)
			masked.WriteString(written[copiedUntil:replaced.start])
			masked.WriteString(masker.tokenFor(value.kind, deepest.text[part.start:part.end], substitutions))
			copiedUntil = replaced.end
		}
	}
	masked.WriteString(written[copiedUntil:])
	return masked.String()
}

func (masker Masker) tokenFor(recognized kind, value string, substitutions *Substitutions) string {
	identity := recognized.identity(value)
	digest := masker.digestOf(recognized.name + "\x00" + identity)
	for length := shortestTokenDigest; ; length += 2 {
		token := "{{" + recognized.name + ":" + digest[:length] + "}}"
		recordedIdentity, isTaken := substitutions.identityByToken[token]
		if !isTaken {
			substitutions.identityByToken[token] = identity
			substitutions.valueByToken[token] = value
			return token
		}
		if recordedIdentity == identity {
			return token
		}
	}
}

func (masker Masker) digestOf(text string) string {
	mac := hmac.New(sha256.New, masker.key)
	mac.Write([]byte(text))
	return hex.EncodeToString(mac.Sum(nil))
}

func HideTokens(text string) string {
	return tokenPattern.ReplaceAllString(text, HiddenValueMarker)
}

func (substitutions *Substitutions) IsEmpty() bool {
	return len(substitutions.valueByToken) == 0
}

func (substitutions *Substitutions) UnmaskText(text string) string {
	if !strings.Contains(text, "{{") {
		return text
	}
	return tokenPattern.ReplaceAllStringFunc(text, func(token string) string {
		value, isKnown := substitutions.valueByToken[token]
		if !isKnown {
			substitutions.inventedCount++
			return token
		}
		substitutions.restoredCount++
		return value
	})
}

func (substitutions *Substitutions) MaskedSummary() string {
	names := make([]string, 0, len(substitutions.maskedCountByKind))
	for name := range substitutions.maskedCountByKind {
		names = append(names, name)
	}
	slices.Sort(names)
	parts := make([]string, 0, len(names))
	for _, name := range names {
		parts = append(parts, fmt.Sprintf("%s=%d", name, substitutions.maskedCountByKind[name]))
	}
	return strings.Join(parts, " ")
}

func (substitutions *Substitutions) RestoredSummary() string {
	return fmt.Sprintf("restored=%d invented=%d", substitutions.restoredCount, substitutions.inventedCount)
}
