package mail

import "errors"

type Refusal struct {
	Status int
	Reason string
}

func (refusal Refusal) Error() string {
	return refusal.Reason
}

func RefusalStatus(errorValue error) (int, bool) {
	var refusal Refusal
	if !errors.As(errorValue, &refusal) {
		return 0, false
	}
	return refusal.Status, true
}
