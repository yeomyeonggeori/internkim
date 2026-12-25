package box

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"time"
)

const pairingPageReadTimeout = 5 * time.Second

type pairingPage struct {
	server *http.Server
	port   string
}

func (daemon Daemon) openPairingPage(identity Identity) *pairingPage {
	if daemon.Places.PairingPageListenAddress == "" {
		return nil
	}
	listener, errorValue := net.Listen("tcp", daemon.Places.PairingPageListenAddress)
	if errorValue != nil {
		log.Printf("the pairing code is not shown on this network: %v", errorValue)
		return nil
	}
	_, port, _ := net.SplitHostPort(listener.Addr().String())
	page := &pairingPage{
		server: &http.Server{Handler: daemon.pairingPageHandler(identity), ReadHeaderTimeout: pairingPageReadTimeout},
		port:   port,
	}
	go func() {
		if errorValue := page.server.Serve(listener); !errors.Is(errorValue, http.ErrServerClosed) {
			log.Printf("the pairing page stopped: %v", errorValue)
		}
	}()
	log.Printf("the pairing code is shown on this network at %s", strings.Join(page.localPage().Addresses, " and "))
	return page
}

func (page *pairingPage) close() {
	if page == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), pairingPageReadTimeout)
	defer cancel()
	page.server.Shutdown(ctx)
}

func (page *pairingPage) localPage() LocalPage {
	if page == nil {
		return LocalPage{}
	}
	hostName := localHostName()
	return LocalPage{HostName: hostName, Addresses: localPageAddresses(hostName, lanAddress(), page.port)}
}

func (daemon Daemon) pairingPageHandler(identity Identity) http.Handler {
	routes := http.NewServeMux()
	routes.HandleFunc("GET /{$}", func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set("Content-Type", "text/html; charset=utf-8")
		writer.Header().Set("Cache-Control", "no-store")
		writer.Header().Set("Content-Security-Policy", pairingPagePolicy)
		page := pairingPageView{
			Text:        pairingPageTextFor(request.Header.Get("Accept-Language")),
			Fingerprint: fingerprintOf(identity.PublicKey()),
			Shown:       daemon.shownCode(),
		}
		if page.Shown != nil {
			page.HandOver = handOverAddress(request.URL.Query(), daemon.Client.AppURL, identity.PublicKey(), page.Shown.Code)
		}
		if errorValue := pairingPageTemplate.Execute(writer, page); errorValue != nil {
			log.Printf("the pairing page was not written: %v", errorValue)
		}
	})
	routes.HandleFunc("GET "+pairingCodePath, func(writer http.ResponseWriter, _ *http.Request) {
		answerPairingCode(writer, identity.PublicKey(), daemon.shownCode())
	})
	return onlyForThisNetwork(routes)
}

func (daemon Daemon) shownCode() *PairingCode {
	shown, isLive, errorValue := ShownPairingCode(daemon.Places.StateDirectoryPath, daemon.now())
	if errorValue != nil || !isLive {
		return nil
	}
	return &shown
}

func fingerprintOf(publicKey string) string {
	return publicKey[max(len(publicKey)-4, 0):]
}

func localHostName() string {
	if name := multicastHostName(); name != "" {
		return name
	}
	name, errorValue := os.Hostname()
	if errorValue != nil {
		return ""
	}
	return firstLabel(name)
}

func multicastHostName() string {
	output, errorValue := exec.Command("busctl", "call", "org.freedesktop.Avahi", "/", "org.freedesktop.Avahi.Server", "GetHostName").Output()
	if errorValue != nil {
		return ""
	}
	return hostNameFromBusctl(string(output))
}

func hostNameFromBusctl(output string) string {
	quoted, isString := strings.CutPrefix(strings.TrimSpace(output), "s ")
	if !isString {
		return ""
	}
	return firstLabel(strings.Trim(quoted, `"`))
}

func firstLabel(name string) string {
	label, _, _ := strings.Cut(strings.ToLower(name), ".")
	return label
}

func lanAddress() string {
	connection, errorValue := net.Dial("udp4", "192.0.2.1:9")
	if errorValue != nil {
		return ""
	}
	defer connection.Close()
	address, isUDP := connection.LocalAddr().(*net.UDPAddr)
	if !isUDP || !address.IP.IsPrivate() {
		return ""
	}
	return address.IP.String()
}

func localPageAddresses(hostName, lanAddress, port string) []string {
	var addresses []string
	if hostName != "" {
		addresses = append(addresses, "http://"+hostName+".local:"+port+"/")
	}
	if lanAddress != "" {
		addresses = append(addresses, "http://"+lanAddress+":"+port+"/")
	}
	return addresses
}
