package browser

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const deviceBrowserStartTimeout = 20 * time.Second
const deviceBrowserPortReleaseTimeout = 5 * time.Second
const deviceBrowserStopTimeout = 5 * time.Second

const LongestDeviceBrowserStop = 2 * deviceBrowserStopTimeout
const deviceBrowserPollInterval = 100 * time.Millisecond
const deviceBrowserDiagnosticBytes = 4096

var deviceBrowserHTTPClient = &http.Client{Timeout: 5 * time.Second}

type deviceBrowserProcess struct {
	command     *exec.Cmd
	multiplexer *devtoolsMultiplexer
	exited      chan struct{}
	exitError   error
}

func (process *deviceBrowserProcess) ProcessID() int {
	return process.command.Process.Pid
}

func (process *deviceBrowserProcess) Exited() <-chan struct{} {
	return process.exited
}

func (process *deviceBrowserProcess) Stop() {
	_ = process.command.Process.Signal(syscall.SIGTERM)
	select {
	case <-process.exited:
	case <-time.After(deviceBrowserStopTimeout):
		_ = process.command.Process.Kill()
		<-process.exited
	}
}

func LaunchDeviceBrowserProcess(ctx context.Context, launch DeviceBrowserLaunch) (RunningDeviceBrowser, error) {
	if launch.Token == "" {
		return nil, errors.New("a device browser is never started without a DevTools token")
	}
	owner, errorValue := deviceBrowserOwnerOf(launch.UserName)
	if errorValue != nil {
		return nil, errorValue
	}
	if errorValue := prepareDeviceBrowserDirectories(launch, owner); errorValue != nil {
		return nil, errorValue
	}
	listener, errorValue := listenWhenFree(ctx, launch.Port)
	if errorValue != nil {
		return nil, errorValue
	}
	process, errorValue := startDeviceBrowserProcess(launch, owner)
	if errorValue != nil {
		listener.Close()
		return nil, errorValue
	}
	if errorValue := process.waitForDevtools(ctx); errorValue != nil {
		listener.Close()
		process.Stop()
		return nil, deviceBrowserStartupError(launch, process, errorValue)
	}
	if launch.Kind.showsWindows() {
		if errorValue := setEveryWindow(ctx, process.multiplexer, windowMinimized); errorValue != nil {
			log.Printf("tool.browser.window_not_hidden: %v; the browser stays in front until a command hides it", errorValue)
		}
	}
	go serveDevtoolsGate(listener, process.multiplexer, launch.Token).closeWhen(process.exited)
	return process, nil
}

func prepareDeviceBrowserDirectories(launch DeviceBrowserLaunch, owner *deviceBrowserOwner) error {
	membersDirectory := filepath.Dir(launch.MemberDirectory)
	stateDirectory := filepath.Dir(membersDirectory)
	if errorValue := os.RemoveAll(launch.FilesDirectory); errorValue != nil {
		return fmt.Errorf("the files of an earlier browser could not be removed: %w", errorValue)
	}
	for _, directory := range []string{stateDirectory, membersDirectory, launch.MemberDirectory, launch.ProfileDirectory, launch.CacheDirectory} {
		if errorValue := os.MkdirAll(directory, 0o700); errorValue != nil {
			return fmt.Errorf("the device browser directory %s could not be made: %w", directory, errorValue)
		}
		if errorValue := owner.own(directory); errorValue != nil {
			return errorValue
		}
	}
	return nil
}

func startDeviceBrowserProcess(launch DeviceBrowserLaunch, owner *deviceBrowserOwner) (*deviceBrowserProcess, error) {
	logFile, errorValue := openDeviceBrowserLog(launch, owner)
	if errorValue != nil {
		return nil, errorValue
	}
	pipe, browserEnds, errorValue := openDevtoolsPipe()
	if errorValue != nil {
		logFile.Close()
		return nil, errorValue
	}
	command := exec.Command(launch.ExecutablePath, deviceBrowserArguments(launch)...)
	command.Env = deviceBrowserEnvironment(launch)
	command.Stdout = logFile
	command.Stderr = logFile
	command.ExtraFiles = browserEnds
	command.SysProcAttr = deviceBrowserProcessAttributes(owner)
	errorValue = command.Start()
	closeFiles(browserEnds)
	if errorValue != nil {
		logFile.Close()
		pipe.close()
		return nil, fmt.Errorf("the device browser %s could not start: %w", launch.ExecutablePath, errorValue)
	}
	process := &deviceBrowserProcess{command: command, multiplexer: newDevtoolsMultiplexer(pipe, launch.Kind), exited: make(chan struct{})}
	go func() {
		process.exitError = command.Wait()
		logFile.Close()
		pipe.close()
		close(process.exited)
	}()
	return process, nil
}

func deviceBrowserArguments(launch DeviceBrowserLaunch) []string {
	if launch.Kind == ChromeBrowser {
		return []string{"--remote-debugging-pipe", "--user-data-dir=" + launch.ProfileDirectory, "--disk-cache-dir=" + launch.CacheDirectory,
			"--no-first-run", "--no-default-browser-check",
			"--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
			"about:blank"}
	}
	return []string{"serve", "--remote-debugging-pipe", "--realtime", "--resource", "--block-private-networks",
		"--profile-dir", launch.ProfileDirectory, "--http-cache-dir", launch.CacheDirectory}
}

func deviceBrowserEnvironment(launch DeviceBrowserLaunch) []string {
	if launch.Kind == ChromeBrowser {
		return os.Environ()
	}
	return append(os.Environ(), "HOME="+launch.MemberDirectory)
}

func openDeviceBrowserLog(launch DeviceBrowserLaunch, owner *deviceBrowserOwner) (*os.File, error) {
	logFile, errorValue := os.OpenFile(launch.LogPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if errorValue != nil {
		return nil, fmt.Errorf("the device browser log %s could not be opened: %w", launch.LogPath, errorValue)
	}
	if errorValue := owner.own(launch.LogPath); errorValue != nil {
		logFile.Close()
		return nil, errorValue
	}
	return logFile, nil
}

func deviceBrowserStartupError(launch DeviceBrowserLaunch, process *deviceBrowserProcess, startupError error) error {
	diagnostics, logError := deviceBrowserDiagnostics(launch.LogPath)
	if logError != nil {
		diagnostics = "browser diagnostics could not be read: " + logError.Error()
	}
	if diagnostics == "" {
		diagnostics = "the browser wrote no startup diagnostics"
	}
	if process.exitError != nil {
		diagnostics = process.exitError.Error() + "; " + diagnostics
	}
	return fmt.Errorf("the device browser on port %d did not start: %w; %s", launch.Port, startupError, diagnostics)
}

func deviceBrowserDiagnostics(logPath string) (string, error) {
	file, errorValue := os.Open(logPath)
	if errorValue != nil {
		return "", errorValue
	}
	defer file.Close()
	information, errorValue := file.Stat()
	if errorValue != nil {
		return "", errorValue
	}
	buffer := make([]byte, min(information.Size(), deviceBrowserDiagnosticBytes))
	if _, errorValue := file.ReadAt(buffer, information.Size()-int64(len(buffer))); errorValue != nil {
		return "", errorValue
	}
	return strings.TrimSpace(string(buffer)), nil
}

func listenWhenFree(ctx context.Context, port int) (net.Listener, error) {
	deadline := time.Now().Add(deviceBrowserPortReleaseTimeout)
	for {
		listener, errorValue := net.Listen("tcp", "127.0.0.1:"+strconv.Itoa(port))
		if errorValue == nil {
			return listener, nil
		}
		if time.Now().After(deadline) {
			return nil, fmt.Errorf("port %d is still taken by another process", port)
		}
		if errorValue := sleepOrDone(ctx, deviceBrowserPollInterval); errorValue != nil {
			return nil, errorValue
		}
	}
}

func (process *deviceBrowserProcess) waitForDevtools(ctx context.Context) error {
	starting, stop := context.WithTimeout(ctx, deviceBrowserStartTimeout)
	defer stop()
	_, errorValue := process.multiplexer.call(starting, "Browser.getVersion", map[string]any{})
	if errors.Is(errorValue, context.DeadlineExceeded) {
		return fmt.Errorf("DevTools did not answer over the pipe within %s", deviceBrowserStartTimeout)
	}
	return errorValue
}

func sleepOrDone(ctx context.Context, delay time.Duration) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(delay):
		return nil
	}
}
