package browser

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const DeviceBrowsersStateDirectory = "/var/lib/internkim-browsers"
const DeviceBrowsersFirstPort = 9230
const DeviceBrowsersCapacity = 4
const DeviceBrowsersUserName = "blueclaw"

const DeviceBrowserExecutablePath = "/usr/local/bin/moli"

const DeviceBrowserStateDirectory = "/var/lib/internkim-moli"
const DeviceBrowserIdleTimeout = 10 * time.Minute
const deviceBrowserTidyInterval = time.Minute
const unattributedBrowserKey = "unattributed"

var ErrDeviceBrowsersFull = errors.New("every device browser is in use by someone else")

type DeviceBrowserKind string

const (
	MoliBrowser   DeviceBrowserKind = "moli"
	ChromeBrowser DeviceBrowserKind = "chrome"
)

func (kind DeviceBrowserKind) showsWindows() bool {
	return kind == ChromeBrowser
}

func (kind DeviceBrowserKind) logName() string {
	if kind == ChromeBrowser {
		return "chrome.log"
	}
	return "moli.log"
}

type DeviceBrowserLaunch struct {
	Kind             DeviceBrowserKind
	ExecutablePath   string
	Port             int
	MemberDirectory  string
	ProfileDirectory string
	CacheDirectory   string
	FilesDirectory   string
	LogPath          string
	UserName         string
	Token            string
}

type RunningDeviceBrowser interface {
	Exited() <-chan struct{}
	Stop()
}

type DeviceBrowserSettings struct {
	Kind           DeviceBrowserKind
	ExecutablePath string
	StateDirectory string
	FirstPort      int
	Capacity       int
	UserName       string
	IdleTimeout    time.Duration
	Launch         func(context.Context, DeviceBrowserLaunch) (RunningDeviceBrowser, error)
	Now            func() time.Time
}

type DeviceBrowser struct {
	DevtoolsURL string
	Token       string
	SessionName string
	ProcessID   int
}

type identifiedProcess interface {
	ProcessID() int
}

type DeviceBrowsers struct {
	settings DeviceBrowserSettings
	mutex    sync.Mutex
	members  map[string]*memberBrowser
}

type memberBrowser struct {
	key         string
	port        int
	token       string
	lastUsedAt  time.Time
	heldUntil   time.Time
	running     RunningDeviceBrowser
	launched    chan struct{}
	launchError error
}

func NewDeviceBrowsers(settings DeviceBrowserSettings) *DeviceBrowsers {
	if settings.Launch == nil {
		settings.Launch = LaunchDeviceBrowserProcess
	}
	if settings.Now == nil {
		settings.Now = time.Now
	}
	if settings.IdleTimeout <= 0 {
		settings.IdleTimeout = DeviceBrowserIdleTimeout
	}
	if settings.Capacity <= 0 {
		settings.Capacity = DeviceBrowsersCapacity
	}
	return &DeviceBrowsers{settings: settings, members: map[string]*memberBrowser{}}
}

func (browsers *DeviceBrowsers) BrowserFor(ctx context.Context, requesterEmail string) (DeviceBrowser, error) {
	member, errorValue := browsers.memberFor(memberKeyOf(requesterEmail))
	if errorValue != nil {
		return DeviceBrowser{}, errorValue
	}
	select {
	case <-member.launched:
	case <-ctx.Done():
		return DeviceBrowser{}, ctx.Err()
	}
	if member.launchError != nil {
		return DeviceBrowser{}, member.launchError
	}
	return member.deviceBrowser(), nil
}

func (browsers *DeviceBrowsers) Running() []DeviceBrowser {
	browsers.mutex.Lock()
	defer browsers.mutex.Unlock()
	running := []DeviceBrowser{}
	for _, member := range browsers.members {
		if member.running != nil {
			running = append(running, member.deviceBrowser())
		}
	}
	return running
}

func (browsers *DeviceBrowsers) IsRunningFor(requesterEmail string) bool {
	browsers.mutex.Lock()
	defer browsers.mutex.Unlock()
	member, isKnown := browsers.members[memberKeyOf(requesterEmail)]
	return isKnown && member.running != nil
}

func (browsers *DeviceBrowsers) ShowsWindows() bool {
	return browsers.settings.Kind.showsWindows()
}

func (browsers *DeviceBrowsers) IsHeldFor(requesterEmail string) bool {
	browsers.mutex.Lock()
	defer browsers.mutex.Unlock()
	member, isKnown := browsers.members[memberKeyOf(requesterEmail)]
	return isKnown && member.heldUntil.After(browsers.settings.Now())
}

func (browsers *DeviceBrowsers) HoldUntil(requesterEmail string, until time.Time) {
	browsers.mutex.Lock()
	defer browsers.mutex.Unlock()
	member, isRunning := browsers.members[memberKeyOf(requesterEmail)]
	if isRunning && until.After(member.heldUntil) {
		member.heldUntil = until
	}
}

func (browsers *DeviceBrowsers) Release(requesterEmail string) {
	browsers.mutex.Lock()
	defer browsers.mutex.Unlock()
	if member, isRunning := browsers.members[memberKeyOf(requesterEmail)]; isRunning {
		member.heldUntil = time.Time{}
	}
}

func (browsers *DeviceBrowsers) KeepTidy(ctx context.Context) {
	ticker := time.NewTicker(deviceBrowserTidyInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			browsers.StopAll()
			return
		case <-ticker.C:
			browsers.StopIdle()
		}
	}
}

func (browsers *DeviceBrowsers) StopIdle() {
	browsers.mutex.Lock()
	idleSince := browsers.settings.Now().Add(-browsers.settings.IdleTimeout)
	idle := []*memberBrowser{}
	for _, member := range browsers.members {
		if browsers.canStop(member) && member.lastUsedAt.Before(idleSince) {
			idle = append(idle, member)
			delete(browsers.members, member.key)
		}
	}
	browsers.mutex.Unlock()
	stopEach(idle)
}

func (browsers *DeviceBrowsers) StopAll() {
	browsers.mutex.Lock()
	everyone := []*memberBrowser{}
	for _, member := range browsers.members {
		if member.running != nil {
			everyone = append(everyone, member)
		}
	}
	browsers.members = map[string]*memberBrowser{}
	browsers.mutex.Unlock()
	stopEach(everyone)
}

func (browsers *DeviceBrowsers) memberFor(key string) (*memberBrowser, error) {
	browsers.mutex.Lock()
	defer browsers.mutex.Unlock()
	if member, isKnown := browsers.members[key]; isKnown {
		member.lastUsedAt = browsers.settings.Now()
		return member, nil
	}
	if len(browsers.members) >= browsers.settings.Capacity {
		leastRecent := browsers.leastRecentlyUsedStoppable()
		if leastRecent == nil {
			return nil, ErrDeviceBrowsersFull
		}
		delete(browsers.members, leastRecent.key)
		go leastRecent.running.Stop()
	}
	member := &memberBrowser{key: key, port: browsers.freePort(), token: newDevtoolsToken(), lastUsedAt: browsers.settings.Now(), launched: make(chan struct{})}
	browsers.members[key] = member
	go browsers.launch(member)
	return member, nil
}

func (browsers *DeviceBrowsers) launch(member *memberBrowser) {
	running, errorValue := browsers.settings.Launch(context.Background(), browsers.launchOf(member))
	browsers.mutex.Lock()
	member.running = running
	member.launchError = errorValue
	if errorValue != nil && browsers.members[member.key] == member {
		delete(browsers.members, member.key)
	}
	browsers.mutex.Unlock()
	close(member.launched)
	if errorValue == nil {
		go browsers.forgetWhenExited(member)
	}
}

func (browsers *DeviceBrowsers) forgetWhenExited(member *memberBrowser) {
	<-member.running.Exited()
	browsers.mutex.Lock()
	defer browsers.mutex.Unlock()
	if current, isRunningAgain := browsers.members[member.key]; isRunningAgain && current != member {
		return
	}
	delete(browsers.members, member.key)
	browsers.forgetFilesOf(member.key)
}

func (browsers *DeviceBrowsers) launchOf(member *memberBrowser) DeviceBrowserLaunch {
	memberDirectory := browsers.memberDirectoryOf(member.key)
	return DeviceBrowserLaunch{
		Kind:             browsers.settings.Kind,
		ExecutablePath:   browsers.settings.ExecutablePath,
		Port:             member.port,
		MemberDirectory:  memberDirectory,
		ProfileDirectory: filepath.Join(memberDirectory, "profile"),
		CacheDirectory:   filepath.Join(memberDirectory, "cache"),
		FilesDirectory:   browsers.filesDirectoryOf(member.key),
		LogPath:          filepath.Join(memberDirectory, browsers.settings.Kind.logName()),
		UserName:         browsers.settings.UserName,
		Token:            member.token,
	}
}

func (browsers *DeviceBrowsers) memberDirectoryOf(key string) string {
	return filepath.Join(browsers.settings.StateDirectory, "members", key)
}

func (browsers *DeviceBrowsers) canStop(member *memberBrowser) bool {
	return member.running != nil && !member.heldUntil.After(browsers.settings.Now())
}

func (browsers *DeviceBrowsers) leastRecentlyUsedStoppable() *memberBrowser {
	var leastRecent *memberBrowser
	for _, member := range browsers.members {
		if !browsers.canStop(member) {
			continue
		}
		if leastRecent == nil || member.lastUsedAt.Before(leastRecent.lastUsedAt) {
			leastRecent = member
		}
	}
	return leastRecent
}

func (browsers *DeviceBrowsers) freePort() int {
	taken := map[int]bool{}
	for _, member := range browsers.members {
		taken[member.port] = true
	}
	port := browsers.settings.FirstPort
	for taken[port] {
		port++
	}
	return port
}

func stopEach(members []*memberBrowser) {
	var stopping sync.WaitGroup
	for _, member := range members {
		stopping.Go(member.stop)
	}
	stopping.Wait()
}

func (member *memberBrowser) stop() {
	closeThroughDevtools(member.deviceBrowser(), member.running.Exited())
	member.running.Stop()
}

func (member *memberBrowser) deviceBrowser() DeviceBrowser {
	opened := DeviceBrowser{DevtoolsURL: fmt.Sprintf("http://127.0.0.1:%d", member.port), Token: member.token, SessionName: "internkim-device-" + member.key}
	if identified, isIdentified := member.running.(identifiedProcess); isIdentified {
		opened.ProcessID = identified.ProcessID()
	}
	return opened
}

func newDevtoolsToken() string {
	token := make([]byte, 32)
	_, _ = rand.Read(token)
	return hex.EncodeToString(token)
}

func memberKeyOf(requesterEmail string) string {
	email := strings.ToLower(strings.TrimSpace(requesterEmail))
	if email == "" {
		return unattributedBrowserKey
	}
	digest := sha256.Sum256([]byte(email))
	return hex.EncodeToString(digest[:8])
}
