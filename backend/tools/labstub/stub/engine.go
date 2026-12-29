package stub

import (
	"crypto/sha256"
	"encoding/hex"
	"time"
)

// The state changes with time: advance is called under the lock before anything is read or changed.

type labKey struct{ group, name string }

// intent is the last lifecycle command of a lab or group.
type intent struct {
	desired   string // Running or Stopped
	operation string
	revision  int64
	at        time.Time
	snapshot  bool // a stop that asked for a snapshot
}

type retirement struct {
	expectedUID   string
	stopOperation string
	stopRevision  int64
	operation     string
	revision      int64
	at            time.Time
}

type group struct {
	name        string
	uid         string
	index       int
	labels      map[string]string
	deployGroup string
	deployAfter []string
	reservation string
	vpn         bool
	internet    bool
	suspended   bool
	probe       bool
	vpnSize     amount
	gatewaySize amount
	createdAt   time.Time
	deletedAt   time.Time
	generation  int64
	life        *intent
	retired     *retirement
}

type amount struct{ cpu, memory int64 }

type lab struct {
	group, name string
	uid         string
	index       int
	specJSON    []byte
	spec        labSpec
	labels      map[string]string
	deployGroup string
	deployAfter []string
	reservation string
	checks      []string
	generation  int64
	createdAt   time.Time
	// startedAt is when the current start began; the lab is ready a delay after it.
	startedAt   time.Time
	ready       bool
	deletedAt   time.Time
	life        *intent
	retired     *retirement
	receipt     *receipt
	restarted   map[string]time.Time
	restarts    map[string]int32
	stoppedDevs map[string]bool
	rescue      map[string]bool
	checkRuns   map[string]time.Time
	passedAt    map[string]time.Time
	checkAt     map[string]checkSeen
}

type checkSeen struct {
	passed  bool
	changed time.Time
}

type receipt struct {
	groupUID, namespaceUID, operation, definitionHash, creationID string
	revision                                                      int64
}

func (s *Stub) delay() time.Duration {
	if s.scenario == ScenarioSlow {
		return 10 * s.opts.Delay
	}
	return s.opts.Delay
}

// teardown is how long a stop, a delete and a retirement take.
func (s *Stub) teardown() time.Duration { return s.delay() / 2 }

func (s *Stub) advance(now time.Time) {
	for key, l := range s.labs {
		if !l.deletedAt.IsZero() && now.Sub(l.deletedAt) >= s.teardown() {
			delete(s.labs, key)
			continue
		}
		if l.stopped() {
			l.ready = false
			continue
		}
		g := s.groups[l.group]
		if !l.ready && (s.scenario == ScenarioNoResources || (g != nil && g.suspended)) {
			l.startedAt = now // nothing is dispatched: the start has not begun
			continue
		}
		if !l.ready && s.scenario != ScenarioDeviceFail && now.Sub(l.startedAt) >= s.delay() {
			l.ready = true
		}
	}
	for name, g := range s.groups {
		if g.deletedAt.IsZero() || now.Sub(g.deletedAt) < s.teardown() {
			continue
		}
		delete(s.groups, name)
		delete(s.policies, name)
		for key := range s.labs {
			if key.group == name {
				delete(s.labs, key)
			}
		}
		for key := range s.clients {
			if key.group == name {
				delete(s.clients, key)
			}
		}
	}
}

func (l *lab) stopped() bool { return l.life != nil && l.life.desired == "Stopped" }

// stable makes a short identifier that does not change between calls.
func stable(parts ...string) string {
	sum := sha256.New()
	for _, part := range parts {
		sum.Write([]byte(part))
		sum.Write([]byte{0})
	}
	return hex.EncodeToString(sum.Sum(nil))[:8]
}

// observationLag puts the time of every observation a little into the past, as a real laboratory's is: it is what its operator
// wrote earlier. The platform refuses an observation from the future, which "now" is for a caller that took its own "now"
// before asking, or runs on a clock a moment behind.
const observationLag = 2 * time.Second

func observed(now time.Time) int64 { return now.Add(-observationLag).UnixMilli() }

func millis(t time.Time) int64 {
	if t.IsZero() {
		return 0
	}
	return t.UnixMilli()
}
