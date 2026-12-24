package coverModel

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type oneKey byte

func (k oneKey) DeriveKeys(string) [][32]byte { return [][32]byte{{byte(k)}} }

func TestChooseOrderOfSources(t *testing.T) {
	// A tag leads over the title, the title over the description.
	got := Choose("s", "SQL у каталозі", []string{"ssh"}, "Дослідіть прошивку датчика.")
	require.Equal(t, []string{"terminal", "key"}, got[:2])
	assert.Contains(t, []string{"database", "browser"}, got[2])
	assert.Equal(t, []string{"database", "browser"}, Choose("s", "SQL у каталозі", nil, "прошивка")[:2])
	assert.Equal(t, []string{"chip", "disk"}, Choose("s", "Маяк", nil, "Дослідіть прошивку датчика.")[:2])
}

func TestChooseNarrowTagTakesTheMainPlace(t *testing.T) {
	got := Choose("s", "", []string{"linux", "docker"}, "")
	assert.Equal(t, "container", got[0])
}

func TestChooseNothingKnown(t *testing.T) {
	for _, title := range []string{"Нічний гість", "Синій конверт", "Module 7", ""} {
		got := Choose("s", title, []string{"заліковий"}, "")
		assert.NotNil(t, got, title)
		assert.Empty(t, got, title)
	}
}

func TestChooseBounds(t *testing.T) {
	every := make([]string, 0, len(topics))
	for _, topic := range topics {
		every = append(every, topic.Tag)
	}
	for _, seed := range []string{"a", "b", "c", "d"} {
		got := Choose(seed, "Docker", every, "")
		assert.Len(t, got, MaxObjects)
		assert.Equal(t, got, Choose(seed, "Docker", every, ""))
		for _, tag := range every {
			one := Choose(seed, "", []string{tag}, "")
			assert.GreaterOrEqual(t, len(one), 2, tag)
			assert.LessOrEqual(t, len(one), MaxObjects, tag)
		}
	}
}

func TestWordsMatchWholeStarts(t *testing.T) {
	assert.Empty(t, Choose("s", "Barrel arapaima", nil, ""), "a word inside another one says nothing")
	assert.NotEmpty(t, Choose("s", "Що таке AD?", nil, ""))
	assert.NotEmpty(t, Choose("s", "ssh", nil, ""))
}

func TestTopicsAreWellFormed(t *testing.T) {
	seen := map[string]bool{}
	for _, topic := range topics {
		assert.False(t, seen[topic.Tag], topic.Tag)
		seen[topic.Tag] = true
		assert.NotEmpty(t, topic.Parts, topic.Tag)
		assert.NotEmpty(t, topic.Search, topic.Tag)
	}
	for tag := range wide {
		assert.True(t, seen[tag], tag)
	}
}

func TestMakerSeedFollowsTheModule(t *testing.T) {
	maker, module := NewMaker(oneKey(1)), uuid.Must(uuid.NewV7())
	first := maker.Make(module, "Нічний гість", []string{"ssh"}, "")
	renamed := maker.Make(module, "Інша назва", []string{"ssh"}, "")
	assert.Equal(t, first, renamed)
	assert.Len(t, first.Seed, 16)
	assert.NotEqual(t, first.Seed, maker.Make(uuid.Must(uuid.NewV7()), "", nil, "").Seed)
	assert.NotEqual(t, first.Seed, NewMaker(oneKey(2)).Make(module, "", nil, "").Seed)
	var none *Maker
	assert.Nil(t, none.Make(module, "", nil, ""))
}

func TestKnownTags(t *testing.T) {
	assert.Contains(t, KnownTags("мереж"), "network")
	assert.Contains(t, KnownTags("Container"), "docker")
	assert.Contains(t, KnownTags("kube"), "kubernetes")
	assert.Contains(t, KnownTags("прошив"), "firmware")
	assert.Contains(t, KnownTags("wireshark"), "pcap")
	assert.Len(t, KnownTags(""), len(topics))
	assert.Empty(t, KnownTags("qqqq"))
}
