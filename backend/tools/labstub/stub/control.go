package stub

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Command is one control command: "scenario <name>", "vpn on|off", "checks pass|fail", "token", "status".
func (s *Stub) Command(args []string) (string, error) {
	line := strings.Join(args, " ")
	switch {
	case len(args) == 2 && args[0] == "scenario":
		if err := s.Scenario(args[1]); err != nil {
			return "", err
		}
	case line == "vpn on" || line == "vpn off":
		s.SetVPN(line == "vpn on")
	case line == "checks pass" || line == "checks fail":
		s.SetChecksPass(line == "checks pass")
	case line == "token":
		if _, err := s.NewToken(); err != nil {
			return "", err
		}
		return "a new one-time token is in " + filepath.Join(s.opts.Dir, TokenFile), nil
	case line != "status":
		return "", fmt.Errorf("unknown command %q: scenario <%s> | vpn on|off | checks pass|fail | token | status", line, strings.Join(Scenarios(), "|"))
	}
	return s.Summary(), nil
}

// ServeControl answers the control commands on a unix socket in the state directory (its owner only).
func (s *Stub) ServeControl(ctx context.Context) error {
	path := filepath.Join(s.opts.Dir, SocketFile)
	_ = os.Remove(path)
	listener, err := (&net.ListenConfig{}).Listen(ctx, "unix", path)
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(path) }()
	server := &http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// The answer may repeat the command: it is plain text, never a page.
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		answer, commandErr := s.Command(r.URL.Query()["arg"])
		if commandErr != nil {
			w.WriteHeader(http.StatusBadRequest)
			answer = commandErr.Error()
		}
		_, _ = io.WriteString(w, answer+"\n")
	})}
	stop := context.AfterFunc(ctx, func() { _ = server.Close() })
	defer stop()
	if err = server.Serve(listener); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

// WebHandler answers every web and console address of a device: there is no machine behind it, and the page says so. The
// access grant the platform posts is neither read nor kept.
func WebHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = fmt.Fprintf(w, "Laboratory stub: no machine runs behind %s.\nThe web page and the console of a device are not imitated.\n", r.Host)
	})
}
