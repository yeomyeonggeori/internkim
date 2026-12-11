package mail

import (
	"bytes"
	"io"
	"slices"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
	messagemail "github.com/emersion/go-message/mail"
)

type textPart struct {
	mediaType string
	path      []int
}

func readMessageDocument(imapClient *imapclient.Client, uid uint32, structure imap.BodyStructure) (parsedDocument, error) {
	parts := textPartsOf(structure)
	if len(parts) == 0 {
		return readWholeDocument(imapClient, uid)
	}
	document, isComplete, errorValue := readTextParts(imapClient, uid, parts)
	if errorValue != nil {
		return parsedDocument{}, errorValue
	}
	if !isComplete {
		return readWholeDocument(imapClient, uid)
	}
	return document, nil
}

func readWholeDocument(imapClient *imapclient.Client, uid uint32) (parsedDocument, error) {
	wholeSection := &imap.FetchItemBodySection{Peek: true}
	message, errorValue := fetchOneMessage(imapClient, uid, &imap.FetchOptions{
		UID:         true,
		BodySection: []*imap.FetchItemBodySection{wholeSection},
	})
	if errorValue != nil {
		return parsedDocument{}, errorValue
	}
	return ParseDocument(message.FindBodySection(wholeSection)), nil
}

func textPartsOf(structure imap.BodyStructure) []textPart {
	multipart, isMultipart := structure.(*imap.BodyStructureMultiPart)
	if !isMultipart || holdsDigest(multipart) {
		return nil
	}
	return firstPartOfEachTextType(leafPartsOf(multipart, nil))
}

func holdsDigest(structure imap.BodyStructure) bool {
	isDigest := false
	structure.Walk(func(_ []int, part imap.BodyStructure) bool {
		isDigest = isDigest || part.MediaType() == "multipart/digest"
		_, isMultipart := part.(*imap.BodyStructureMultiPart)
		return isMultipart
	})
	return isDigest
}

func leafPartsOf(multipart *imap.BodyStructureMultiPart, parentPath []int) []textPart {
	leaves := []textPart{}
	for index, child := range multipart.Children {
		childPath := append(slices.Clone(parentPath), index+1)
		if nested, isNested := child.(*imap.BodyStructureMultiPart); isNested {
			leaves = append(leaves, leafPartsOf(nested, childPath)...)
			continue
		}
		leaves = append(leaves, textPart{mediaType: child.MediaType(), path: childPath})
	}
	return leaves
}

func firstPartOfEachTextType(leaves []textPart) []textPart {
	chosen := []textPart{}
	for _, leaf := range leaves {
		if !isReadableTextType(leaf.mediaType) || hasPartOfType(chosen, leaf.mediaType) {
			continue
		}
		chosen = append(chosen, leaf)
	}
	return chosen
}

func isReadableTextType(mediaType string) bool {
	return mediaType == "text/plain" || mediaType == "text/html"
}

func hasPartOfType(parts []textPart, mediaType string) bool {
	return slices.ContainsFunc(parts, func(part textPart) bool { return part.mediaType == mediaType })
}

func readTextParts(imapClient *imapclient.Client, uid uint32, parts []textPart) (parsedDocument, bool, error) {
	message, errorValue := fetchOneMessage(imapClient, uid, &imap.FetchOptions{
		UID:         true,
		BodySection: textPartSections(parts),
	})
	if errorValue != nil {
		return parsedDocument{}, false, errorValue
	}
	document := parsedDocument{}
	for _, part := range parts {
		contentType, text, isDecoded := decodedTextPart(message, part.path)
		if !isDecoded || contentType != part.mediaType || text == "" {
			return parsedDocument{}, false, nil
		}
		document = document.withPart(contentType, text)
	}
	return document.withPlainTextFromHTML(), true, nil
}

func textPartSections(parts []textPart) []*imap.FetchItemBodySection {
	sections := []*imap.FetchItemBodySection{}
	for _, part := range parts {
		sections = append(sections, partHeaderSection(part.path), partBodySection(part.path))
	}
	return sections
}

func partHeaderSection(path []int) *imap.FetchItemBodySection {
	return &imap.FetchItemBodySection{Specifier: imap.PartSpecifierMIME, Part: path, Peek: true}
}

func partBodySection(path []int) *imap.FetchItemBodySection {
	return &imap.FetchItemBodySection{Part: path, Peek: true}
}

func decodedTextPart(message *imapclient.FetchMessageBuffer, path []int) (string, string, bool) {
	header := message.FindBodySection(partHeaderSection(path))
	body := message.FindBodySection(partBodySection(path))
	if header == nil || body == nil {
		return "", "", false
	}
	reader, errorValue := messagemail.CreateReader(io.MultiReader(bytes.NewReader(withBlankLineAfter(header)), bytes.NewReader(body)))
	if errorValue != nil {
		return "", "", false
	}
	defer reader.Close()
	part, errorValue := reader.NextPart()
	if errorValue != nil {
		return "", "", false
	}
	return partContentType(part), readPartText(part), true
}

func withBlankLineAfter(header []byte) []byte {
	return append(bytes.TrimRight(slices.Clone(header), "\r\n"), "\r\n\r\n"...)
}
