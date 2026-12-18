package admind

import (
	"os"
	"strings"
	"testing"
)

func TestTheWebReadsTheCodeOfAMessageNoHeldKeyMayDelete(t *testing.T) {
	contract, errorValue := os.ReadFile("../../web/src/lib/messenger/report-and-block-contract.ts")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	declaration := "export const messageCannotBeRemovedCode = '" + MessageCannotBeRemovedCode + "';"
	if !strings.Contains(string(contract), declaration) {
		t.Fatalf("the web contract has to declare %s, the code this host refuses with", declaration)
	}
}
