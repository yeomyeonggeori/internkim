package box

import (
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"html/template"
	"strings"
)

//go:embed pairing_page.css
var pairingPageStyle string

//go:embed pairing_page.js
var pairingPageScript string

//go:embed pairing_page.html
var pairingPageMarkup string

var pairingPagePolicy = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; style-src " +
	policyHashOf(pairingPageStyle) + "; script-src " + policyHashOf(pairingPageScript)

var pairingPageTemplate = template.Must(template.New("pairing page").Funcs(template.FuncMap{
	"style":  func() template.CSS { return template.CSS(pairingPageStyle) },
	"script": func() template.JS { return template.JS(pairingPageScript) },
}).Parse(pairingPageMarkup))

type pairingPageView struct {
	Text        pairingPageText
	Fingerprint string
	Shown       *PairingCode
	HandOver    template.URL
}

type pairingPageText struct {
	Language string
	Title    string
	Box      string
	Until    string
	Copy     string
	Copied   string
	HandOver string
	NoCode   string
}

var koreanPairingPageText = pairingPageText{
	Language: "ko",
	Title:    "김미니 연결 코드",
	Box:      "김미니",
	Until:    "%s까지 쓸 수 있습니다.",
	Copy:     "복사",
	Copied:   "복사됨",
	HandOver: "코드 전달하기",
	NoCode:   "지금은 코드가 없습니다. 1분 안에 새 코드가 나옵니다. 이 페이지를 새로고침하세요.",
}

var englishPairingPageText = pairingPageText{
	Language: "en",
	Title:    "KimMini connection code",
	Box:      "KimMini",
	Until:    "Good until %s.",
	Copy:     "Copy",
	Copied:   "Copied",
	HandOver: "Send code",
	NoCode:   "There is no code right now. A new one arrives within a minute; reload this page.",
}

func pairingPageTextFor(acceptLanguage string) pairingPageText {
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(acceptLanguage)), "ko") {
		return koreanPairingPageText
	}
	return englishPairingPageText
}

func policyHashOf(source string) string {
	digest := sha256.Sum256([]byte(source))
	return "'sha256-" + base64.StdEncoding.EncodeToString(digest[:]) + "'"
}
