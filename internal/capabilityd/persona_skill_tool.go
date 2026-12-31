package capabilityd

import (
	"cmp"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	personaSkillListToolName     = "persona_skill_list"
	personaSkillListAdmindPath   = "/skills/api"
	personaSkillListDefaultLimit = 50
	personaSkillListMaximumLimit = 100

	personaLearnedSkillGetToolName = "persona_learned_skill_get"
)

type personaSkillListInput struct {
	Limit  int    `json:"limit"`
	Cursor string `json:"cursor"`
}

type personaSkill struct {
	Name                        string   `json:"name"`
	Description                 string   `json:"description,omitempty"`
	Path                        string   `json:"path"`
	IsLoaded                    bool     `json:"isLoaded"`
	ToolReferences              []string `json:"toolReferences,omitempty"`
	MissingEnvironmentVariables []string `json:"missingEnvironmentVariables,omitempty"`
	MissingAnyFilePaths         []string `json:"missingAnyFilePaths,omitempty"`
}

type personaSkillPage struct {
	Skills     []personaSkill `json:"skills"`
	TotalCount int            `json:"totalCount"`
	NextCursor string         `json:"nextCursor,omitempty"`
}

func (service Service) invokePersonaSkillListTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	input, afterPath, errorValue := decodePersonaSkillListInput(request.Input)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error())), nil
	}
	httpRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, admindRequesterURL(personaSkillListAdmindPath), nil)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return service.answerAdmindRequesterTool(request, httpRequest, func(inventory json.RawMessage) (json.RawMessage, error) {
		skills, errorValue := personaSkillsIn(inventory)
		if errorValue != nil {
			return nil, errorValue
		}
		return json.Marshal(pageOfPersonaSkills(skills, afterPath, input.Limit))
	})
}

func decodePersonaSkillListInput(document json.RawMessage) (personaSkillListInput, string, error) {
	var input personaSkillListInput
	if errorValue := json.Unmarshal(emptyObjectIfBlank(document), &input); errorValue != nil {
		return input, "", errorValue
	}
	if input.Limit < 0 || input.Limit > personaSkillListMaximumLimit {
		return input, "", errors.New("limit must be between 1 and 100")
	}
	if input.Limit == 0 {
		input.Limit = personaSkillListDefaultLimit
	}
	afterPath, errorValue := base64.RawURLEncoding.DecodeString(input.Cursor)
	if errorValue != nil {
		return input, "", errors.New("cursor is not one a persona_skill_list result gave; omit it to start from the first page")
	}
	return input, string(afterPath), nil
}

func personaSkillsIn(inventory json.RawMessage) ([]personaSkill, error) {
	var document struct {
		Skills            []personaSkill `json:"skills"`
		UnavailableSkills []personaSkill `json:"unavailableSkills"`
	}
	if errorValue := json.Unmarshal(inventory, &document); errorValue != nil {
		return nil, fmt.Errorf("the skill inventory admind answered is not JSON: %w", errorValue)
	}
	for index := range document.Skills {
		document.Skills[index].IsLoaded = true
	}
	skills := append(document.Skills, document.UnavailableSkills...)
	slices.SortStableFunc(skills, func(left personaSkill, right personaSkill) int { return cmp.Compare(left.Path, right.Path) })
	return skills, nil
}

func pageOfPersonaSkills(skills []personaSkill, afterPath string, limit int) personaSkillPage {
	remaining := slices.DeleteFunc(slices.Clone(skills), func(skill personaSkill) bool { return afterPath != "" && skill.Path <= afterPath })
	page := personaSkillPage{Skills: append([]personaSkill{}, remaining...), TotalCount: len(skills)}
	if len(remaining) > limit {
		page.Skills = remaining[:limit]
		page.NextCursor = base64.RawURLEncoding.EncodeToString([]byte(remaining[limit-1].Path))
	}
	return page
}

func (service Service) invokePersonaLearnedSkillGetTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input struct {
		ID string `json:"id"`
	}
	if errorValue := json.Unmarshal(emptyObjectIfBlank(request.Input), &input); errorValue != nil || input.ID == "" {
		return personaLearningRefusal(request, http.StatusBadRequest, "a learned skill is read by its id"), nil
	}
	httpRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, admindRequesterURL(learnedSkillActionAdmindPrefix+url.PathEscape(input.ID)+"?includeHistory=true"), nil)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return service.answerAdmindRequesterTool(request, httpRequest, learnedSkillVersionsIn)
}

func learnedSkillVersionsIn(answer json.RawMessage) (json.RawMessage, error) {
	var recorded struct {
		Skills []map[string]any `json:"skills"`
	}
	if errorValue := json.Unmarshal(answer, &recorded); errorValue != nil {
		return nil, fmt.Errorf("the learned skill admind answered is not JSON: %w", errorValue)
	}
	slices.SortStableFunc(recorded.Skills, func(left map[string]any, right map[string]any) int {
		return cmp.Compare(versionNumberOf(right), versionNumberOf(left))
	})
	return json.Marshal(map[string]any{"versions": recorded.Skills})
}

func versionNumberOf(skill map[string]any) float64 {
	version, _ := skill["version"].(float64)
	return version
}
