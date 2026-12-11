package mail

import "bytes"

const maximumSenderLogoBytes = 32 * 1024

func isSVGLogo(document []byte) bool {
	return len(document) <= maximumSenderLogoBytes && hasSVGRoot(document)
}

func hasSVGRoot(document []byte) bool {
	rest, isWellFormed := afterProlog(bytes.TrimPrefix(document, []byte("\xef\xbb\xbf")))
	if !isWellFormed || !bytes.HasPrefix(rest, []byte("<svg")) {
		return false
	}
	afterName := rest[len("<svg"):]
	return len(afterName) > 0 && bytes.ContainsAny(afterName[:1], " \t\r\n/>")
}

func afterProlog(document []byte) ([]byte, bool) {
	rest := document
	for {
		rest = bytes.TrimLeft(rest, " \t\r\n")
		switch {
		case bytes.HasPrefix(rest, []byte("<?")):
			rest = afterTerminator(rest, "?>")
		case bytes.HasPrefix(rest, []byte("<!--")):
			rest = afterTerminator(rest, "-->")
		case bytes.HasPrefix(rest, []byte("<!DOCTYPE")):
			rest = afterDocumentType(rest)
		default:
			return rest, len(rest) > 0
		}
		if rest == nil {
			return nil, false
		}
	}
}

func afterDocumentType(rest []byte) []byte {
	closing := bytes.IndexByte(rest, '>')
	subset := bytes.IndexByte(rest, '[')
	if subset < 0 || (closing >= 0 && closing < subset) {
		return afterTerminator(rest, ">")
	}
	return afterTerminator(afterTerminator(rest[subset:], "]"), ">")
}

func afterTerminator(rest []byte, terminator string) []byte {
	index := bytes.Index(rest, []byte(terminator))
	if index < 0 {
		return nil
	}
	return rest[index+len(terminator):]
}
