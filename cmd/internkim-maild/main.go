// internkim-maild answers mail operations for whoever's account the call carries.
// It listens on loopback, answers only the host services that carry the service
// token, and keeps no credential: a password the call carries sealed is opened
// with the box key this computer holds.
package main

import (
	"context"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/mail"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/servicetoken"
)

const shutdownWait = 10 * time.Second

func main() {
	listenAddress := flag.String("listen", "127.0.0.1:18092", "loopback address to answer on")
	boxStatePath := flag.String("box-state", blueclaw.CompanyHostBoxStatePath, "the box's key and company, which open a sealed mail password")
	serviceTokenPath := flag.String("service-token", "", "the file holding the token every host service carries; maild answers no one else")
	flag.Parse()
	if strings.TrimSpace(*serviceTokenPath) == "" {
		log.Fatal("maild answers only callers carrying the service token, and -service-token names none")
	}

	backend := mail.NewPooledBackend(mail.NewInternetSenderLogos())
	server := newMailServer(*listenAddress, backend, *boxStatePath, *serviceTokenPath)
	log.Printf("mail answers on %s", *listenAddress)
	errorValue := serveUntilStopped(server)
	backend.Close()
	if errorValue != nil {
		log.Fatalf("mail stopped: %v", errorValue)
	}
}

func newMailServer(listenAddress string, backend *mail.PooledBackend, boxStatePath string, serviceTokenPath string) *http.Server {
	return &http.Server{
		Addr:              listenAddress,
		Handler:           servicetoken.Require(serviceTokenPath, mail.Handler(backend, mail.BoxPasswords(boxStatePath))),
		ReadHeaderTimeout: 10 * time.Second,
	}
}

func serveUntilStopped(server *http.Server) error {
	stopped, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	served := make(chan error, 1)
	go func() { served <- server.ListenAndServe() }()
	select {
	case errorValue := <-served:
		return errorValue
	case <-stopped.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), shutdownWait)
	defer cancel()
	return server.Shutdown(shutdown)
}
