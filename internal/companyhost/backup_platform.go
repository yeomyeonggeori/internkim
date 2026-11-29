package companyhost

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"strconv"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func theDataService(platform companyHostPlatform, arguments ...string) (string, []string) {
	return platform.AsTheDatabaseAccount(platform.Layout().DataServiceCommand(arguments...))
}

func databaseMajor(platform companyHostPlatform, machine Machine) (int, error) {
	program, arguments := theDataService(platform, "postgres-major")
	answer, errorValue := machine.Output(program, arguments)
	if errorValue != nil {
		return 0, fmt.Errorf("the host's PostgreSQL would not say which major version it runs: %w", errorValue)
	}
	major, errorValue := strconv.Atoi(strings.TrimSpace(answer))
	if errorValue != nil {
		return 0, fmt.Errorf("the host's PostgreSQL answered %q when asked for its major version", strings.TrimSpace(answer))
	}
	return major, nil
}

func dumpDatabase(platform companyHostPlatform, machine Machine, database string, output io.Writer) error {
	var complaint bytes.Buffer
	program, arguments := theDataService(platform, "pg_dump", "--format", "custom", "--dbname", database)
	if errorValue := machine.Stream(program, arguments, Streams{Output: output, Errors: &complaint}); errorValue != nil {
		return fmt.Errorf("pg_dump of the %s database failed (%w): %s", database, errorValue, strings.TrimSpace(complaint.String()))
	}
	return nil
}

func restoreDatabase(platform companyHostPlatform, machine Machine, database string, input io.Reader, listPath string) error {
	var complaint bytes.Buffer
	restoring := []string{"pg_restore", "--dbname", database, "--single-transaction", "--exit-on-error", "--no-password"}
	if listPath != "" {
		restoring = append(restoring, "--use-list", listPath)
	}
	program, arguments := theDataService(platform, restoring...)
	if errorValue := machine.Stream(program, arguments, Streams{Input: input, Output: &complaint, Errors: &complaint}); errorValue != nil {
		return fmt.Errorf("pg_restore into the %s database failed (%w): %s", database, errorValue, strings.TrimSpace(complaint.String()))
	}
	return nil
}

func listDump(platform companyHostPlatform, machine Machine, input io.Reader) (string, error) {
	var list, complaint bytes.Buffer
	program, arguments := theDataService(platform, "pg_restore", "--list")
	if errorValue := machine.Stream(program, arguments, Streams{Input: input, Output: &list, Errors: &complaint}); errorValue != nil {
		return "", fmt.Errorf("pg_restore could not list the dump's contents (%w): %s", errorValue, strings.TrimSpace(complaint.String()))
	}
	return list.String(), nil
}

func ownersInDump(platform companyHostPlatform, machine Machine, input io.Reader) ([]string, error) {
	script, writer := io.Pipe()
	var complaint bytes.Buffer
	program, arguments := theDataService(platform, "pg_restore", "--schema-only", "--file", "-")
	go func() {
		writer.CloseWithError(machine.Stream(program, arguments, Streams{Input: input, Output: writer, Errors: &complaint}))
	}()
	owners, errorValue := foreignOwners(script)
	io.Copy(io.Discard, script)
	if errorValue != nil {
		return nil, fmt.Errorf("pg_restore could not list the dump's owners (%w): %s", errorValue, strings.TrimSpace(complaint.String()))
	}
	return owners, nil
}

func forgetTheCurrentCompany() error {
	errorValue := os.Remove(blueclaw.CompanyHostCurrentPath)
	if errors.Is(errorValue, fs.ErrNotExist) {
		return nil
	}
	return errorValue
}

func HoldsACompany() (bool, error) {
	companyID, errorValue := installedCompanyID()
	return companyID != "", errorValue
}
