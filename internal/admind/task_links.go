package admind

import (
	"strings"
)

func (service *Service) recordLinkActorEmail() string {
	if claimedEmail := service.claimedAdminEmail(); claimedEmail != "" {
		return claimedEmail
	}
	return service.seedAdminEmail()
}

func (service *Service) taskLinkBaseURL() string {
	if appURL := strings.TrimSpace(service.Configuration.CentralPlaneAppURL); appURL != "" {
		return appURL
	}
	if taskPublicURL := strings.TrimSpace(service.Configuration.TaskPublicURL); taskPublicURL != "" {
		return taskPublicURL
	}
	return strings.TrimSpace(readTrimmedFile(service.Configuration.TaskPublicURLPath))
}
