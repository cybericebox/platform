package labagent

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	labclient "github.com/cybericebox/laboratory/pkg/agent/client"
)

// The backend declares the agent contract it is written against (SupportedContract). It must be the contract of the laboratory module that go.mod pins:
// the SDK constant (labclient.ContractVersion) and the version in the contract.lock of that module. CI shows the pinned one in the test log.
func TestPinnedContract(t *testing.T) {
	out, err := exec.Command("go", "list", "-m", "-f", "{{.Dir}}", "github.com/cybericebox/laboratory").Output()
	if err != nil {
		t.Fatalf("the directory of the laboratory module: %v", err)
	}
	dir := strings.TrimSpace(string(out))
	raw, err := os.ReadFile(filepath.Join(dir, "pkg", "agent", "protobuf", "contract.lock"))
	if err != nil {
		t.Fatalf("contract.lock of the pinned laboratory module: %v", err)
	}
	fields := strings.Fields(string(raw))
	if len(fields) < 2 {
		t.Fatalf("contract.lock has no version and fingerprint: %q", raw)
	}
	t.Logf("pinned laboratory contract %s (lock fingerprint %s), backend supports %s", fields[0], fields[1], SupportedContract)
	if fields[0] != labclient.ContractVersion {
		t.Errorf("contract.lock of the module says %s, its SDK says %s", fields[0], labclient.ContractVersion)
	}
	if fields[0] != SupportedContract {
		t.Errorf("go.mod pins a laboratory with contract %s, the backend declares %s (labagent.SupportedContract): bump it with what the new contract adds, or pin the contract it was written for", fields[0], SupportedContract)
	}
}
