package postgres_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/golang-migrate/migrate/v4"
	migratepgx "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/broadcastRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	broadcastModel "github.com/cybericebox/platform/backend/internal/model/notification/broadcast"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// oldPicture stores a file that is past the grace of the media cleanup.
func oldPicture(t *testing.T, db *testhelpers.TestDB, hash string) uuid.UUID {
	t.Helper()
	row, err := db.Queries.CreateFile(context.Background(), postgres.CreateFileParams{
		ID: uuid.Must(uuid.NewV7()), Name: "p.png", ContentType: "image/png", SizeBytes: 3, ContentHash: hash,
		CreatedAt: time.Now().Add(-48 * time.Hour),
	})
	require.NoError(t, err)
	return row.ID
}

func survivesCleanup(t *testing.T, db *testhelpers.TestDB, id uuid.UUID) bool {
	t.Helper()
	_, err := db.Queries.DeleteUnreferencedFiles(context.Background(), time.Now().Add(-24*time.Hour))
	require.NoError(t, err)
	_, err = db.Queries.GetFileByID(context.Background(), id)
	return err == nil
}

func TestBroadcastPictures_SurviveTheMediaCleanup(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	templates := broadcastRepo.NewTemplates(db.Queries)
	actor := mustSeedUser(t, db, "bp-author@test.test")

	first, second := oldPicture(t, db, "first"), oldPicture(t, db, "second")
	id := uuid.Must(uuid.NewV7())
	require.NoError(t, templates.CreateTemplate(ctx, id, nil, actor, btInput("Pictures"), first))
	require.True(t, survivesCleanup(t, db, first), "a saved template keeps its picture")

	// The new body uses another picture: the old one goes, the new one stays.
	second = oldPicture(t, db, "second-again")
	require.NoError(t, templates.UpdateTemplate(ctx, id, nil, actor, btInput("Pictures"), second))
	require.False(t, survivesCleanup(t, db, first))
	require.True(t, survivesCleanup(t, db, second))

	// A sent broadcast holds its copy after the template is deleted.
	sent := broadcastModel.Broadcast{
		ID: uuid.Must(uuid.NewV7()), CreatedBy: &actor, Content: btInput("Sent").Content, Status: broadcastModel.StatusSending,
	}
	require.NoError(t, broadcastRepo.New(db.Queries).Create(ctx, sent, second))
	require.NoError(t, templates.DeleteTemplate(ctx, id, nil))
	require.True(t, survivesCleanup(t, db, second), "the sent copy keeps its picture")

	lone := oldPicture(t, db, "lone")
	other := uuid.Must(uuid.NewV7())
	require.NoError(t, templates.CreateTemplate(ctx, other, nil, actor, btInput("Lone"), lone))
	// A delete in the wrong scope releases nothing.
	event := mustSeedEventForParticipants(t, db, "bpevent").ID
	require.Error(t, templates.DeleteTemplate(ctx, other, &event))
	require.True(t, survivesCleanup(t, db, lone))
	require.NoError(t, templates.DeleteTemplate(ctx, other, nil))
	require.False(t, survivesCleanup(t, db, lone), "after the template is deleted the picture goes")
}

// Migration 0320 gives the rows stored before it the references of their pictures.
func TestBroadcastPictureReferencesMigrationBackfills(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	sqlDB := stdlib.OpenDBFromPool(db.Pool)
	defer func() { _ = sqlDB.Close() }()
	driver, err := migratepgx.WithInstance(sqlDB, &migratepgx.Config{})
	require.NoError(t, err)
	m, err := migrate.NewWithDatabaseInstance("file://migrations", "postgres", driver)
	require.NoError(t, err)
	defer func() { _, _ = m.Close() }()
	require.NoError(t, m.Migrate(319))

	saved, sent := oldPicture(t, db, "saved"), oldPicture(t, db, "sent")
	body := func(id uuid.UUID) string {
		b, err := json.Marshal([]map[string]string{
			{"type": "image", "file_id": id.String()},
			{"type": "image", "file_id": uuid.Must(uuid.NewV7()).String()}, // no such file
			{"type": "image", "file_id": "not-a-file"},
		})
		require.NoError(t, err)
		return string(b)
	}
	_, err = db.Pool.Exec(ctx, `INSERT INTO notification_broadcast_templates (id, name, channels, email_body)
		VALUES ($1, 'Old', '{email}', $2)`, uuid.Must(uuid.NewV7()), body(saved))
	require.NoError(t, err)
	_, err = db.Pool.Exec(ctx, `INSERT INTO notification_broadcasts (id, channels, email_body, audience)
		VALUES ($1, '{email}', $2, '{}')`, uuid.Must(uuid.NewV7()), body(sent))
	require.NoError(t, err)

	require.NoError(t, m.Steps(1))
	require.True(t, survivesCleanup(t, db, saved))
	require.True(t, survivesCleanup(t, db, sent))
}
