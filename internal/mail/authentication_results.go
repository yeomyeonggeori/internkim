package mail

import "strings"

type authenticationResultsToken struct {
	text     string
	isSymbol bool
}

type authenticationResult struct {
	method     string
	result     string
	properties map[string]string
}

func passesDMARCFor(authenticationResults string, fromDomain string) bool {
	for _, result := range parseAuthenticationResults(authenticationResults) {
		if result.method == "dmarc" && result.result == "pass" && isSameDomain(result.properties["header.from"], fromDomain) {
			return true
		}
	}
	return false
}

func isSameDomain(propertyValue string, fromDomain string) bool {
	_, domain, hasLocalPart := strings.Cut(propertyValue, "@")
	if !hasLocalPart {
		domain = propertyValue
	}
	normalized := normalizedDomain(domain)
	return normalized != "" && normalized == normalizedDomain(fromDomain)
}

func normalizedDomain(domain string) string {
	return strings.ToLower(strings.TrimSuffix(strings.TrimSpace(domain), "."))
}

func parseAuthenticationResults(value string) []authenticationResult {
	statements := splitAtSemicolons(authenticationResultsTokens(value))
	if len(statements) < 2 {
		return nil
	}
	results := []authenticationResult{}
	for _, statement := range statements[1:] {
		if result, isResult := parseResultStatement(statement); isResult {
			results = append(results, result)
		}
	}
	return results
}

func splitAtSemicolons(tokens []authenticationResultsToken) [][]authenticationResultsToken {
	statements := [][]authenticationResultsToken{{}}
	for _, token := range tokens {
		if token.isSymbol && token.text == ";" {
			statements = append(statements, []authenticationResultsToken{})
			continue
		}
		statements[len(statements)-1] = append(statements[len(statements)-1], token)
	}
	return statements
}

func parseResultStatement(statement []authenticationResultsToken) (authenticationResult, bool) {
	method, result, isAssignment := assignmentAt(statement, 0)
	if !isAssignment {
		return authenticationResult{}, false
	}
	methodName, _, _ := strings.Cut(method, "/")
	parsed := authenticationResult{
		method:     strings.ToLower(strings.TrimSpace(methodName)),
		result:     strings.ToLower(result),
		properties: map[string]string{},
	}
	for index := 3; index+2 < len(statement); index += 3 {
		key, value, isProperty := assignmentAt(statement, index)
		if !isProperty {
			break
		}
		parsed.properties[strings.ToLower(key)] = value
	}
	return parsed, true
}

func assignmentAt(statement []authenticationResultsToken, index int) (string, string, bool) {
	if index+2 >= len(statement) {
		return "", "", false
	}
	key, equals, value := statement[index], statement[index+1], statement[index+2]
	if key.isSymbol || value.isSymbol || !equals.isSymbol || equals.text != "=" {
		return "", "", false
	}
	return key.text, value.text, true
}

func authenticationResultsTokens(value string) []authenticationResultsToken {
	tokens := []authenticationResultsToken{}
	for index := 0; index < len(value); {
		character := value[index]
		switch {
		case character == ' ' || character == '\t' || character == '\r' || character == '\n':
			index++
		case character == '(':
			index = afterComment(value, index)
		case character == '"':
			text, next := quotedString(value, index)
			tokens = append(tokens, authenticationResultsToken{text: text})
			index = next
		case character == '=' || character == ';':
			tokens = append(tokens, authenticationResultsToken{text: string(character), isSymbol: true})
			index++
		default:
			text, next := bareWord(value, index)
			tokens = append(tokens, authenticationResultsToken{text: text})
			index = next
		}
	}
	return tokens
}

func afterComment(value string, start int) int {
	depth := 0
	for index := start; index < len(value); index++ {
		switch value[index] {
		case '\\':
			index++
		case '(':
			depth++
		case ')':
			depth--
			if depth == 0 {
				return index + 1
			}
		}
	}
	return len(value)
}

func quotedString(value string, start int) (string, int) {
	var text strings.Builder
	for index := start + 1; index < len(value); index++ {
		switch value[index] {
		case '\\':
			if index+1 < len(value) {
				index++
				text.WriteByte(value[index])
			}
		case '"':
			return text.String(), index + 1
		default:
			text.WriteByte(value[index])
		}
	}
	return text.String(), len(value)
}

func bareWord(value string, start int) (string, int) {
	end := start
	for end < len(value) && !strings.ContainsRune(" \t\r\n()\"=;", rune(value[end])) {
		end++
	}
	return value[start:end], end
}
