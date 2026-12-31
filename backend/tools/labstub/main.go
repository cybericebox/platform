// Command labstub is a stand-in of the laboratory for tests: the platform enrolls at it like at a real agent and then
// "starts" labs that run nowhere. It is a development tool: it is not part of the daemon or of the production image.
//
//	go run ./tools/labstub                       serve
//	go run ./tools/labstub scenario slow         switch the running stub (also: vpn on|off, checks pass|fail, token, status)
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/cybericebox/platform/backend/tools/labstub/stub"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "labstub:", err)
		os.Exit(1)
	}
}

func defaultDir() string {
	cache, err := os.UserCacheDir()
	if err != nil {
		cache = os.TempDir()
	}
	return filepath.Join(cache, "cybericebox", "labstub")
}

func run() error {
	var (
		dir      = flag.String("dir", defaultDir(), "state directory: CA, one-time token, control socket")
		listen   = flag.String("listen", "127.0.0.1:18443", "address of the agent protocol (loopback by default; Docker Desktop reaches it as host.docker.internal)")
		web      = flag.String("web", "127.0.0.1:18444", "address of the page behind the web and console links")
		hosts    = flag.String("hosts", "localhost,127.0.0.1,::1,host.docker.internal", "names of the serving certificate")
		delay    = flag.Duration("delay", 5*time.Second, "how long a lab takes to start")
		vpn      = flag.String("vpn-config", "", "file with a WireGuard configuration of a test network, given to every VPN client; empty: a made-up one that leads nowhere")
		scenario = flag.String("scenario", stub.ScenarioOK, "scenario at start: "+strings.Join(stub.Scenarios(), ", "))
	)
	flag.Parse()
	if flag.NArg() > 0 {
		return send(*dir, flag.Args())
	}

	_, webPort, err := net.SplitHostPort(*web)
	if err != nil {
		return fmt.Errorf("--web: %w", err)
	}
	s, err := stub.New(stub.Options{Dir: *dir, Hosts: strings.Split(*hosts, ","), Delay: *delay, Scenario: *scenario, LabsDomain: "labs.localhost:" + webPort, VPNConfigFile: *vpn})
	if err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	listener, err := (&net.ListenConfig{}).Listen(ctx, "tcp", *listen)
	if err != nil {
		return err
	}
	pages := &http.Server{Addr: *web, Handler: stub.WebHandler(), ReadHeaderTimeout: 5 * time.Second}
	stop := context.AfterFunc(ctx, func() { _ = pages.Close() })
	defer stop()
	failed := make(chan error, 3)
	go func() {
		if serveErr := pages.ListenAndServe(); !errors.Is(serveErr, http.ErrServerClosed) {
			failed <- serveErr
		}
	}()
	go func() {
		if serveErr := s.ServeControl(ctx); serveErr != nil {
			failed <- serveErr
		}
	}()
	go func() { failed <- s.Serve(ctx, listener) }()

	_, port, _ := net.SplitHostPort(listener.Addr().String())
	fmt.Printf("Laboratory stub on %s (the platform in Docker dials host.docker.internal:%s).\n", listener.Addr(), port)
	fmt.Printf("Add it once in the admin panel, or set AGENT_ENDPOINT / AGENT_ENROLLMENT_TOKEN / AGENT_CA_FILE:\n")
	fmt.Printf("  CA certificate:  %s\n  one-time token:  %s\n", filepath.Join(*dir, stub.CAFile), filepath.Join(*dir, stub.TokenFile))

	select {
	case <-ctx.Done():
		return nil
	case err = <-failed:
		return err
	}
}

// send passes a command to the running stub.
func send(dir string, args []string) error {
	socket := filepath.Join(dir, stub.SocketFile)
	client := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}}
	response, err := client.Post("http://labstub/?"+url.Values{"arg": args}.Encode(), "text/plain", nil)
	if err != nil {
		return fmt.Errorf("no running stub at %s: %w", socket, err)
	}
	defer func() { _ = response.Body.Close() }()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		return err
	}
	if response.StatusCode != http.StatusOK {
		return errors.New(strings.TrimSpace(string(body)))
	}
	fmt.Print(string(body))
	return nil
}
