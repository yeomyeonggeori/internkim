package blueclaw

import (
	"slices"
	"strings"
	"testing"
)

func unitListOf(t *testing.T, unit string, key string) []string {
	t.Helper()
	for _, line := range strings.Split(unit, "\n") {
		if value, isThere := strings.CutPrefix(line, key+"="); isThere {
			return strings.Fields(value)
		}
	}
	return nil
}

func TestTheBoxStopsAfterEveryServiceThatWritesAndBeforeTheDatabaseAndTheLog(t *testing.T) {
	unit := packagedUnit(t, BoxServiceName)
	after := unitListOf(t, unit, "After")
	for _, kept := range []string{companyHostDatabaseUnitName, CompanyHostWALFollowServiceName + ".service", CompanyHostFileFollowServiceName + ".service"} {
		if !slices.Contains(after, kept) {
			t.Errorf("the box unit is not ordered after %s, so the machine may stop it before the box releases the company: After=%v", kept, after)
		}
	}
	before := unitListOf(t, unit, "Before")
	for _, service := range CompanyHostServices(CompanyHostLayout{}) {
		isKeptAfterTheBox := service.Name == CompanyHostWALFollowServiceName || service.Name == CompanyHostFileFollowServiceName
		if slices.Contains(before, service.Name+".service") == isKeptAfterTheBox {
			t.Errorf("%s: ordered before the box is %v, want %v", service.Name, !isKeptAfterTheBox, isKeptAfterTheBox)
		}
	}
	if !strings.Contains(unit, "TimeoutStopSec=600\n") {
		t.Errorf("the box unit gives no stop time for a base backup:\n%s", unit)
	}
}
