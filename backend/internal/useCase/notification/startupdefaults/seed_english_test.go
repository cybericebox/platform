package startupdefaults

import (
	"context"
	"testing"

	"github.com/cybericebox/platform/backend/internal/model/notification/inappdefaults"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// Every published platform in-app template with a default, a migrated one too, gets its English text at start;
// a template somebody rewrote gets none.
func TestSeedFillsInAppEnglish(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	if _, err := db.Pool.Exec(ctx, `UPDATE notification_in_app_templates SET title = 'My title' WHERE notification_type = 'flag_accepted'`); err != nil {
		t.Fatal(err)
	}
	if err := Seed(ctx, db.Queries); err != nil {
		t.Fatal(err)
	}
	for _, tpl := range inappdefaults.All(inappdefaults.EN) {
		var titleEn, bodyEn string
		var n int
		if err := db.Pool.QueryRow(ctx, `SELECT count(*), COALESCE(max(title_en), ''), COALESCE(max(body_en), '') FROM notification_in_app_templates
			WHERE notification_type = $1 AND scope_event_id IS NULL AND status = 'published'`, tpl.Type).Scan(&n, &titleEn, &bodyEn); err != nil {
			t.Fatal(err)
		}
		if n == 0 {
			continue
		}
		want := [2]string{tpl.Title, tpl.Body}
		if tpl.Type == "flag_accepted" {
			want = [2]string{}
		}
		if ([2]string{titleEn, bodyEn}) != want {
			t.Errorf("%s: English = %q / %q, want %q", tpl.Type, titleEn, bodyEn, want)
		}
	}
}
