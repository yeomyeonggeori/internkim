package admind

import (
	"net/http"

	blueclawruntime "github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/servicetoken"
)

func (service *Service) answeringOnlyTheHostServices(handler http.Handler) http.Handler {
	return servicetoken.Require(service.Configuration.ServiceTokenPath, handler,
		blueclawruntime.BlueclawHealthCheckPath, blueclawruntime.AdmindRosterReadinessPath)
}
