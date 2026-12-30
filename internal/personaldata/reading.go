package personaldata

import (
	"sort"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

type span struct {
	start int
	end   int
}

type escape struct {
	read    span
	written span
}

type reading struct {
	text    string
	escapes []escape
	written *reading
}

func readingsOf(text string) []*reading {
	readings := []*reading{{text: text}}
	for {
		decoded, isDecoded := readings[len(readings)-1].decoded()
		if !isDecoded {
			return readings
		}
		readings = append(readings, decoded)
	}
}

func (written *reading) decoded() (*reading, bool) {
	var text strings.Builder
	var escapes []escape
	copiedUntil := 0
	for position := nextBackslash(written.text, 0); position < len(written.text); {
		character, length := escapedCharacter(written.text[position:])
		if length == 0 {
			position = nextBackslash(written.text, position+1)
			continue
		}
		text.WriteString(written.text[copiedUntil:position])
		start := text.Len()
		text.WriteRune(character)
		copiedUntil = position + length
		escapes = append(escapes, escape{read: span{start, text.Len()}, written: span{position, copiedUntil}})
		position = nextBackslash(written.text, copiedUntil)
	}
	if len(escapes) == 0 {
		return nil, false
	}
	text.WriteString(written.text[copiedUntil:])
	return &reading{text: text.String(), escapes: escapes, written: written}, true
}

func (read *reading) writtenSpanOf(part span) span {
	if read.written == nil {
		return part
	}
	return read.written.writtenSpanOf(span{read.writtenOffsetOf(part.start), read.writtenOffsetOf(part.end)})
}

func (read *reading) writtenOffsetOf(offset int) int {
	passed := sort.Search(len(read.escapes), func(index int) bool { return read.escapes[index].read.end > offset })
	if passed == 0 {
		return offset
	}
	last := read.escapes[passed-1]
	return last.written.end + offset - last.read.end
}

func (read *reading) spanReadFrom(written span) span {
	if read.written == nil {
		return written
	}
	written = read.written.spanReadFrom(written)
	return span{read.firstOffsetReadFrom(written.start), read.lastOffsetReadFrom(written.end)}
}

func (read *reading) firstOffsetReadFrom(written int) int {
	last, isAfterAnEscape := read.lastEscapeStartingBefore(written)
	if !isAfterAnEscape {
		return written
	}
	return last.read.end + max(0, written-last.written.end)
}

func (read *reading) lastOffsetReadFrom(written int) int {
	last, isAfterAnEscape := read.lastEscapeStartingBefore(written)
	if !isAfterAnEscape {
		return written
	}
	if written < last.written.end {
		return last.read.start
	}
	return last.read.end + written - last.written.end
}

func (read *reading) lastEscapeStartingBefore(written int) (escape, bool) {
	count := sort.Search(len(read.escapes), func(index int) bool { return read.escapes[index].written.start >= written })
	if count == 0 {
		return escape{}, false
	}
	return read.escapes[count-1], true
}

func (read *reading) partsToReplace(within span) []span {
	var parts []span
	start := within.start
	for position := within.start; position < within.end; position++ {
		if !read.staysAsWritten(position) {
			continue
		}
		if start < position {
			parts = append(parts, span{start, position})
		}
		start = position + 1
	}
	if start < within.end {
		parts = append(parts, span{start, within.end})
	}
	return parts
}

func (read *reading) staysAsWritten(position int) bool {
	character := read.text[position]
	return mustBeEscaped(character) || character == '/' && read.isWrittenAsAnEscape(position)
}

func (read *reading) isWrittenAsAnEscape(position int) bool {
	written := read.writtenSpanOf(span{position, position + 1})
	return written.end-written.start > 1
}

func nextBackslash(text string, from int) int {
	if from >= len(text) {
		return len(text)
	}
	if distance := strings.IndexByte(text[from:], '\\'); distance >= 0 {
		return from + distance
	}
	return len(text)
}

// RFC 8259 §7 lists the escapes a JSON string may hold and the characters it
// must write as one.
var shortEscapes = map[byte]rune{'"': '"', '\\': '\\', '/': '/', 'b': '\b', 'f': '\f', 'n': '\n', 'r': '\r', 't': '\t'}

const codeUnitEscapeLength = len(`\uXXXX`)

func mustBeEscaped(character byte) bool {
	return character < ' ' || character == '"' || character == '\\'
}

func escapedCharacter(text string) (character rune, length int) {
	if len(text) < 2 {
		return 0, 0
	}
	if short, isShort := shortEscapes[text[1]]; isShort {
		return short, 2
	}
	unit, isUnit := escapedCodeUnit(text)
	if !isUnit {
		return 0, 0
	}
	if !utf16.IsSurrogate(unit) {
		return unit, codeUnitEscapeLength
	}
	second, _ := escapedCodeUnit(text[codeUnitEscapeLength:])
	if joined := utf16.DecodeRune(unit, second); joined != utf8.RuneError {
		return joined, 2 * codeUnitEscapeLength
	}
	return 0, 0
}

func escapedCodeUnit(text string) (rune, bool) {
	if len(text) < codeUnitEscapeLength || text[0] != '\\' || text[1] != 'u' {
		return 0, false
	}
	unit, errorValue := strconv.ParseUint(text[2:codeUnitEscapeLength], 16, 16)
	return rune(unit), errorValue == nil
}
