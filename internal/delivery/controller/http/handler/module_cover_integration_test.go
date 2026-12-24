package handler

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

type moduleCover struct {
	Objects []string
	Seed    string
}

// A catalog module carries its cover on the card, in the list and on a version, chosen from what the reader is shown.
func TestCatalogModuleCover(t *testing.T) {
	f := newCatalogEntry(t)
	f.covers = true
	f.exec(`UPDATE exercise_versions SET tags = ARRAY['ssh'] WHERE exercise_id = $1`, f.mine)
	f.exec(`UPDATE exercises SET tags = ARRAY['ssh'] WHERE id = $1`, f.mine)

	var card struct{ Cover *moduleCover }
	f.data(f.author, "/api/exercises/"+f.mine.String(), &card)
	require.NotNil(t, card.Cover)
	require.Equal(t, []string{"terminal", "key"}, card.Cover.Objects[:2])
	require.Len(t, card.Cover.Seed, 16)

	var list struct {
		Items []struct{ Cover *moduleCover }
	}
	f.data(f.author, "/api/exercises?page=1", &list)
	require.Len(t, list.Items, 1)
	require.Equal(t, card.Cover, list.Items[0].Cover)

	var version struct{ Cover *moduleCover }
	f.data(f.author, "/api/exercises/"+f.mine.String()+"/versions/"+f.version.String(), &version)
	require.Equal(t, card.Cover, version.Cover)

	// A new name keeps the arrangement: the seed follows the module.
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `UPDATE exercises SET name = 'Renamed' WHERE id = $1 RETURNING id`, f.mine).Scan(&f.mine))
	var renamed struct{ Cover *moduleCover }
	f.data(f.author, "/api/exercises/"+f.mine.String(), &renamed)
	require.Equal(t, card.Cover.Seed, renamed.Cover.Seed)
}

// The known technology tags are offered to who edits modules, next to the used ones.
func TestExerciseTagsOfferKnownOnesToEditors(t *testing.T) {
	tags := func(f *catalogEntry, role string) map[string]int64 {
		who := f.person(role+"@entry.test", "Given")
		f.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, $3)`, f.mine, who, role)
		var items []struct {
			Tag   string
			Count int64
		}
		f.data(who, "/api/exercises/tags?prefix=%D0%BA%D0%BE%D0%BD%D1%82%D0%B5%D0%B9%D0%BD", &items)
		out := map[string]int64{}
		for _, item := range items {
			out[item.Tag] = item.Count
		}
		return out
	}
	require.Empty(t, tags(newCatalogEntry(t), "catalog_reader"))

	offered := tags(newCatalogEntry(t), "catalog_editor")
	require.Contains(t, offered, "docker")
	require.Contains(t, offered, "kubernetes")
	require.Zero(t, offered["docker"])
}
