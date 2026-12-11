package box

import "encoding/json"

type holdingAsEitherWebAnswers struct {
	HoldsTheCompany *bool  `json:"holdsTheCompany"`
	Role            string `json:"role"`
}

func whetherTheSessionHoldsTheCompany(answer []byte) (bool, error) {
	var answered holdingAsEitherWebAnswers
	if errorValue := json.Unmarshal(answer, &answered); errorValue != nil {
		return false, errorValue
	}
	if answered.HoldsTheCompany != nil {
		return *answered.HoldsTheCompany, nil
	}
	return answered.Role == "service", nil
}
