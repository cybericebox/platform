package assistant_test

import (
	"bufio"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

func measureCall(t *testing.T, srv *httptest.Server, method, path string, header ...string) (*http.Response, envelope) {
	t.Helper()
	req, _ := http.NewRequest(method, srv.URL+path, nil)
	req.Header.Set("X-Test-User", author.String())
	for i := 0; i+1 < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = resp.Body.Close() })
	return resp, decodeEnvelope(t, resp)
}

func readFramesUntilClosed(t *testing.T, resp *http.Response) []string {
	t.Helper()
	var frames []string
	var current []string
	sc := bufio.NewScanner(resp.Body)
	done := make(chan struct{})
	go func() {
		defer close(done)
		for sc.Scan() {
			line := sc.Text()
			if strings.HasPrefix(line, ":") {
				continue // a comment (the one that opens the stream) is not part of a frame
			}
			if line == "" {
				if len(current) > 0 {
					frames = append(frames, strings.Join(current, "|"))
				}
				current = nil
				continue
			}
			current = append(current, line)
		}
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("the stream of a finished run must end")
	}
	return frames
}

func TestAStreamOfARunThatIsStillGoingKeepsOpenAndPicksUpNewEvents(t *testing.T) {
	srv, port := opponentServer(t)
	port.state = assistantModel.RunRunning
	run := uuid.Must(uuid.NewV7()).String()
	req, _ := http.NewRequest(http.MethodGet, srv.URL+opponentBase+"/"+run+"/events", nil)
	req.Header.Set("X-Test-User", author.String())
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = resp.Body.Close() })
	lines := make(chan string, 16)
	go func() {
		sc := bufio.NewScanner(resp.Body)
		for sc.Scan() {
			lines <- sc.Text()
		}
		close(lines)
	}()
	time.Sleep(100 * time.Millisecond)
	port.mu.Lock()
	port.events = append(port.events, assistantModel.RunEvent{Seq: 1, Type: "step", Data: `{"type":"step"}`})
	port.mu.Unlock()
	deadline := time.After(5 * time.Second)
	for {
		select {
		case line, open := <-lines:
			if !open {
				t.Fatal("a running run's stream must stay open")
			}
			if line == `data: {"type":"step"}` {
				return
			}
		case <-deadline:
			t.Fatal("the new event never arrived")
		}
	}
}
