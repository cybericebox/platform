package exercise_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

func TestSolveBrief_IsWhatAParticipantReadsAndNothingMore(t *testing.T) {
	files := &memFiles{files: map[uuid.UUID][]byte{}, types: map[uuid.UUID]string{}}
	uc, owner, deployID, _ := materialsFixture(t, files, "l-lab")
	brief, err := uc.SolveBriefOf(context.Background(), owner, deployID, fixtureFlagTask)
	require.NoError(t, err)
	require.Contains(t, brief.Text, "# Log in")
	require.Contains(t, brief.Text, "Network 10.8.3.0/24\nHost 10.8.3.7")
	require.Contains(t, brief.Text, "Files of the task: notes.txt")
	require.Contains(t, brief.Text, "a flag of the form ICE{...}")
	require.Len(t, brief.Files, 1)
	state, err := uc.SolveBriefOf(context.Background(), owner, deployID, fixtureStateTask)
	require.NoError(t, err)
	require.Contains(t, state.Text, "The state is checked at that moment")
	for _, secret := range []string{secretHint, secretNote, secretFlag, secretOpponent, secretCheck, secretBoot} {
		require.NotContains(t, brief.Text+state.Text, secret)
	}
}

// solveWorld is a test lab of a variant with one task of every kind of answer.
type solveWorld struct {
	uc            *exercise.ExerciseUseCase
	owner, deploy uuid.UUID
	version       uuid.UUID
	variant       exerciseModel.Variant
}

func newSolveWorld(t *testing.T, devices ...exerciseModel.Device) solveWorld {
	t.Helper()
	id := func() uuid.UUID { return uuid.Must(uuid.NewV4()) }
	task := func(name string, answer exerciseModel.AnswerCheck) exerciseModel.Task {
		return exerciseModel.Task{ID: id(), Key: name, Name: name, Check: exerciseModel.Check{Answer: &answer}}
	}
	w := solveWorld{owner: id(), deploy: id(), version: id(), variant: exerciseModel.Variant{ID: id(), Topology: exerciseModel.Topology{Devices: devices}}}
	theory := exerciseModel.Task{ID: id(), Name: "Read", Kind: exerciseModel.TaskKindTheory, Content: []exerciseModel.ContentBlock{{Type: exerciseModel.ContentText, Doc: documentOf(paragraph(textNode("What a port is.")))}}}
	one := task("one", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeOne, Options: []exerciseModel.AnswerOption{{ID: id(), Text: "red"}, {ID: id(), Text: "green", Correct: true}, {ID: id(), Text: "blue"}}})
	one.WithPrevious = true
	w.variant.Tasks = []exerciseModel.Task{
		theory, one,
		task("many", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeMany, Options: []exerciseModel.AnswerOption{{ID: id(), Text: "a", Correct: true}, {ID: id(), Text: "b"}, {ID: id(), Text: "c", Correct: true}}}),
		task("match", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeMatch, Pairs: []exerciseModel.AnswerPair{{LeftID: id(), Left: "22", RightID: id(), Right: "ssh"}, {LeftID: id(), Left: "80", RightID: id(), Right: "http"}}}),
		task("text", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeText, Accept: []string{"root"}, IgnoreCase: true}),
		task("flag", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeFlag, Values: []string{"ICE{right}"}}),
	}
	var flags []exerciseModel.DeployFlag
	for _, task := range w.variant.Tasks[1:] {
		flag := exerciseModel.NewDeployFlag(task, "")
		if task.Check.Answer.Pinned() {
			flag.Flag = task.Check.Answer.Values[0]
		} else {
			key, err := eventChallengeModel.AnswerKeyFor(task)
			require.NoError(t, err)
			shown, err := json.Marshal(eventChallengeModel.SnapshotAnswerFor(task))
			require.NoError(t, err)
			flag.Type, flag.Key, flag.Answer = task.Check.Answer.Type, key, shown
		}
		flags = append(flags, flag)
	}
	stored, err := json.Marshal(flags)
	require.NoError(t, err)
	variants, err := json.Marshal([]exerciseModel.Variant{w.variant})
	require.NoError(t, err)
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	q.EXPECT().GetOwnedExerciseTestDeploy(gomock.Any(), gomock.Any()).Return(postgres.ExerciseTestDeployment{ID: w.deploy, CreatedBy: w.owner, VersionID: w.version, VariantID: w.variant.ID, ExpiresAt: time.Now().Add(time.Hour), Flags: stored}, nil).AnyTimes()
	q.EXPECT().GetExerciseVersionByID(gomock.Any(), w.version).Return(postgres.ExerciseVersion{ID: w.version, Variants: variants}, nil).AnyTimes()
	q.EXPECT().MarkExerciseTestDeploySolved(gomock.Any(), gomock.Any()).Return(postgres.ExerciseTestDeployment{}, nil).AnyTimes()
	w.uc = exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q, Infra: &fakeInfra{}})
	return w
}

// itemMarks reads back how the text numbers the items.
func itemMarks(text string) map[string]string {
	out := map[string]string{}
	for _, line := range strings.Split(text, "\n") {
		if mark, item, ok := strings.Cut(line, ". "); ok {
			out[item] = mark
		}
	}
	return out
}

func TestJudgeSolveAnswer_EveryKindIsJudgedAsTheTextAsksForIt(t *testing.T) {
	w := newSolveWorld(t)
	plan, err := w.uc.SolvePlanOf(context.Background(), w.version, w.variant.ID)
	require.NoError(t, err)
	require.Len(t, plan.Tasks, 5, "a theory task is not solved")
	require.Zero(t, plan.Number, "the only variant has no number")
	brief := func(i int) (string, map[string]string) {
		b, briefErr := w.uc.SolveBriefOf(context.Background(), w.owner, w.deploy, plan.Tasks[i].ID)
		require.NoError(t, briefErr)
		require.False(t, b.Joins)
		return b.Text, itemMarks(b.Text)
	}
	judge := func(i int, value string, want exercise.SolveJudgement) {
		t.Helper()
		got, judgeErr := w.uc.JudgeSolveAnswer(context.Background(), w.owner, w.deploy, plan.Tasks[i].ID, value)
		require.NoError(t, judgeErr)
		require.Equal(t, want, got, "%s: %q", plan.Tasks[i].Name, value)
	}
	text, one := brief(0)
	require.Contains(t, text, "What a port is.", "the theory of the step is read with the question")
	judge(0, one["green"], exercise.SolveAccepted)
	judge(0, one["red"], exercise.SolveRejected)
	for _, wrong := range []string{"", "9", "green", one["green"] + "," + one["red"]} {
		judge(0, wrong, exercise.SolveRejected)
	}
	_, many := brief(1)
	judge(1, many["c"]+", "+many["a"], exercise.SolveAccepted)
	judge(1, many["a"], exercise.SolveRejected)
	_, match := brief(2)
	judge(2, match["22"]+"="+match["ssh"]+", "+match["80"]+"="+match["http"], exercise.SolveAccepted)
	judge(2, match["22"]+"="+match["http"]+", "+match["80"]+"="+match["ssh"], exercise.SolveRejected)
	judge(2, match["22"]+"="+match["ssh"], exercise.SolveRejected)
	judge(3, " ROOT ", exercise.SolveAccepted)
	judge(4, "ICE{right}", exercise.SolveAccepted)
	judge(4, "ICE{wrong}", exercise.SolveRejected)
	judge(4, strings.Repeat("x", 100_000), exercise.SolveRejected)
	got, err := w.uc.JudgeSolveAnswer(context.Background(), w.owner, w.deploy, uuid.Must(uuid.NewV4()), "x")
	require.NoError(t, err)
	require.Equal(t, exercise.SolveUnknown, got, "a task that has nothing to compare with says nothing")
}

func TestSolvePlan_ATaskThatOnlyTheWebAccessReaches(t *testing.T) {
	link := exerciseModel.Placeholder{Key: "site", Kind: exerciseModel.PlaceholderExternalLink, DeviceName: "web"}
	net := exerciseModel.Placeholder{Key: "net", Kind: exerciseModel.PlaceholderGatewaySubnet, Gateway: "vpn"}
	web, vpn := exerciseModel.Device{Name: "web"}, exerciseModel.Device{Name: "vpn", Type: exerciseModel.DeviceTypeVPNGateway}
	for name, c := range map[string]struct {
		devices []exerciseModel.Device
		uses    []exerciseModel.Placeholder
		want    bool
	}{
		"a link beside a network":      {[]exerciseModel.Device{web, vpn}, []exerciseModel.Placeholder{link, net}, false},
		"a link alone":                 {[]exerciseModel.Device{web, vpn}, []exerciseModel.Placeholder{link}, true},
		"a lab without a VPN entry":    {[]exerciseModel.Device{web}, nil, true},
		"no lab at all":                {nil, nil, false},
		"a network and nothing beside": {[]exerciseModel.Device{web, vpn}, nil, false},
	} {
		w := newSolveWorld(t, c.devices...)
		variant := w.variant
		variant.Tasks = append([]exerciseModel.Task{}, variant.Tasks...)
		variant.Tasks[5].Placeholders = c.uses
		raw, err := json.Marshal([]exerciseModel.Variant{variant})
		require.NoError(t, err)
		version := uuid.Must(uuid.NewV4())
		q := postgresMocks.NewMockQuerier(gomock.NewController(t))
		q.EXPECT().GetExerciseVersionByID(gomock.Any(), version).Return(postgres.ExerciseVersion{ID: version, Variants: raw}, nil).AnyTimes()
		uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q})
		plan, err := uc.SolvePlanOf(context.Background(), version, variant.ID)
		require.NoError(t, err)
		require.Equal(t, c.want, plan.Tasks[4].WebOnly, name)
	}
}

func TestPrivateNetworksOnly(t *testing.T) {
	for allowed, want := range map[string]bool{
		"10.0.0.0/8":                  true,
		"172.16.0.0/12":               true,
		"192.168.0.0/16":              true,
		"10.8.3.0/24, 192.168.0.0/24": true,
		"172.31.255.0/24":             true,
		"10.8.3.7/24":                 true,
		"10.8.3.7/32":                 true,
		"172.16.0.0/8":                false, // starts private, takes in public addresses
		"192.168.0.0/8":               false,
		"172.16.0.0/11":               false,
		"192.168.0.0/15":              false,
		"10.0.0.0/7":                  false,
		"172.32.0.0/16":               false,
		"0.0.0.0/0":                   false,
		"8.8.8.0/24":                  false,
		"::/0":                        false,
		"fd00::/64":                   false,
		"::ffff:10.0.0.0/104":         false,
		"10.8.3.0/24, 192.168.0.0/8":  false,
		"10.8.3.0/24, fd00::/64":      false,
		"":                            false,
	} {
		require.Equal(t, want, exercise.PrivateNetworksOnly("[Peer]\nAllowedIPs = "+allowed+"\n"), allowed)
	}
	require.False(t, exercise.PrivateNetworksOnly(""))
	require.False(t, exercise.PrivateNetworksOnly("[Peer]\n"), "no network named")
	require.False(t, exercise.PrivateNetworksOnly("[Peer]\nAllowedIPs = 10.8.3.0/24\nAllowedIPs = 0.0.0.0/0\n"), "every line counts")
}
