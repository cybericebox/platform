package guard

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

func TestComparisonReportsOnlyARefusal(t *testing.T) {
	_, g, _ := setup(onAll(rights.ModuleList))
	var seen []Disagreement
	g.CompareTo(func(d Disagreement) { seen = append(seen, d) })
	ctx := With(context.Background(), g.Person(somebody, ViaSite, nil))
	target := func(context.Context) (rights.Object, string, error) { return rights.All(), "platform", nil }

	require.True(t, Comparing(ctx))
	Observe(ctx, "Fine", []rights.Right{rights.ModuleDelete, rights.ModuleList}, target)
	require.Empty(t, seen, "one of the rights is enough")
	Observe(ctx, "Refused", []rights.Right{rights.ModuleDelete}, target)
	require.Len(t, seen, 1)
	require.Equal(t, "Refused", seen[0].Operation)
	require.Equal(t, somebody, seen[0].UserID)
}

func TestWithoutTheComparisonNothingIsAsked(t *testing.T) {
	s, g, _ := setup(rights.Grants{})
	ctx := With(context.Background(), g.Person(somebody, ViaSite, nil))
	require.False(t, Comparing(ctx))
	Observe(ctx, "Off", []rights.Right{rights.ModuleDelete}, func(context.Context) (rights.Object, string, error) {
		t.Fatal("the object is not looked up")
		return rights.All(), "", nil
	})
	require.Equal(t, 0, s.states+s.loads)
}
