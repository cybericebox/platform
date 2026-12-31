package exerciseModel

import (
	"errors"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func signInVariant(entries ...SignIn) Variant {
	db := Device{Name: "db", Type: DeviceTypeNode, Image: "x", SignIn: entries,
		Interfaces: []Interface{{Name: "eth0", IP: IPConfig{Type: IPConfigTypeStatic, AddressRef: &NetworkIPRef{Gateway: "vpn", Host: 10}}}},
		Bootstrap:  Bootstrap{Env: []EnvVar{{Name: "PASS", Value: "{{var.db_pass}}"}}}}
	return Variant{
		Topology: Topology{Devices: []Device{db}, Variables: []Variable{{Name: "db_pass", Template: "\\l{8}"}, {Name: "who", Value: "ICE{secret}"}}},
		Tasks:    []Task{{Check: Check{Answer: &AnswerCheck{Type: AnswerTypeFlag, Values: []string{"ICE{secret}"}}}}},
	}
}

func signInReasons(v Variant) []string {
	var out []string
	for err := range every(v.signInFailures) {
		var carrier interface{ PublicContext() map[string]any }
		if errors.As(err, &carrier) {
			out = append(out, carrier.PublicContext()["field"].(string)+" "+carrier.PublicContext()["reason"].(string))
		}
	}
	return out
}

func TestSignInPublishRules(t *testing.T) {
	require.Empty(t, signInReasons(signInVariant(SignIn{Name: "PostgreSQL", Port: 5432, User: "app", Password: "{{var.db_pass}}", Command: "psql -h {{address}} -U {{user}}"})))
	for reason, entry := range map[string]SignIn{
		"sign_in[1].name name_required": {Name: " "},
		"sign_in[1].password task_ref":  {Name: "a", Password: "{{task.flag}}"},
		"sign_in[1].user reference":     {Name: "a", User: "{{var.none}}"},
		"sign_in[1].password answer":    {Name: "a", Password: "ICE{secret}"},
		"sign_in[1].user answer":        {Name: "a", User: "{{var.who}}"},
		"sign_in[1].command answer":     {Name: "a", Command: "echo ICE{secret}"},
		"sign_in[1].name answer":        {Name: "ICE{secret}", Find: true},
	} {
		require.Contains(t, signInReasons(signInVariant(entry)), reason)
	}
	require.Contains(t, signInReasons(signInVariant(SignIn{Name: "a"}, SignIn{Name: "A"})), "sign_in[2].name name_taken")
	require.Empty(t, signInReasons(signInVariant(SignIn{Name: "a", Password: "ICE{secret}", Find: true})), "what the learner finds is never shown")
}

func TestSignInOfARun(t *testing.T) {
	v := signInVariant(
		SignIn{Name: "PostgreSQL", Port: 5432, User: "app", Password: "{{var.db_pass}}", Command: "psql -h {{address}} -p {{port}} -U {{user}}", Note: "private"},
		SignIn{Name: "admin", User: "root", Password: "hunter2", Command: "ssh root@{{address}}", Find: true},
		SignIn{Name: "leak", Password: "ICE{run}"},
	)
	entries := v.RunSignIns(map[string]string{"db_pass": "qwertyui"}, map[string]string{"flag": "ICE{run}"})
	got := LabSignIns(entries, []LabDeployedGateway{{Name: "vpn", CIDR: "10.129.7.0/24"}})
	require.Equal(t, LabSignIn{Device: "db", Name: "PostgreSQL", Address: "10.129.7.10", Port: 5432, User: "app", Password: "qwertyui", Command: "psql -h 10.129.7.10 -p 5432 -U app"}, got[0])
	require.Equal(t, LabSignIn{Device: "db", Name: "admin", Address: "10.129.7.10", Find: true}, got[1])
	require.Empty(t, got[2].Password, "an answer of the run is never a password")

	unknown := LabSignIns(entries, nil)
	require.Empty(t, unknown[0].Address)
	require.Empty(t, unknown[0].Command, "a command with an address nobody knows is not given")

	static := Device{Interfaces: []Interface{{IP: IPConfig{Type: IPConfigTypeStatic, Addresses: []string{"10.20.0.5/24"}}}}}
	address, _, _ := static.knownAddress()
	require.Equal(t, "10.20.0.5", address)
	address, gateway, _ := Device{Interfaces: []Interface{{IP: IPConfig{Type: "dhcp"}}}}.knownAddress()
	require.Empty(t, address+gateway)
}

func TestSignInShapeAndWarnings(t *testing.T) {
	require.Error(t, signInShapeFailure(Device{Name: "d", Type: DeviceTypeNode, SignIn: []SignIn{{Password: strings.Repeat("a", MaxSignInPassword+1)}}}))
	require.Error(t, signInShapeFailure(Device{Name: "d", Type: DeviceTypeNode, SignIn: make([]SignIn, MaxSignIns+1)}))
	require.NoError(t, signInShapeFailure(Device{Name: "d", Type: DeviceTypeNode, SignIn: []SignIn{{}}}))

	warned := signInWarnings([]Variant{signInVariant(SignIn{Name: "typed", Password: "nowhere"}, SignIn{Name: "var", Password: "{{var.db_pass}}"})})
	require.Len(t, warned, 1)
	require.Equal(t, "typed", warned[0].Entry)
}
