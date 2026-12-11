package mail

import (
	"net/url"
	"strings"

	"golang.org/x/net/html"
)

var elementsThatBreakALine = map[string]bool{
	"address": true, "article": true, "blockquote": true, "br": true, "div": true, "footer": true,
	"h1": true, "h2": true, "h3": true, "h4": true, "h5": true, "h6": true, "header": true, "hr": true,
	"li": true, "ol": true, "p": true, "pre": true, "section": true, "table": true, "tr": true, "ul": true,
}

var elementsWithoutReadableText = map[string]bool{"head": true, "script": true, "style": true, "template": true, "title": true}

type plainTextWriter struct {
	builder         strings.Builder
	unreadableDepth int
	linkAddress     string
}

func PlainTextOfHTML(document string) string {
	tokenizer := html.NewTokenizer(strings.NewReader(document))
	writer := plainTextWriter{}
	for {
		tokenType := tokenizer.Next()
		if tokenType == html.ErrorToken {
			return tidiedPlainText(writer.builder.String())
		}
		writer.take(tokenType, tokenizer.Token())
	}
}

func (writer *plainTextWriter) take(tokenType html.TokenType, token html.Token) {
	switch tokenType {
	case html.TextToken:
		if writer.unreadableDepth == 0 {
			writer.builder.WriteString(strings.Map(lineBreakAsSpace, token.Data))
		}
	case html.StartTagToken, html.SelfClosingTagToken:
		writer.open(token, tokenType == html.StartTagToken)
	case html.EndTagToken:
		writer.close(token)
	}
}

func (writer *plainTextWriter) open(token html.Token, holdsContent bool) {
	if elementsWithoutReadableText[token.Data] && holdsContent {
		writer.unreadableDepth++
	}
	if elementsThatBreakALine[token.Data] {
		writer.builder.WriteString("\n")
	}
	if token.Data == "a" {
		writer.linkAddress = attributeOf(token, "href")
	}
}

func (writer *plainTextWriter) close(token html.Token) {
	if elementsWithoutReadableText[token.Data] && writer.unreadableDepth > 0 {
		writer.unreadableDepth--
	}
	if elementsThatBreakALine[token.Data] {
		writer.builder.WriteString("\n")
	}
	if token.Data == "a" && strings.HasPrefix(writer.linkAddress, "http") {
		writer.builder.WriteString(" (" + writer.linkAddress + ")")
		writer.linkAddress = ""
	}
}

func attributeOf(token html.Token, name string) string {
	for _, attribute := range token.Attr {
		if attribute.Key == name {
			return strings.TrimSpace(attribute.Val)
		}
	}
	return ""
}

func lineBreakAsSpace(character rune) rune {
	if character == '\n' || character == '\r' || character == '\f' {
		return ' '
	}
	return character
}

func tidiedPlainText(text string) string {
	lines := []string{}
	for _, line := range strings.Split(text, "\n") {
		tidiedLine := strings.Join(strings.Fields(line), " ")
		if tidiedLine == "" && (len(lines) == 0 || lines[len(lines)-1] == "") {
			continue
		}
		lines = append(lines, tidiedLine)
	}
	return strings.TrimSpace(strings.Join(lines, "\n"))
}

func ContentIDsCitedBy(document string) map[string]bool {
	cited := map[string]bool{}
	tokenizer := html.NewTokenizer(strings.NewReader(document))
	for tokenType := tokenizer.Next(); tokenType != html.ErrorToken; tokenType = tokenizer.Next() {
		for _, attribute := range tokenizer.Token().Attr {
			if contentID, isCited := contentIDOfAddress(attribute.Val); isCited {
				cited[contentID] = true
			}
		}
	}
	return cited
}

func contentIDOfAddress(address string) (string, bool) {
	trimmedAddress := strings.TrimSpace(address)
	if len(trimmedAddress) < len("cid:") || !strings.EqualFold(trimmedAddress[:len("cid:")], "cid:") {
		return "", false
	}
	contentID, errorValue := url.PathUnescape(trimmedAddress[len("cid:"):])
	return contentID, errorValue == nil && contentID != ""
}
