package companyhost

import (
	"fmt"
	"io"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

// The compose file got its databases from an image that created them on first
// boot. A distribution PostgreSQL has a cluster and nothing in it, so the role
// and the two databases are made here, once, idempotently.
//
// Neither schema is created here. Blueclaw applies its own migrations as it
// starts and the messenger applies its own under BUZZ_AUTO_MIGRATE, and both
// create the extensions they need.

const databasePreparationVariable = "INTERNKIM_COMPANY_HOST_SQL"

const HostStatementsCommitLocally = "PGOPTIONS=-c synchronous_commit=local"

func prepareDatabases(platform companyHostPlatform, machine Machine, settings companyHostSettings, progress io.Writer) error {
	if errorValue := platform.StartTheDatabaseAndTheCache(machine); errorValue != nil {
		return errorValue
	}
	statements := DatabasePreparationStatements(settings.DatabasePassword)
	if errorValue := platform.RunDatabaseStatements(machine, statements, progress); errorValue != nil {
		identity := platform.SupervisorIdentityFor(databaseServiceName)
		explanation := strings.Join(platform.HowToSeeWhyItIsSilent(identity), "\n")
		return fmt.Errorf(
			"PostgreSQL would not create the %s role and the %s and %s databases (%w).\n%s\nNothing was removed",
			databaseRoleName, blueclaw.BlueclawDatabaseName, blueclaw.BuzzRelayDatabaseName, errorValue, explanation)
	}
	return nil
}

// DatabasePreparationStatements is a pure function of the password so a test can
// read what would run without a PostgreSQL to run it against. It is written to
// be run twice: a company host is installed again whenever its connection file
// is downloaded again.
func DatabasePreparationStatements(password string) string {
	quotedPassword := "'" + strings.ReplaceAll(password, "'", "''") + "'"
	return strings.Join([]string{
		`DO $$ BEGIN`,
		`  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '` + databaseRoleName + `') THEN`,
		`    CREATE ROLE ` + databaseRoleName + ` LOGIN PASSWORD ` + quotedPassword + `;`,
		`  ELSE`,
		`    ALTER ROLE ` + databaseRoleName + ` WITH LOGIN PASSWORD ` + quotedPassword + `;`,
		`  END IF;`,
		`END $$;`,
		`SELECT 'CREATE DATABASE ` + blueclaw.BlueclawDatabaseName + ` OWNER ` + databaseRoleName + `'`,
		`  WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '` + blueclaw.BlueclawDatabaseName + `')\gexec`,
		`SELECT 'CREATE DATABASE ` + blueclaw.BuzzRelayDatabaseName + ` OWNER ` + databaseRoleName + `'`,
		`  WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '` + blueclaw.BuzzRelayDatabaseName + `')\gexec`,
		`ALTER DATABASE ` + blueclaw.BlueclawDatabaseName + ` SET synchronous_commit TO local;`,
		`ALTER DATABASE ` + blueclaw.BuzzRelayDatabaseName + ` SET search_path TO public;`,
		``,
	}, "\n")
}
