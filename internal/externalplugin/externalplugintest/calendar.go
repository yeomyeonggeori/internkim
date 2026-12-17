package externalplugintest

import (
	_ "embed"
	"encoding/json"
)

// Cut from the tools/list answer of https://calendarmcp.googleapis.com/mcp/v1
// on 2026-12-17, keeping create_event, list_events and list_calendars without
// their output schemas.
//
//go:embed calendar-tools-list.json
var CalendarToolList json.RawMessage
