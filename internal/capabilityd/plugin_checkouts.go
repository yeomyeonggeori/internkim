package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
)

const (
	installedPluginsPath           = "/api/agent/plugins"
	pluginCheckoutsInterval        = 2 * time.Minute
	firstPluginCheckoutsRetryWait  = 5 * time.Second
	maximumRefusedPluginsListBytes = 4 << 10
)

type pluginCheckouts struct {
	asked chan chan error
}

type installedPluginsAnswer struct {
	Plugins []installedPlugin `json:"plugins"`
}

func (service Service) withPluginCheckoutsKept(ctx context.Context) Service {
	if strings.TrimSpace(service.Configuration.PluginCheckoutsPath) == "" {
		return service
	}
	service.pluginCheckouts = &pluginCheckouts{asked: make(chan chan error)}
	go service.keepPluginCheckouts(ctx)
	return service
}

func (service Service) keepPluginCheckouts(ctx context.Context) {
	retryWait := firstPluginCheckoutsRetryWait
	var asker chan error
	for {
		errorValue := service.placePluginCheckouts(ctx)
		if asker != nil {
			asker <- errorValue
		}
		wait := pluginCheckoutsInterval
		if errorValue != nil {
			log.Printf("capability.plugin_checkouts_unplaced: retrying in %s: %v", retryWait, errorValue)
			wait, retryWait = retryWait, min(retryWait*2, pluginCheckoutsInterval)
		} else {
			retryWait = firstPluginCheckoutsRetryWait
		}
		select {
		case <-ctx.Done():
			return
		case asker = <-service.pluginCheckouts.asked:
		case <-time.After(wait):
			asker = nil
		}
	}
}

func (service Service) refreshPluginCheckouts(ctx context.Context) error {
	if service.pluginCheckouts == nil {
		return nil
	}
	answered := make(chan error, 1)
	select {
	case service.pluginCheckouts.asked <- answered:
	case <-ctx.Done():
		return ctx.Err()
	}
	select {
	case errorValue := <-answered:
		return errorValue
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (service Service) placePluginCheckouts(ctx context.Context) error {
	installed, errorValue := service.pluginsInstalledForTheCompany(ctx)
	if errorValue != nil {
		return errorValue
	}
	share := externalplugin.Share{Root: service.Configuration.PluginCheckoutsPath, Fetcher: service.fetcherOfPlugins()}
	return share.Keep(ctx, installed)
}

func (service Service) pluginsInstalledForTheCompany(ctx context.Context) ([]externalplugin.InstalledPlugin, error) {
	request, errorValue := service.installedPluginsRequest(ctx)
	if errorValue != nil {
		return nil, errorValue
	}
	response, errorValue := service.pluginHTTPClient().Do(request)
	if errorValue != nil {
		return nil, fmt.Errorf("asking the company app which plugins are installed: %w", errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		refusal, _ := io.ReadAll(io.LimitReader(response.Body, maximumRefusedPluginsListBytes))
		return nil, fmt.Errorf("the company app answered %s for its installed plugins: %s", response.Status, strings.TrimSpace(string(refusal)))
	}
	var answer installedPluginsAnswer
	if errorValue := json.NewDecoder(response.Body).Decode(&answer); errorValue != nil {
		return nil, fmt.Errorf("the company app's installed plugins could not be read: %w", errorValue)
	}
	return installedPluginsOf(answer.Plugins), nil
}

func (service Service) installedPluginsRequest(ctx context.Context) (*http.Request, error) {
	return companyAppRequest(ctx, service.Configuration, http.MethodGet, installedPluginsPath, nil)
}

func companyAppURL(configuration Configuration) string {
	return strings.TrimSuffix(strings.TrimSpace(configuration.CentralPlaneAppURL), "/")
}

func companyAppRequest(ctx context.Context, configuration Configuration, method string, path string, body io.Reader) (*http.Request, error) {
	appURL := companyAppURL(configuration)
	if appURL == "" {
		return nil, errors.New("the company app answers " + path + ", and --central-plane-app-url names none")
	}
	credential, errorValue := readTrimmedFile(configuration.HostSessionPath)
	if errorValue != nil {
		return nil, fmt.Errorf("reading this computer's credential for the company app: %w", errorValue)
	}
	request, errorValue := http.NewRequestWithContext(ctx, method, appURL+path, body)
	if errorValue != nil {
		return nil, errorValue
	}
	request.Header.Set("Authorization", "Bearer "+credential)
	return request, nil
}

func installedPluginsOf(plugins []installedPlugin) []externalplugin.InstalledPlugin {
	installed := make([]externalplugin.InstalledPlugin, 0, len(plugins))
	for _, plugin := range plugins {
		installed = append(installed, externalplugin.InstalledPlugin{
			Name:   plugin.Name,
			Source: externalplugin.Source{Repository: plugin.Repository, Commit: plugin.Commit, Path: plugin.Path},
		})
	}
	return installed
}
