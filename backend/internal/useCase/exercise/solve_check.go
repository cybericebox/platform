package exercise

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	challengeAttempt "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// What a check of a module by solving it needs of the catalogue: the tasks of a variant, one task as a participant reads it,
// and what an answer to it is worth. The answers themselves never leave.

type (
	// SolveTask is one task of a variant somebody can solve.
	SolveTask struct {
		ID       uuid.UUID
		Key      string
		Name     string
		Requires []string
		// State: it is judged by the state of the lab, not by an answer.
		State bool
		// WebOnly: its machines are reached only by the web access of the platform, which needs a signed-in person.
		WebOnly bool
	}

	// SolvePlan is what a check of a variant is made of. A theory task is only read, so it is not in Tasks.
	SolvePlan struct {
		Tasks []SolveTask
		// Number is the variant's place in the module, 0 when it is the only one.
		Number int
		// Joins: the lab has a VPN entry.
		Joins bool
		// ContentHash moves when anything in the variants of the version does.
		ContentHash string
	}

	// SolveBrief is a task as a participant reads it, with the files they download.
	SolveBrief struct {
		Text  string
		Files []MaterialFile
		// Joins: the machines of the task are reached over the VPN of the lab.
		Joins bool
	}
)

// SolvePlanOf reads the tasks of a variant in the order of the module.
func (u *ExerciseUseCase) SolvePlanOf(ctx context.Context, versionID, variantID uuid.UUID) (SolvePlan, error) {
	_, variant, _, err := u.loadVersionVariant(ctx, versionID, variantID)
	if err != nil {
		return SolvePlan{}, err
	}
	version, err := u.exercises.GetVersion(ctx, versionID)
	if err != nil {
		return SolvePlan{}, exerciseModel.ErrExerciseVersionNotFound.Err()
	}
	hash, err := contentHash(version.Variants)
	if err != nil {
		return SolvePlan{}, err
	}
	plan := SolvePlan{Joins: variant.Topology.HasGateway(exerciseModel.DeviceTypeVPNGateway), ContentHash: hash}
	if len(version.Variants) > 1 {
		plan.Number = 1 + slices.IndexFunc(version.Variants, func(v exerciseModel.Variant) bool { return v.ID == variantID })
	}
	for _, task := range variant.Tasks {
		if task.IsTheory() {
			continue
		}
		plan.Tasks = append(plan.Tasks, SolveTask{
			ID: task.ID, Key: task.Key, Name: strings.TrimSpace(task.Name), Requires: slices.Clone(task.Requires),
			State: task.Check.State != nil, WebOnly: webOnly(task, variant.Topology.HasLab(), plan.Joins),
		})
	}
	return plan, nil
}

func contentHash(variants []exerciseModel.Variant) (string, error) {
	raw, err := json.Marshal(variants)
	if err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to read the version").Err()
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:16]), nil
}

// SolveContentHash is the ContentHash of what is checked now: the working copy of the module, else its published version.
func (u *ExerciseUseCase) SolveContentHash(ctx context.Context, exerciseID uuid.UUID) (string, error) {
	e, err := u.exercises.GetByID(ctx, exerciseID)
	if err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to get exercise").Err()
	}
	current := e.DraftVersionID
	if !current.Valid {
		current = e.PublishedVersionID
	}
	if !current.Valid {
		return "", nil
	}
	version, err := u.exercises.GetVersion(ctx, current.UUID)
	if err != nil {
		return "", exerciseModel.ErrExerciseVersionNotFound.Err()
	}
	return contentHash(version.Variants)
}

// webOnly: the text of the task leads to its machines by a link of the web access and gives no address on the lab's network,
// or the lab has no VPN entry and the task has no file to work with.
func webOnly(task exerciseModel.Task, hasLab, joins bool) bool {
	link, address := false, false
	for _, p := range task.Placeholders {
		if p.Kind == exerciseModel.PlaceholderExternalLink {
			link = true
		} else {
			address = true
		}
	}
	if !joins {
		return hasLab && (link || address || task.Check.State != nil || len(task.Attachments) == 0)
	}
	return link && !address
}

// MaySolve says whether the actor may have the tasks of the module solved by Cyber Brain: the right to work with it and the one
// to test the module, beside the one to edit it. AuthorizeTestDeploy and AuthorizeSolving refuse who may not.
func (u *ExerciseUseCase) MaySolve(ctx context.Context, actor Actor, exerciseID uuid.UUID) (bool, error) {
	may, err := u.can(ctx, actor, rights.BrainUse, rights.All())
	if err != nil || !may {
		return false, err
	}
	e, err := u.loadModule(ctx, exerciseID)
	if err != nil {
		return false, err
	}
	return u.can(ctx, actor, rights.ModuleChecks, moduleOf(e))
}

func (u *ExerciseUseCase) AuthorizeSolving(ctx context.Context, actor Actor) error {
	return u.allow(ctx, actor, rights.BrainUse, rights.All())
}

// SolveBriefOf builds one task of the owner's test lab as a participant reads it: the theory of its step, the text with the
// addresses of this lab, how it is answered, and the files. It is built from what a participant is shown, never by taking
// things out of the author's document.
func (u *ExerciseUseCase) SolveBriefOf(ctx context.Context, owner, deployID, taskID uuid.UUID) (SolveBrief, error) {
	status, deploy, err := u.deployTestStatus(ctx, owner, deployID)
	if err != nil {
		return SolveBrief{}, err
	}
	_, variant, _, err := u.loadVersionVariant(ctx, deploy.VersionID, deploy.VariantID)
	if err != nil {
		return SolveBrief{}, err
	}
	at := slices.IndexFunc(variant.Tasks, func(t exerciseModel.Task) bool { return t.ID == taskID })
	if at < 0 {
		return SolveBrief{}, exerciseModel.ErrExerciseVersionNotFound.Err()
	}
	task := variant.Tasks[at]
	parts := []string{"# " + strings.TrimSpace(task.Name)}
	var refs []exerciseModel.AttachmentRef
	// The theory shown on the same step, above the task.
	first := at
	for first > 0 && variant.Tasks[first].WithPrevious {
		first--
	}
	for _, read := range variant.Tasks[first:at] {
		if !read.IsTheory() {
			continue
		}
		for _, block := range read.Content {
			switch block.Type {
			case exerciseModel.ContentText:
				parts = append(parts, renderDescription(block.Doc, placeholderResolver(read.Placeholders, status)))
			case exerciseModel.ContentFile:
				refs = append(refs, exerciseModel.AttachmentRef{FileID: block.FileID, Name: block.Name})
			}
		}
	}
	parts = append(parts, renderDescription(task.Description, placeholderResolver(task.Placeholders, status)))
	joins := variant.Topology.HasGateway(exerciseModel.DeviceTypeVPNGateway)
	if joins {
		parts = append(parts, machinesText(status))
	}
	refs = append(refs, task.Attachments...)
	files, err := u.readAttachments(ctx, refs)
	if err != nil {
		return SolveBrief{}, err
	}
	var names []string
	for i := range files {
		files[i].Name = freeFileName(files[i].Name, names)
		names = append(names, files[i].Name)
	}
	if len(names) > 0 {
		parts = append(parts, "Files of the task: "+strings.Join(names, ", "))
	}
	parts = append(parts, answerText(task, deployAnswer(deploy, taskID)))
	return SolveBrief{Text: strings.Join(nonEmpty(parts), "\n\n"), Files: files, Joins: joins}, nil
}

// machinesText names the networks a participant is shown for the lab, never the address of a machine.
func machinesText(status exerciseModel.LabDeployStatus) string {
	var networks []string
	for _, g := range status.Gateways {
		if g.CIDR != "" && g.Kind == "vpn" {
			networks = append(networks, g.CIDR)
		}
	}
	text := "The machines of the task can be reached over the network."
	if len(networks) > 0 {
		text += " Networks: " + strings.Join(networks, ", ")
	}
	return text
}

// freeFileName is the name of a file in the folder of the task: without a path, and with a number when it is taken.
func freeFileName(name string, taken []string) string {
	name = path.Base(strings.ReplaceAll(strings.TrimSpace(name), "\\", "/"))
	if name == "." || name == "/" || name == ".." {
		name = "file"
	}
	ext := path.Ext(name)
	out := name
	for n := 2; slices.Contains(taken, out); n++ {
		out = fmt.Sprintf("%s-%d%s", strings.TrimSuffix(name, ext), n, ext)
	}
	return out
}

// deployAnswer is what the owner of a test chooses from, in the order pinned with the test.
func deployAnswer(deploy exerciseModel.TestDeploy, taskID uuid.UUID) eventChallengeModel.SnapshotAnswer {
	var out eventChallengeModel.SnapshotAnswer
	for _, f := range deploy.Flags {
		if f.TaskID == taskID && len(f.Answer) > 0 && json.Unmarshal(f.Answer, &out) == nil {
			return out
		}
	}
	return eventChallengeModel.SnapshotAnswer{}
}

// answerText says how the task is answered, with the options to choose from and nothing about which are right.
func answerText(task exerciseModel.Task, shown eventChallengeModel.SnapshotAnswer) string {
	answer := task.Check.Answer
	if answer == nil {
		return "How to answer: bring the machines to the state the task asks for, then answer \"done\". The state is checked at that moment."
	}
	list := func(items []exerciseModel.AnswerItem, mark func(int) string) string {
		var b strings.Builder
		for i, item := range items {
			b.WriteString("\n" + mark(i) + ". " + item.Text)
		}
		return b.String()
	}
	number := func(i int) string { return strconv.Itoa(i + 1) }
	letter := func(i int) string { return string(rune('A' + i)) }
	hint := ""
	if answer.InputHint != "" {
		hint = " Example of the form: " + answer.InputHint
	}
	switch answer.Type {
	case exerciseModel.AnswerTypeOne:
		return "How to answer: the number of the one right option." + list(shown.Options, number)
	case exerciseModel.AnswerTypeMany:
		return "How to answer: the numbers of all right options, separated by commas." + list(shown.Options, number)
	case exerciseModel.AnswerTypeMatch:
		return "How to answer: a letter for every number, as in 1=B, 2=A." + list(shown.Left, number) + "\n" + list(shown.Right, letter)
	case exerciseModel.AnswerTypeText:
		return "How to answer: a text." + hint
	}
	return "How to answer: a flag of the form ICE{...}." + hint
}

// SolveJudgement is what an answer is worth.
type SolveJudgement string

const (
	SolveAccepted SolveJudgement = "accepted"
	SolveRejected SolveJudgement = "rejected"
	// SolveUnknown: the answer could not be checked; it says nothing about the task.
	SolveUnknown SolveJudgement = "unknown"
)

// JudgeSolveAnswer checks an answer to a task of the owner's test lab with the checker of the owner's own answers. An answer
// in a wrong form is a wrong answer. A task judged by the state of the lab is not judged here (SolveStatePassed).
func (u *ExerciseUseCase) JudgeSolveAnswer(ctx context.Context, owner, deployID, taskID uuid.UUID, value string) (SolveJudgement, error) {
	deploy, err := u.testDeploys.GetOwned(ctx, deployID, owner)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return SolveUnknown, nil
		}
		return SolveUnknown, model.ErrPlatform.WithError(err).WithMessage("Failed to load test deploy").Err()
	}
	if !slices.ContainsFunc(deploy.Flags, func(f exerciseModel.DeployFlag) bool { return f.TaskID == taskID }) {
		return SolveUnknown, nil // nothing to compare with
	}
	shown, typed, choice := deployAnswer(deploy, taskID), value, eventChallengeModel.Choice{}
	if eventChallengeModel.IsChoice(shown.Type) {
		var ok bool
		if choice, ok = parseChoice(shown, value); !ok {
			return SolveRejected, nil
		}
		typed = ""
	}
	correct, err := u.checkTestAnswer(ctx, owner, deployID, taskID, typed, choice, false)
	switch {
	case errors.Is(err, challengeAttempt.ErrAnswerInvalid.Err()), errors.Is(err, challengeAttempt.ErrAnswerTooLong.Err()):
		return SolveRejected, nil
	case errors.Is(err, exerciseModel.ErrTestDeployNotFound.Err()):
		return SolveUnknown, nil
	case err != nil:
		return SolveUnknown, err
	case correct:
		return SolveAccepted, nil
	}
	return SolveRejected, nil
}

var (
	choiceSplit = regexp.MustCompile(`[\s,;.]+`)
	matchPair   = regexp.MustCompile(`(\d+)\s*(?:=|:|-|→|->)\s*([A-Za-z])\b`)
)

// parseChoice reads the numbers (and letters) answerText asks for back into the items they stand for.
func parseChoice(shown eventChallengeModel.SnapshotAnswer, value string) (eventChallengeModel.Choice, bool) {
	out := eventChallengeModel.Choice{}
	if shown.Type == exerciseModel.AnswerTypeMatch {
		for _, pair := range matchPair.FindAllStringSubmatch(value, eventChallengeModel.MaxChoiceItems+1) {
			left, err := strconv.Atoi(pair[1])
			right := int(strings.ToUpper(pair[2])[0] - 'A')
			if err != nil || left < 1 || left > len(shown.Left) || right >= len(shown.Right) {
				return out, false
			}
			out.Matches = append(out.Matches, eventChallengeModel.Match{Left: shown.Left[left-1].ID, Right: shown.Right[right].ID})
		}
		return out, len(out.Matches) > 0
	}
	for _, part := range choiceSplit.Split(strings.TrimSpace(value), -1) {
		if part == "" {
			continue
		}
		n, err := strconv.Atoi(part)
		if err != nil || n < 1 || n > len(shown.Options) {
			return out, false
		}
		out.Options = append(out.Options, shown.Options[n-1].ID)
	}
	return out, len(out.Options) > 0
}

// solveStateSoon is the longest schedule of a state check that is waited for after an answer.
const solveStateSoon = 45 * time.Second

// SolveStateCheck has the laboratory look at a state task now. soon is false when it does not look soon after this: the author
// allows no run on demand (the laboratory refuses it too), or it was refused this time, and the schedule is rare or there is none.
// What is known then may be from before the answer.
func (u *ExerciseUseCase) SolveStateCheck(ctx context.Context, owner, deployID, taskID uuid.UUID) (soon bool, err error) {
	deploy, err := u.testDeploys.GetOwned(ctx, deployID, owner)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return false, nil
		}
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to load test deploy").Err()
	}
	if deploy.IsStatic() || u.labChecks == nil {
		return false, nil
	}
	_, variant, _, err := u.loadVersionVariant(ctx, deploy.VersionID, deploy.VariantID)
	if err != nil {
		return false, err
	}
	at := slices.IndexFunc(variant.Tasks, func(t exerciseModel.Task) bool { return t.ID == taskID })
	if at < 0 || variant.Tasks[at].Check.State == nil {
		return false, nil
	}
	if u.RunTestDeployChecks(ctx, owner, deployID, taskID) == nil {
		return true, nil
	}
	every := variant.Tasks[at].Check.State.Every()
	return every > 0 && every <= solveStateSoon, nil
}

// SolveStatePassed says whether the check of a state task of the owner's test lab has passed. known is false while there is no
// result.
func (u *ExerciseUseCase) SolveStatePassed(ctx context.Context, owner, deployID, taskID uuid.UUID) (passed, known bool, err error) {
	deploy, err := u.testDeploys.GetOwned(ctx, deployID, owner)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return false, false, nil
		}
		return false, false, model.ErrPlatform.WithError(err).WithMessage("Failed to load test deploy").Err()
	}
	if deploy.IsStatic() || u.labChecks == nil {
		return false, false, nil
	}
	_, variant, _, err := u.loadVersionVariant(ctx, deploy.VersionID, deploy.VariantID)
	if err != nil {
		return false, false, err
	}
	results, err := u.labChecks.List(ctx, deploy.GroupName, deploy.LabName)
	if err != nil {
		return false, false, model.ErrPlatform.WithError(err).WithMessage("Failed to read the lab checks").Err()
	}
	for _, state := range TaskCheckStates(variant, results) {
		if state.TaskID == taskID {
			return state.Solved || state.FirstSolvedAt != nil, state.Known, nil
		}
	}
	return false, false, nil
}

// privateNetworks are the private IPv4 ranges a stand may live in.
var privateNetworks = []netip.Prefix{
	netip.MustParsePrefix("10.0.0.0/8"),
	netip.MustParsePrefix("172.16.0.0/12"),
	netip.MustParsePrefix("192.168.0.0/16"),
}

// insidePrivateNetwork says whether every address of the prefix is private, not only its first one.
func insidePrivateNetwork(prefix netip.Prefix) bool {
	prefix = prefix.Masked()
	return slices.ContainsFunc(privateNetworks, func(network netip.Prefix) bool {
		return prefix.Bits() >= network.Bits() && network.Contains(prefix.Addr())
	})
}

// PrivateNetworksOnly says whether a WireGuard configuration leads only into private IPv4 networks.
// A configuration that names no network is refused.
func PrivateNetworksOnly(config string) bool {
	found := false
	for line := range strings.Lines(config) {
		name, value, ok := strings.Cut(line, "=")
		if !ok || !strings.EqualFold(strings.TrimSpace(name), "AllowedIPs") {
			continue
		}
		for part := range strings.SplitSeq(value, ",") {
			prefix, err := netip.ParsePrefix(strings.TrimSpace(part))
			if err != nil || !insidePrivateNetwork(prefix) {
				return false
			}
			found = true
		}
	}
	return found
}
