package admind

import "context"

func (service *Service) taskActorOrAdminEmail(ctx context.Context) string {
	if actorEmail := taskActorOf(ctx); actorEmail != "" {
		return actorEmail
	}
	if claimedEmail := service.claimedAdminEmail(); claimedEmail != "" {
		return claimedEmail
	}
	return service.seedAdminEmail()
}
