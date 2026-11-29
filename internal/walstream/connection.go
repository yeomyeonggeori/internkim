package walstream

import (
	"fmt"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func DatabaseConnection(layout blueclaw.CompanyHostLayout) string {
	return fmt.Sprintf("host=%s port=%s user=%s dbname=postgres", layout.DatabaseSocketDirectory, layout.DatabasePort(), blueclaw.CompanyHostDatabaseUser)
}

func ReplicationConnection(layout blueclaw.CompanyHostLayout) string {
	return DatabaseConnection(layout) + " replication=true application_name=" + StandbyName
}
