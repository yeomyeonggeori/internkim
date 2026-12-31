package capabilityd

import (
	"context"
	"log"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/agentname"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const unnamedAccountLength = 8

type messengerPersonShown struct {
	PersonID string `json:"personID,omitempty"`
	Name     string `json:"name"`
}

type messengerNames struct {
	personOfAccount  map[string]directoryPerson
	agentAccount     string
	responseLanguage string
}

func messengerAccountKey(account string) string {
	return strings.ToLower(strings.TrimSpace(account))
}

func (service Service) messengerNamesIn(people []directoryPerson, agentAccount string, responseLanguage string) messengerNames {
	personOfAccount := make(map[string]directoryPerson, len(people))
	for _, person := range people {
		if account := messengerAccountKey(person.Messenger[service.companyMessenger()]); account != "" {
			personOfAccount[account] = person
		}
	}
	return messengerNames{personOfAccount: personOfAccount, agentAccount: messengerAccountKey(agentAccount), responseLanguage: responseLanguage}
}

func (names messengerNames) shown(account string) messengerPersonShown {
	key := messengerAccountKey(account)
	if key != "" && key == names.agentAccount {
		return messengerPersonShown{Name: agentname.Primary}
	}
	if person, isKnown := names.personOfAccount[key]; isKnown {
		shown := shownPerson(person, names.responseLanguage)
		return messengerPersonShown{PersonID: shown.PersonID, Name: shown.Name}
	}
	return messengerPersonShown{Name: key[:min(len(key), unnamedAccountLength)]}
}

func (names messengerNames) shownAll(accounts []string) []messengerPersonShown {
	shown := make([]messengerPersonShown, 0, len(accounts))
	for _, account := range accounts {
		shown = append(shown, names.shown(account))
	}
	return shown
}

func (service Service) directoryAsked(ctx context.Context) <-chan directoryAnswer {
	directory := make(chan directoryAnswer, 1)
	go func() {
		people, errorValue := service.directoryPeople(ctx)
		directory <- directoryAnswer{people: people, errorValue: errorValue}
	}()
	return directory
}

func (service Service) namesOnceAnswered(directory <-chan directoryAnswer, agentAccount string, request capabilities.ToolInvokeRequest) messengerNames {
	answered := <-directory
	if answered.errorValue != nil {
		log.Printf("tool.%s.names_unavailable: messages are answered without the names of who wrote them: %v", request.ToolName, answered.errorValue)
	}
	return service.messengerNamesIn(answered.people, agentAccount, request.Context.ResponseLanguage)
}
