package personaldata

import (
	"cmp"
	"slices"
)

const tokenEdge = '{'

type foundValue struct {
	span
	kind kind
}

func (masker Masker) valuesIn(text string) []foundValue {
	found := valuesOfKinds(masker.companyRuleKinds, text)
	text = withoutValues(text, found)
	if containsKeyMarker(text) {
		keys := valuesOfKinds(keyKinds, text)
		found = append(found, keys...)
		text = withoutValues(text, keys)
	}
	found = append(found, numbersIn(text)...)
	slices.SortFunc(found, func(first foundValue, second foundValue) int { return cmp.Compare(first.start, second.start) })
	return found
}

func valuesOfKinds(kinds []kind, text string) []foundValue {
	var found []foundValue
	for _, recognized := range kinds {
		var ofThisKind []foundValue
		for _, match := range recognized.pattern.FindAllStringIndex(text, -1) {
			if recognized.isValid(text[match[0]:match[1]]) {
				ofThisKind = append(ofThisKind, foundValue{span{match[0], match[1]}, recognized})
			}
		}
		found = append(found, ofThisKind...)
		text = withoutValues(text, ofThisKind)
	}
	return found
}

func numbersIn(text string) []foundValue {
	var found []foundValue
	readUntil := 0
	for start := 0; start < len(text); {
		if !isNumberCharacter(text[start]) {
			start++
			continue
		}
		end := endOfNumberRun(text, start)
		if digitCount(text[start:end]) >= fewestDigitsInAValue {
			from, to := widenedByOneRune(text, max(start, readUntil), end)
			from = max(from, readUntil)
			if numbers := valuesOfKinds(numberKinds, text[from:to]); len(numbers) > 0 {
				found = append(found, movedBy(from, numbers)...)
				readUntil = to
			}
		}
		start = end
	}
	return found
}

func movedBy(distance int, values []foundValue) []foundValue {
	moved := make([]foundValue, len(values))
	for index, value := range values {
		moved[index] = foundValue{span{value.start + distance, value.end + distance}, value.kind}
	}
	return moved
}

func withoutValues(text string, values []foundValue) string {
	if len(values) == 0 {
		return text
	}
	remaining := []byte(text)
	for _, value := range values {
		for position := value.start; position < value.end; position++ {
			remaining[position] = tokenEdge
		}
	}
	return string(remaining)
}
