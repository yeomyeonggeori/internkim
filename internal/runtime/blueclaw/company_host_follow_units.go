package blueclaw

import "path"

const (
	CompanyHostWALFollowServiceName  = "internkim-wal-follow"
	CompanyHostFileFollowServiceName = "internkim-file-follow"
	companyHostFollowRestartSeconds  = 5
)

func companyHostFollowerServices(layout CompanyHostLayout) []CompanyHostService {
	return []CompanyHostService{
		companyHostFollower(layout, CompanyHostWALFollowServiceName, "internkim keeps every commit off the box before it counts", "wal-follow"),
		companyHostFollower(layout, CompanyHostFileFollowServiceName, "internkim keeps every changed file off the box", "file-follow"),
	}
}

func companyHostFollower(layout CompanyHostLayout, name string, description string, verb string) CompanyHostService {
	return CompanyHostService{
		Name:                     name,
		Description:              description,
		Command:                  []string{layout.CommandPath(), verb},
		RestartAfterSeconds:      companyHostFollowRestartSeconds,
		RestartsEvenOnACleanExit: true,
		WaitsForTheFileAtPath:    CompanyHostAgentKeyPath,
	}
}

func (layout CompanyHostLayout) FileJournalSocketPath() string {
	return path.Dir(layout.RunPath) + "/" + CompanyHostFileFollowServiceName + "/barrier.sock"
}

func (layout CompanyHostLayout) WALProgressSocketPath() string {
	return path.Dir(layout.RunPath) + "/" + CompanyHostWALFollowServiceName + "/progress.sock"
}
