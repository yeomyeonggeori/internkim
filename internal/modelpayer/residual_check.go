package modelpayer

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/personaldata"
)

const (
	residualPersonalDataPath = "/api/agent/residual-personal-data"
	residualCheckTimeout     = 10 * time.Second
)

type residualCheckAnswer struct {
	Model       string   `json:"model"`
	Probability *float64 `json:"probability"`
}

type chatMessage struct {
	Role    string          `json:"role"`
	Content json.RawMessage `json:"content"`
}

type contentPart struct {
	Text string `json:"text"`
}

func (router *Router) checkWhatMaskingLeft(path string, maskedBody []byte) {
	if strings.TrimSpace(router.configuration.AppURL) == "" {
		return
	}
	newestInput := personaldata.HideTokens(newestInputOf(maskedBody))
	if strings.TrimSpace(newestInput) == "" {
		return
	}
	go router.logResidualPersonalData(path, newestInput)
}

func (router *Router) logResidualPersonalData(path string, text string) {
	answer, errorValue := router.askResidualPersonalData(text)
	if errorValue != nil {
		log.Printf("model_route.residual_check_failed: path=%s characters=%d: %v", path, len(text), errorValue)
		return
	}
	log.Printf("model_route.residual_personal_data: path=%s characters=%d probability=%.3f model=%s", path, len(text), *answer.Probability, answer.Model)
}

func (router *Router) askResidualPersonalData(text string) (residualCheckAnswer, error) {
	credential, errorValue := os.ReadFile(router.configuration.CredentialPath)
	if errorValue != nil {
		return residualCheckAnswer{}, fmt.Errorf("reading this computer's credential: %w", errorValue)
	}
	payload, errorValue := json.Marshal(map[string]string{"text": text})
	if errorValue != nil {
		return residualCheckAnswer{}, errorValue
	}
	ctx, cancel := context.WithTimeout(context.Background(), residualCheckTimeout)
	defer cancel()
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost,
		strings.TrimSuffix(router.configuration.AppURL, "/")+residualPersonalDataPath, bytes.NewReader(payload))
	if errorValue != nil {
		return residualCheckAnswer{}, errorValue
	}
	request.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(credential)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	return answerOf(http.DefaultClient.Do(request))
}

func answerOf(response *http.Response, errorValue error) (residualCheckAnswer, error) {
	if errorValue != nil {
		return residualCheckAnswer{}, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return residualCheckAnswer{}, fmt.Errorf("the web app answered %s", response.Status)
	}
	var answer residualCheckAnswer
	if errorValue := json.NewDecoder(response.Body).Decode(&answer); errorValue != nil {
		return residualCheckAnswer{}, fmt.Errorf("reading the web app's answer: %w", errorValue)
	}
	if answer.Probability == nil {
		return residualCheckAnswer{}, fmt.Errorf("the web app answered without a probability")
	}
	return answer, nil
}

func newestInputOf(body []byte) string {
	var call struct {
		Messages []chatMessage `json:"messages"`
	}
	if json.Unmarshal(body, &call) != nil {
		return ""
	}
	var texts []string
	for _, message := range messagesAfterTheLastAnswer(call.Messages) {
		texts = append(texts, textsOf(message.Content)...)
	}
	return strings.Join(texts, "\n")
}

func messagesAfterTheLastAnswer(messages []chatMessage) []chatMessage {
	for position := len(messages) - 1; position >= 0; position-- {
		if messages[position].Role == "assistant" {
			return messages[position+1:]
		}
	}
	return messages
}

func textsOf(content json.RawMessage) []string {
	var text string
	if json.Unmarshal(content, &text) == nil {
		return []string{text}
	}
	var parts []contentPart
	if json.Unmarshal(content, &parts) != nil {
		return nil
	}
	texts := make([]string, 0, len(parts))
	for _, part := range parts {
		if part.Text != "" {
			texts = append(texts, part.Text)
		}
	}
	return texts
}
