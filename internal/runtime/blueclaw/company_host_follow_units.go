package blueclaw

import "path"

const (
	CompanyHostWALFollowServiceName  = "internkim-wal-follow"
	CompanyHostFileFollowServiceName = "internkim-file-follow"
	walFollowRestartSeconds          = 1
	fileFollowRestartSeconds         = 5
)

func companyHostFollowerServices(layout CompanyHostLayout) []CompanyHostService {
	return []CompanyHostService{
		walFollower(layout),
		companyHostFollower(layout, CompanyHostFileFollowServiceName, "internkim keeps every changed file off the box", "file-follow", fileFollowRestartSeconds),
	}
}

func walFollower(layout CompanyHostLayout) CompanyHostService {
	follower := companyHostFollower(layout, CompanyHostWALFollowServiceName, "internkim keeps every commit off the box before it counts", "wal-follow", walFollowRestartSeconds)
	follower.RestartsWithoutAStartLimit = true
	return follower
}

func companyHostFollower(layout CompanyHostLayout, name string, description string, verb string, restartAfterSeconds int) CompanyHostService {
	return CompanyHostService{
		Name:                     name,
		Description:              description,
		Command:                  []string{layout.CommandPath(), verb},
		RestartAfterSeconds:      restartAfterSeconds,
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
