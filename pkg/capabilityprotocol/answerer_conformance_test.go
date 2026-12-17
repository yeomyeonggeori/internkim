package capabilityprotocol

import (
	"encoding/json"
	"reflect"
	"sort"
	"testing"
)

func TestTheAnswerersAreTheOnesTheDescriptorSchemaNames(t *testing.T) {
	document, errorValue := generatedCatalogFiles.ReadFile("generated/json-schema/capability-descriptor.schema.json")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var schema struct {
		Properties struct {
			AnsweredBy struct {
				Enum []string `json:"enum"`
			} `json:"answeredBy"`
		} `json:"properties"`
	}
	if errorValue := json.Unmarshal(document, &schema); errorValue != nil {
		t.Fatal(errorValue)
	}
	named := append([]string{}, schema.Properties.AnsweredBy.Enum...)
	sort.Strings(named)
	known := make([]string, 0, len(answerers))
	for answerer := range answerers {
		known = append(known, answerer)
	}
	sort.Strings(known)
	if !reflect.DeepEqual(named, known) {
		t.Fatalf("the answerers drifted from the generated descriptor schema: schema=%v go=%v", named, known)
	}
}
