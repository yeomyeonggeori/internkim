package admind

import (
	"context"
	"strings"
)

func (service *Service) taskActorOrAdminEmail(ctx context.Context) string {
	if actorEmail := taskActorOf(ctx); actorEmail != "" {
		return actorEmail
	}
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
