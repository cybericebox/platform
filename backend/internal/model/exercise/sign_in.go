package exerciseModel

// Sign-in entries of a device (devices[].sign_in): what a learner needs to connect to the machine (a port, an
// account, a ready command). They describe the machine, so they belong to the device and hold for every task.
// user, password, command and note may name {{var.<name>}}, the same value the device gets in its bootstrap;
// {{task.<key>}} is refused everywhere here, and so is a value that is a task's answer. command may also hold
// {{address}}, {{port}} and {{user}}, filled in for the running lab.

import (
	"fmt"
	"net/netip"
	"strconv"
	"strings"
	"unicode/utf8"
)

// SignIn is one way to sign in to a device.
type SignIn struct {
	Name     string `json:"name"`
	Port     int32  `json:"port,omitempty"`
	User     string `json:"user,omitempty"`
	Password string `json:"password,omitempty"`
	Command  string `json:"command,omitempty"`
	// Find: the learner has to find the user and the password; they are never sent to them.
	Find bool `json:"find,omitempty"`
	// Note is the author's own; it never leaves the authoring API.
	Note string `json:"note,omitempty"`
}

const (
	MaxSignIns         = 8
	MaxSignInName      = 40
	MaxSignInUser      = 64
	MaxSignInPassword  = 128
	MaxSignInCommand   = 200
	MaxSignInNote      = 500
	minAnswerInCommand = 4
)

// Reasons of ErrSignInInvalid (public context "reason").
const (
	SignInNotNode      = "not_node"
	SignInTooMany      = "too_many"
	SignInTooLong      = "too_long"
	SignInPort         = "port"
	SignInNameRequired = "name_required"
	SignInNameTaken    = "name_taken"
	SignInTaskRef      = "task_ref"
	SignInReference    = "reference"
	SignInAnswer       = "answer"
)

func signInInvalid(device string, position int, field, reason string) error {
	path := "sign_in"
	if position > 0 {
		path = fmt.Sprintf("sign_in[%d].%s", position, field)
	}
	return ErrSignInInvalid.WithPublicContext("device", device).WithPublicContext("field", path).
		WithPublicContext("reason", reason).Err()
}

// signInShapeFailure is what even a draft may not hold.
func signInShapeFailure(d Device) error {
	if len(d.SignIn) == 0 {
		return nil
	}
	if !d.Type.IsNode() {
		return signInInvalid(d.Name, 0, "", SignInNotNode)
	}
	if len(d.SignIn) > MaxSignIns {
		return signInInvalid(d.Name, 0, "", SignInTooMany)
	}
	for i, s := range d.SignIn {
		for _, v := range []struct {
			field, value string
			max          int
		}{
			{"name", s.Name, MaxSignInName}, {"user", s.User, MaxSignInUser}, {"password", s.Password, MaxSignInPassword},
			{"command", s.Command, MaxSignInCommand}, {"note", s.Note, MaxSignInNote},
		} {
			if utf8.RuneCountInString(v.value) > v.max {
				return signInInvalid(d.Name, i+1, v.field, SignInTooLong)
			}
		}
		if s.Port < 0 || s.Port > 65535 {
			return signInInvalid(d.Name, i+1, "port", SignInPort)
		}
	}
	return nil
}

// signInFailures is the publish check of the entries of a variant.
func (v Variant) signInFailures(f *failures) {
	vars := map[string]Variable{}
	for _, variable := range v.Topology.Variables {
		vars[variable.Name] = variable
	}
	answers := v.fixedAnswers()
	for _, d := range v.Topology.Devices {
		names := map[string]bool{}
		for i, s := range d.SignIn {
			name := strings.TrimSpace(s.Name)
			switch {
			case name == "":
				f.add(signInInvalid(d.Name, i+1, "name", SignInNameRequired))
			case names[strings.ToLower(name)]:
				f.add(signInInvalid(d.Name, i+1, "name", SignInNameTaken))
			}
			names[strings.ToLower(name)] = true
			for _, field := range []struct{ name, text string }{{"name", s.Name}, {"user", s.User}, {"password", s.Password}, {"command", s.Command}, {"note", s.Note}} {
				refs, err := SubstitutionRefs(field.text)
				if err != nil {
					f.add(signInInvalid(d.Name, i+1, field.name, SignInReference))
					continue
				}
				for _, ref := range refs {
					switch {
					case ref.Kind == RefTask:
						f.add(signInInvalid(d.Name, i+1, field.name, SignInTaskRef))
					case field.name == "name" || vars[ref.Name].Name == "":
						f.add(signInInvalid(d.Name, i+1, field.name, SignInReference))
					}
				}
			}
			if field := signInGivesAway(s, vars, answers); field != "" {
				f.add(signInInvalid(d.Name, i+1, field, SignInAnswer))
			}
		}
	}
}

// fixedAnswers are the answers of the tasks that are written in the document (a generated one cannot be typed).
func (v Variant) fixedAnswers() []string {
	var out []string
	for _, task := range v.Tasks {
		if task.Check.Answer == nil {
			continue
		}
		for _, value := range append(append([]string(nil), task.Check.Answer.Values...), task.Check.Answer.Accept...) {
			if value = strings.TrimSpace(value); value != "" && !strings.HasPrefix(value, "template:") {
				out = append(out, value)
			}
		}
	}
	return out
}

// signInGivesAway names the field of an entry that would show the learner an answer, "" for none. Constant
// variables count as what they stand for.
func signInGivesAway(s SignIn, vars map[string]Variable, answers []string) string {
	text := func(raw string) string {
		out, err := Substitute(raw, func(ref Ref) (string, bool) { return vars[ref.Name].Value, ref.Kind == RefVar }, false)
		if err != nil {
			return raw
		}
		return out
	}
	for _, answer := range answers {
		inside := func(value string) bool {
			return value == answer || len(answer) >= minAnswerInCommand && strings.Contains(value, answer)
		}
		if inside(text(s.Name)) {
			return "name"
		}
		if s.Find {
			continue // nothing else of it is shown
		}
		switch {
		case text(s.User) == answer:
			return "user"
		case text(s.Password) == answer:
			return "password"
		case inside(text(s.Command)):
			return "command"
		}
	}
	return ""
}

// RunSignIn is an entry as one running lab keeps it: the variables resolved, nothing the learner must not get.
type RunSignIn struct {
	Device   string `json:"device"`
	Name     string `json:"name"`
	Port     int32  `json:"port,omitempty"`
	User     string `json:"user,omitempty"`
	Password string `json:"password,omitempty"`
	Command  string `json:"command,omitempty"`
	Find     bool   `json:"find,omitempty"`
	// Static is the address the module fixes; Gateway and Host name an address inside a gateway network of the run.
	Static  string `json:"static,omitempty"`
	Gateway string `json:"gateway,omitempty"`
	Host    int32  `json:"host,omitempty"`
}

// RunSignIns resolves the entries of the variant for one lab. vars are the values pinned for it, answers the task
// values of the lab: an entry never carries one of them.
func (v Variant) RunSignIns(vars map[string]string, answers map[string]string) []RunSignIn {
	lookup := func(ref Ref) (string, bool) {
		value, ok := vars[ref.Name]
		return value, ok && ref.Kind == RefVar
	}
	forbidden := map[string]bool{}
	for _, value := range answers {
		if value != "" {
			forbidden[value] = true
		}
	}
	value := func(raw string) string {
		out, err := Substitute(raw, lookup, false)
		if err != nil {
			return ""
		}
		for answer := range forbidden {
			if out == answer || len(answer) >= minAnswerInCommand && strings.Contains(out, answer) {
				return ""
			}
		}
		return out
	}
	var out []RunSignIn
	for _, d := range v.Topology.Devices {
		if len(d.SignIn) == 0 {
			continue
		}
		static, gateway, host := d.knownAddress()
		for _, s := range d.SignIn {
			entry := RunSignIn{Device: d.Name, Name: value(s.Name), Port: s.Port, Find: s.Find, Static: static, Gateway: gateway, Host: host}
			if !s.Find {
				entry.User, entry.Password, entry.Command = value(s.User), value(s.Password), value(s.Command)
			}
			out = append(out, entry)
		}
	}
	return out
}

// knownAddress is what the platform knows of the address of a device: the laboratory reports none, so only one
// the module writes down counts, preferably on a gateway network (the learner reaches it directly).
func (d Device) knownAddress() (static, gateway string, host int32) {
	for _, iface := range d.Interfaces {
		if ref := iface.IP.AddressRef; ref != nil && iface.IP.Type == IPConfigTypeStatic {
			return "", ref.Gateway, ref.Host
		}
	}
	for _, iface := range d.Interfaces {
		if iface.IP.Type != IPConfigTypeStatic || len(iface.IP.Addresses) == 0 {
			continue
		}
		if prefix, err := netip.ParsePrefix(iface.IP.Addresses[0]); err == nil {
			return prefix.Addr().String(), "", 0
		}
	}
	return "", "", 0
}

// Address is the address of the device in a run whose gateway networks are cidrs (by gateway name); "" when
// it is not known.
func (s RunSignIn) Address(cidrs map[string]string) string {
	if s.Gateway == "" {
		return s.Static
	}
	prefix, err := netip.ParsePrefix(cidrs[s.Gateway])
	if err != nil || !prefix.Addr().Is4() {
		return ""
	}
	bytes := prefix.Masked().Addr().As4()
	bytes[3] = byte(s.Host)
	return netip.AddrFrom4(bytes).String()
}

// ReadyCommand is the command with the address, the port and the user of this run written in; "" when it needs
// something that is not known.
func (s RunSignIn) ReadyCommand(address string) string {
	out := s.Command
	for placeholder, value := range map[string]string{"{{address}}": address, "{{port}}": portText(s.Port), "{{user}}": s.User} {
		if !strings.Contains(out, placeholder) {
			continue
		}
		if value == "" {
			return ""
		}
		out = strings.ReplaceAll(out, placeholder, value)
	}
	return out
}

func portText(port int32) string {
	if port == 0 {
		return ""
	}
	return strconv.Itoa(int(port))
}

// LabSignIn is one entry as the owner of a running lab gets it.
type LabSignIn struct {
	Device   string `json:"Device"`
	Name     string `json:"Name"`
	Address  string `json:"Address,omitempty"`
	Port     int32  `json:"Port,omitempty"`
	User     string `json:"User,omitempty"`
	Password string `json:"Password,omitempty"`
	Command  string `json:"Command,omitempty"`
	Find     bool   `json:"Find"`
}

// LabSignIns are the entries with the addresses of this run.
func LabSignIns(entries []RunSignIn, gateways []LabDeployedGateway) []LabSignIn {
	cidrs := map[string]string{}
	for _, g := range gateways {
		cidrs[g.Name] = g.CIDR
	}
	var out []LabSignIn
	for _, s := range entries {
		address := s.Address(cidrs)
		out = append(out, LabSignIn{Device: s.Device, Name: s.Name, Address: address, Port: s.Port, User: s.User,
			Password: s.Password, Command: s.ReadyCommand(address), Find: s.Find})
	}
	return out
}

// WarnSignInUnused: a shown password (or the variable it names) stands nowhere on its device, so the machine may
// not accept it. An image may already hold the account, so it never stops a publish.
const WarnSignInUnused = "sign_in_value_unused"

// signInWarnings lists the entries whose password the device is not given. A device with a secret variable or a
// file of the archive cannot be read, so it is not judged.
func signInWarnings(variants []Variant) []ContentWarning {
	var out []ContentWarning
	for position, variant := range variants {
		for _, d := range variant.Topology.Devices {
			given, readable := d.givenTexts()
			for _, s := range d.SignIn {
				if s.Find || s.Password == "" || !readable {
					continue
				}
				if !strings.Contains(given, s.Password) {
					out = append(out, ContentWarning{Code: WarnSignInUnused, Device: d.Name, Entry: s.Name, Variant: position + 1, WithFiles: []int{}, WithoutFiles: []int{}})
				}
			}
		}
	}
	return out
}

func (d Device) givenTexts() (string, bool) {
	var b strings.Builder
	add := func(text string) { b.WriteString(text); b.WriteByte('\n') }
	for _, env := range d.Bootstrap.Env {
		if env.Secret {
			return "", false
		}
		add(env.Value)
	}
	for _, file := range d.Bootstrap.Files {
		if file.Source != nil {
			return "", false
		}
		add(file.Content)
	}
	add(d.Bootstrap.Script)
	for _, argument := range append(append([]string(nil), d.Command...), d.Args...) {
		add(argument)
	}
	return b.String(), true
}
