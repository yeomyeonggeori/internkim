package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"runtime"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/wordsserver"
)

const longestGoodbye = 10 * time.Second

func main() {
	listenAddress := flag.String("listen", "", "loopback address to answer on")
	storePath := flag.String("store", "", "directory the model is downloaded into once somebody needs it")
	configuration := wordsserver.LiteRTConfiguration{ProcessorCores: runtime.NumCPU()}
	flag.StringVar(&configuration.Version, "version", companyhost.PackageVersion, "the host version whose model this keeps")
	flag.StringVar(&configuration.LibraryPath, "library", "", "the LiteRT-LM library to answer with")
	flag.StringVar(&configuration.CachePath, "cache", "", "directory where LiteRT-LM keeps what it compiled for this computer")
	flag.Parse()
	log.SetFlags(0)
	if *storePath == "" || configuration.Version == "" {
		fmt.Fprintln(os.Stderr, "The words server keeps its model in the directory -store names, for the host version -version names.")
		os.Exit(2)
	}
	if errorValue := serve(*listenAddress, wordsserver.NewKeptModel(*storePath, configuration.Version), configuration); errorValue != nil {
		fmt.Fprintln(os.Stderr, "The words server stopped: "+errorValue.Error())
		os.Exit(1)
	}
}

func serve(listenAddress string, model *wordsserver.KeptModel, configuration wordsserver.LiteRTConfiguration) error {
	open, errorValue := wordsserver.LiteRTOpener(configuration)
	if errorValue != nil {
		return errorValue
	}
	listener, errorValue := net.Listen("tcp", listenAddress)
	if errorValue != nil {
		return errorValue
	}
	server := wordsserver.NewServer(model, func(modelPath string) (wordsserver.Engine, error) {
		return wordsserver.OpenUsable(open, modelPath, log.Printf)
	}, wordsserver.HasRoomAccordingTo("/proc/meminfo"))
	answering := make(chan error, 1)
	door := &http.Server{Handler: server.Handler()}
	go func() { answering <- door.Serve(listener) }()
	select {
	case reason := <-server.Spent():
		log.Printf("starting over: %s", reason)
		finishing, stopWaiting := context.WithTimeout(context.Background(), longestGoodbye)
		defer stopWaiting()
		return door.Shutdown(finishing)
	case errorValue := <-answering:
		return errorValue
	case errorValue := <-model.Stopped():
		return fmt.Errorf("the model can no longer be kept: %w", errorValue)
	}
}
