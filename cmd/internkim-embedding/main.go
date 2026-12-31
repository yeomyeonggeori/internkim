package main

import (
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"runtime"

	"github.com/yeomyeonggeori/internkim/internal/embeddingserver"
)

func main() {
	listenAddress := flag.String("listen", "", "loopback address to answer on")
	configuration := embeddingserver.LiteRTConfiguration{ProcessorCores: runtime.NumCPU()}
	flag.StringVar(&configuration.LibraryPath, "library", "", "the LiteRT-LM library to embed with")
	flag.StringVar(&configuration.ModelPath, "model", "", "the .litertlm model to embed with")
	flag.StringVar(&configuration.CachePath, "cache", "", "directory where LiteRT-LM keeps what it compiled for this computer")
	flag.Parse()
	log.SetFlags(0)
	if errorValue := serve(*listenAddress, configuration); errorValue != nil {
		fmt.Fprintln(os.Stderr, "The embedding server stopped: "+errorValue.Error())
		os.Exit(1)
	}
}

func serve(listenAddress string, configuration embeddingserver.LiteRTConfiguration) error {
	listener, errorValue := net.Listen("tcp", listenAddress)
	if errorValue != nil {
		return errorValue
	}
	server := embeddingserver.NewServer()
	stopped := make(chan error, 1)
	go func() { stopped <- http.Serve(listener, server.Handler()) }()

	open, errorValue := embeddingserver.LiteRTOpener(configuration)
	if errorValue != nil {
		return errorValue
	}
	engine, errorValue := embeddingserver.OpenFaster(open, log.Printf)
	if errorValue != nil {
		return errorValue
	}
	server.Start(engine)
	select {
	case errorValue := <-stopped:
		return errorValue
	case errorValue := <-server.Lost():
		return fmt.Errorf("the engine no longer embeds anything: %w", errorValue)
	}
}
