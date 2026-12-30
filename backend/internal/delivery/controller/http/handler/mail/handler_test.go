package mail

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	mailModel "github.com/cybericebox/platform/backend/internal/model/mail"
	notificationModel "github.com/cybericebox/platform/backend/internal/model/notification"
	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	mailUseCase "github.com/cybericebox/platform/backend/internal/useCase/mail"
)

type passThrough struct{}

func (passThrough) RequirePermission(rbac.Permission) gin.HandlerFunc {
	return func(ctx *gin.Context) { ctx.Next() }
}

type fakeUseCase struct {
	testInput    *mailModel.SMTPInput
	testCalled   bool
	journalEvent uuid.UUID
	journalF     dispatchModel.ListDispatchesFilter
	manageDenied bool
	identity     mailModel.Identity
	sendingDom   string
	footer       json.RawMessage
	provider     mailModel.ProviderInput
	providerID   uuid.UUID
	enabled      bool
	order        []uuid.UUID
	testID       *uuid.UUID
	settings     mailUseCase.EventSettingsView
	journalRows  []dispatchModel.DispatchDetail
	facetField   string
	resendIDs    []uuid.UUID
	resendActor  uuid.UUID
	// viewer: a read-only event moderator (RequireManageEvent answers like the real access check).
	viewer bool
}

func (f *fakeUseCase) GetPlatformMailSettings(context.Context) (mailUseCase.PlatformSettingsView, error) {
	return mailUseCase.PlatformSettingsView{}, nil
}
func (f *fakeUseCase) UpdatePlatformIdentity(_ context.Context, in mailModel.Identity, sendingDomain string, _ uuid.UUID) (mailUseCase.PlatformSettingsView, error) {
	f.identity, f.sendingDom = in, sendingDomain
	return mailUseCase.PlatformSettingsView{}, nil
}
func (f *fakeUseCase) UpdatePlatformFooter(_ context.Context, content json.RawMessage, _ uuid.UUID) (mailUseCase.PlatformSettingsView, error) {
	f.footer = content
	return mailUseCase.PlatformSettingsView{}, nil
}
func (f *fakeUseCase) PreviewPlatformFooter(_ context.Context, content json.RawMessage) (mailUseCase.FooterPreview, error) {
	f.footer = content
	return mailUseCase.FooterPreview{HTML: "<div>preview</div>", Text: "preview"}, nil
}
func (f *fakeUseCase) CreatePlatformProvider(_ context.Context, in mailModel.ProviderInput, _ uuid.UUID) (mailUseCase.PlatformSettingsView, error) {
	f.provider = in
	return mailUseCase.PlatformSettingsView{}, nil
}
func (f *fakeUseCase) UpdatePlatformProvider(_ context.Context, id uuid.UUID, in mailModel.ProviderInput, _ uuid.UUID) (mailUseCase.PlatformSettingsView, error) {
	f.providerID, f.provider = id, in
	return mailUseCase.PlatformSettingsView{}, nil
}
func (f *fakeUseCase) SetPlatformProviderEnabled(_ context.Context, id uuid.UUID, enabled bool, _ uuid.UUID) (mailUseCase.PlatformSettingsView, error) {
	f.providerID, f.enabled = id, enabled
	return mailUseCase.PlatformSettingsView{}, nil
}
func (f *fakeUseCase) DeletePlatformProvider(_ context.Context, id uuid.UUID) (mailUseCase.PlatformSettingsView, error) {
	f.providerID = id
	return mailUseCase.PlatformSettingsView{}, nil
}
func (f *fakeUseCase) ReorderPlatformProviders(_ context.Context, ids []uuid.UUID) (mailUseCase.PlatformSettingsView, error) {
	f.order = ids
	return mailUseCase.PlatformSettingsView{}, nil
}
func (f *fakeUseCase) TestPlatformProvider(_ context.Context, id *uuid.UUID, in *mailModel.SMTPInput, _ uuid.UUID) (mailUseCase.TestResult, error) {
	f.testCalled, f.testInput, f.testID = true, in, id
	return mailUseCase.TestResult{Sent: true, Recipient: "me@example.org"}, nil
}
func (f *fakeUseCase) GetEventMailSettings(context.Context, uuid.UUID) (mailUseCase.EventSettingsView, error) {
	return f.settings, nil
}
func (f *fakeUseCase) UpdateEventIdentity(_ context.Context, _ uuid.UUID, in mailModel.Identity, _ uuid.UUID) (mailUseCase.EventSettingsView, error) {
	f.identity = in
	return mailUseCase.EventSettingsView{}, nil
}
func (f *fakeUseCase) UpdateEventSMTP(context.Context, uuid.UUID, mailModel.SMTPInput, uuid.UUID) (mailUseCase.EventSettingsView, error) {
	return mailUseCase.EventSettingsView{}, nil
}
func (f *fakeUseCase) DeleteEventSMTP(context.Context, uuid.UUID) (mailUseCase.EventSettingsView, error) {
	return mailUseCase.EventSettingsView{}, nil
}
func (f *fakeUseCase) TestEventSMTP(context.Context, uuid.UUID, *mailModel.SMTPInput, uuid.UUID) (mailUseCase.TestResult, error) {
	return mailUseCase.TestResult{}, nil
}
func (f *fakeUseCase) ListEventMailJournal(_ context.Context, eventID uuid.UUID, filter dispatchModel.ListDispatchesFilter) ([]dispatchModel.DispatchDetail, int64, error) {
	f.journalEvent, f.journalF = eventID, filter
	return f.journalRows, int64(len(f.journalRows)), nil
}
func (f *fakeUseCase) EventMailJournalFacets(_ context.Context, eventID uuid.UUID, field string, filter dispatchModel.ListDispatchesFilter) (map[string]int64, error) {
	if field == "event" {
		return nil, mailUseCase.ErrUnknownFacetField
	}
	f.journalEvent, f.facetField, f.journalF = eventID, field, filter
	return map[string]int64{"error": 2}, nil
}
func (f *fakeUseCase) ResendEventMail(_ context.Context, eventID, actorID uuid.UUID, ids []uuid.UUID) []mailUseCase.EventResendResult {
	f.journalEvent, f.resendActor, f.resendIDs = eventID, actorID, ids
	out := []mailUseCase.EventResendResult{}
	for i, id := range ids {
		result := mailUseCase.EventResendResult{DispatchID: id}
		if i > 0 {
			result.Err = notificationModel.ErrDispatchNotFound.Err()
		}
		out = append(out, result)
	}
	return out
}
func (f *fakeUseCase) RequireManageEvent(context.Context, uuid.UUID, uuid.UUID) error {
	if f.manageDenied {
		return authModel.ErrInsufficientPermission.Err()
	}
	if f.viewer {
		return eventManagerModel.ErrEventManagementForbidden.Err()
	}
	return nil
}
func (f *fakeUseCase) RequireReadEvent(context.Context, uuid.UUID, uuid.UUID) error { return nil }

func serve(uc *fakeUseCase, method, path, body string) *httptest.ResponseRecorder {
	return serveAs(uc, rbac.RoleUser, method, path, body)
}

func serveAs(uc *fakeUseCase, role rbac.Role, method, path, body string) *httptest.ResponseRecorder {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(response.WithErrorHandler, func(c *gin.Context) {
		reqCtx := rbac.ContextWithCurrentUserSession(c.Request.Context(), rbac.Claims{UserID: uuid.Must(uuid.NewV7()), Role: role})
		c.Request = c.Request.WithContext(rights.WithChecker(reqCtx, rights.NewChecker(mailRights{full: !uc.viewer && !uc.manageDenied}, rights.FactorsOff, nil)))
	})
	NewMailAPIHandler(uc, passThrough{}).Init(router.Group("/api"))
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	return w
}

func TestTestProvider_EmptyBodyTestsTheTransportInUse(t *testing.T) {
	uc := &fakeUseCase{}
	w := serve(uc, http.MethodPost, "/api/mail/settings/providers/test", "")
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.True(t, uc.testCalled)
	require.Nil(t, uc.testInput)
	require.Nil(t, uc.testID)

	w = serve(uc, http.MethodPost, "/api/mail/settings/providers/test", `{"Host":"smtp.example.com","Port":465,"TLSMode":"tls"}`)
	require.Equal(t, http.StatusOK, w.Code)
	require.NotNil(t, uc.testInput)
	require.Equal(t, mailModel.TLSImplicit, uc.testInput.TLSMode)
}

func TestTestProvider_FormWithIDReusesTheStoredPassword(t *testing.T) {
	uc := &fakeUseCase{}
	id := uuid.Must(uuid.NewV7())
	w := serve(uc, http.MethodPost, "/api/mail/settings/providers/test", `{"ID":"`+id.String()+`","Host":"h.example","Port":587}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.NotNil(t, uc.testID)
	require.Equal(t, id, *uc.testID)
	require.NotNil(t, uc.testInput)

	w = serve(uc, http.MethodPost, "/api/mail/settings/providers/"+id.String()+"/test", "")
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, id, *uc.testID)
	require.Nil(t, uc.testInput, "a stored provider is tested as saved")
}

func TestProviderRequest_MapsAllFields(t *testing.T) {
	uc := &fakeUseCase{}
	w := serve(uc, http.MethodPost, "/api/mail/settings/providers", `{
		"Name":"Brevo","Host":"smtp-relay.brevo.com","Port":587,"TLSMode":"starttls","Username":"u","Password":"p",
		"DailyQuota":300,"MaxPerSecond":2.5,"Enabled":false,
		"Sender":{"Name":"CIB","Address":"n@mail.example"},"ReplyTo":{"Name":"Help","Address":"h@example.org"}}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	in := uc.provider
	require.Equal(t, "Brevo", in.Name)
	require.Equal(t, "smtp-relay.brevo.com", in.Host)
	require.Equal(t, "p", in.Password)
	require.NotNil(t, in.DailyQuota)
	require.Equal(t, 300, *in.DailyQuota)
	require.NotNil(t, in.Enabled)
	require.False(t, *in.Enabled)
	require.Equal(t, mailModel.Identity{FromName: "CIB", FromAddress: "n@mail.example", ReplyToName: "Help", ReplyToAddress: "h@example.org"}, in.Identity)

	// Enabled omitted keeps the stored state.
	id := uuid.Must(uuid.NewV7())
	w = serve(uc, http.MethodPut, "/api/mail/settings/providers/"+id.String(), `{"Name":"Brevo","Host":"h","Port":587}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, id, uc.providerID)
	require.Nil(t, uc.provider.Enabled)
}

func TestProviderRoutes_EnableDeleteReorder(t *testing.T) {
	uc := &fakeUseCase{}
	a, b := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())

	w := serve(uc, http.MethodPatch, "/api/mail/settings/providers/"+a.String()+"/enabled", `{"Enabled":true}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, a, uc.providerID)
	require.True(t, uc.enabled)

	w = serve(uc, http.MethodDelete, "/api/mail/settings/providers/"+b.String(), "")
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, b, uc.providerID)

	w = serve(uc, http.MethodPut, "/api/mail/settings/providers/order", `{"IDs":["`+b.String()+`","`+a.String()+`"]}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, []uuid.UUID{b, a}, uc.order)

	w = serve(uc, http.MethodPut, "/api/mail/settings/providers/order", `{"IDs":["nope"]}`)
	require.Equal(t, http.StatusBadRequest, w.Code)
	w = serve(uc, http.MethodDelete, "/api/mail/settings/providers/not-a-uuid", "")
	require.Equal(t, http.StatusBadRequest, w.Code)
}

func TestEventJournal_ForcesEventAndKeepsFilters(t *testing.T) {
	uc := &fakeUseCase{}
	eventID := uuid.Must(uuid.NewV7())
	w := serve(uc, http.MethodGet, "/api/events/"+eventID.String()+"/manage/mail/journal?channel=email&result=error&transport=event", "")
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, eventID, uc.journalEvent)
	require.Equal(t, []string{"email"}, uc.journalF.Channels)
	require.Equal(t, []string{"error"}, uc.journalF.Results)
	require.Equal(t, []string{"event"}, uc.journalF.Transports)

	w = serve(uc, http.MethodGet, "/api/events/"+eventID.String()+"/manage/mail/journal?channel=email&channel=in_app&result=error&result=done", "")
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, []string{"email", "in_app"}, uc.journalF.Channels)
	require.Equal(t, []string{"error", "done"}, uc.journalF.Results)
}

func TestEventJournal_PageNumberMode(t *testing.T) {
	uc := &fakeUseCase{}
	eventID := uuid.Must(uuid.NewV7())
	base := "/api/events/" + eventID.String() + "/manage/mail/journal?"

	w := serve(uc, http.MethodGet, base+"page=3&pageSize=20&sortBy=recipient&sortDir=asc&recipient=olena&type=smtp_test", "")
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, eventID, uc.journalEvent)
	require.Equal(t, int32(20), uc.journalF.Limit)
	require.Equal(t, int32(40), uc.journalF.Offset)
	require.Equal(t, "recipient", uc.journalF.SortBy)
	require.Equal(t, "olena", uc.journalF.Recipient)
	require.Equal(t, []string{"smtp_test"}, uc.journalF.Types)

	for _, query := range []string{"page=1&sortBy=attempts", "page=1&sortDir=up", "page=1&pageSize=100000"} {
		w = serve(uc, http.MethodGet, base+query, "")
		require.Equal(t, http.StatusBadRequest, w.Code, query)
	}

	// Without the right to personal data the recipient cannot be searched or ordered by.
	uc = &fakeUseCase{viewer: true}
	w = serve(uc, http.MethodGet, base+"page=1&sortBy=recipient&recipient=olena", "")
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Empty(t, uc.journalF.SortBy)
	require.Empty(t, uc.journalF.Recipient)
}

// The old cursor modes are gone: a request without a page is the first page, and a reader without the right to personal
// data cannot search by the recipient however the request is written.
func TestEventJournal_NoCursorModeSearchesTheHiddenAddress(t *testing.T) {
	eventID := uuid.Must(uuid.NewV7())
	base := "/api/events/" + eventID.String() + "/manage/mail/journal?"
	for _, query := range []string{"recipient=olena", "recipient=olena&limit=10", "recipient=olena&sortBy=recipient", "recipient=olena&cursor=" + uuid.Must(uuid.NewV7()).String()} {
		uc := &fakeUseCase{viewer: true}
		w := serve(uc, http.MethodGet, base+query, "")
		require.Equal(t, http.StatusOK, w.Code, w.Body.String())
		require.Empty(t, uc.journalF.Recipient, query)
		require.Empty(t, uc.journalF.SortBy, query)
		require.Empty(t, uc.journalF.Cursor, query)
	}
}

func TestEventJournalFacets_ForcedEventAndNoSearchOfHiddenAddresses(t *testing.T) {
	eventID := uuid.Must(uuid.NewV7())
	base := "/api/events/" + eventID.String() + "/manage/mail/journal/facets?"
	uc := &fakeUseCase{viewer: true}
	w := serve(uc, http.MethodGet, base+"field=result&recipient=olena&channel=email", "")
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, eventID, uc.journalEvent)
	require.Equal(t, "result", uc.facetField)
	require.Empty(t, uc.journalF.Recipient)
	require.Equal(t, []string{"email"}, uc.journalF.Channels)
	require.Contains(t, w.Body.String(), `"error":2`)

	require.Equal(t, http.StatusBadRequest, serve(&fakeUseCase{}, http.MethodGet, base+"field=event", "").Code)
}

func TestEventJournalResend_AnswersPerDispatch(t *testing.T) {
	eventID, a, b := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	path := "/api/events/" + eventID.String() + "/manage/mail/journal/resend"
	uc := &fakeUseCase{}
	w := serve(uc, http.MethodPost, path, `{"DispatchIDs":["`+a.String()+`","`+b.String()+`"]}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, eventID, uc.journalEvent)
	require.NotEqual(t, uuid.Nil, uc.resendActor)
	require.Equal(t, []uuid.UUID{a, b}, uc.resendIDs)
	require.Contains(t, w.Body.String(), `"Ok":true`)
	require.Contains(t, w.Body.String(), `"Ok":false`)

	for _, body := range []string{`{}`, `{"DispatchIDs":[]}`, `{"DispatchIDs":["x"]}`, `{"DispatchIDs":[` + strings.Repeat(`"`+a.String()+`",`, 50) + `"` + a.String() + `"]}`} {
		uc = &fakeUseCase{}
		require.Equal(t, http.StatusBadRequest, serve(uc, http.MethodPost, path, body).Code, body)
		require.Nil(t, uc.resendIDs)
	}
}

func TestIdentity_PlatformAndEventMapBothParties(t *testing.T) {
	body := `{"Sender":{"Name":"Org","Address":"o@x.io"},"ReplyTo":{"Name":"Help","Address":"h@x.io"}}`
	want := mailModel.Identity{FromName: "Org", FromAddress: "o@x.io", ReplyToName: "Help", ReplyToAddress: "h@x.io"}

	uc := &fakeUseCase{}
	require.Equal(t, http.StatusOK, serve(uc, http.MethodPut, "/api/mail/settings/identity", body).Code)
	require.Equal(t, want, uc.identity)

	uc = &fakeUseCase{}
	path := "/api/events/" + uuid.Must(uuid.NewV7()).String() + "/manage/mail/identity"
	require.Equal(t, http.StatusOK, serve(uc, http.MethodPut, path, body).Code)
	require.Equal(t, want, uc.identity)
}

func TestPlatformIdentity_PassesTheSendingDomain(t *testing.T) {
	uc := &fakeUseCase{}
	body := `{"Sender":{"Name":"","Address":""},"ReplyTo":{"Name":"","Address":""},"SendingDomain":"mail.cybericebox.com"}`
	require.Equal(t, http.StatusOK, serve(uc, http.MethodPut, "/api/mail/settings/identity", body).Code)
	require.Equal(t, "mail.cybericebox.com", uc.sendingDom)

	uc = &fakeUseCase{}
	path := "/api/events/" + uuid.Must(uuid.NewV7()).String() + "/manage/mail/identity"
	require.Equal(t, http.StatusOK, serve(uc, http.MethodPut, path, body).Code)
	require.Empty(t, uc.sendingDom, "an Event has no sending domain of its own")
}

func TestPlatformFooter_SaveAndPreviewPassTheDocument(t *testing.T) {
	doc := `{"root":{"type":"root","children":[]}}`
	uc := &fakeUseCase{}
	require.Equal(t, http.StatusOK, serve(uc, http.MethodPut, "/api/mail/settings/footer", `{"Content":`+doc+`}`).Code)
	require.JSONEq(t, doc, string(uc.footer))

	uc = &fakeUseCase{}
	w := serve(uc, http.MethodPost, "/api/mail/settings/footer/preview", `{"Content":`+doc+`}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Contains(t, w.Body.String(), "preview")
	require.JSONEq(t, doc, string(uc.footer))

	uc = &fakeUseCase{}
	require.Equal(t, http.StatusOK, serve(uc, http.MethodPut, "/api/mail/settings/footer", `{"Content":null}`).Code)
	require.Equal(t, "null", string(uc.footer), "null restores the default")
}

// Who sees the participants' addresses and the SMTP username: the owner and write moderators (RequireManageEvent
// passes) and platform staff, admin_viewer included; a read-only moderator gets them masked or hidden.
func TestEventMail_PrivateDataPerRole(t *testing.T) {
	journal := []dispatchModel.DispatchDetail{{
		DispatchInfo: dispatchModel.DispatchInfo{RecipientEmail: "olena@example.com", RecipientName: "Olena"},
		Targets:      []dispatchModel.DispatchTarget{{Channel: "email", Status: "error", Recipient: "olena@example.com", Error: "550 <olena@example.com> unknown"}},
	}}
	settings := mailUseCase.EventSettingsView{SMTP: &mailUseCase.SMTPView{Host: "smtp.uni.edu", Username: "mailer@uni.edu"}}
	cases := []struct {
		name    string
		role    rbac.Role
		viewer  bool
		private bool
	}{
		{"owner or write moderator", rbac.RoleUser, false, true},
		{"read-only moderator", rbac.RoleUser, true, false},
	}
	eventID := uuid.Must(uuid.NewV7())
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			uc := &fakeUseCase{viewer: c.viewer, journalRows: journal, settings: settings}
			w := serveAs(uc, c.role, http.MethodGet, "/api/events/"+eventID.String()+"/manage/mail/journal", "")
			require.Equal(t, http.StatusOK, w.Code, w.Body.String())
			require.Equal(t, c.private, strings.Contains(w.Body.String(), "olena@example.com"), w.Body.String())
			if !c.private {
				require.Contains(t, w.Body.String(), "o***@example.com")
				require.Contains(t, w.Body.String(), "Olena")
			}
			w = serveAs(uc, c.role, http.MethodGet, "/api/events/"+eventID.String()+"/manage/mail", "")
			require.Equal(t, http.StatusOK, w.Code, w.Body.String())
			require.Equal(t, c.private, strings.Contains(w.Body.String(), "mailer@uni.edu"), w.Body.String())
			require.Contains(t, w.Body.String(), "smtp.uni.edu")
		})
	}
	// The stored view is not changed by the masking.
	require.Equal(t, "mailer@uni.edu", settings.SMTP.Username)
}

// Route mirrors protection.Route: the declaration decides nothing, the legacy gate runs unchanged.
func (passThrough) Route(_ authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc {
	return func(c *gin.Context) {
		if legacy != nil {
			legacy(c)
		}
	}
}

// mailRights reads the caller's rights from the fixture: everything, or nothing.
type mailRights struct{ full bool }

func (r mailRights) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	if !r.full {
		return rights.Grants{}, nil
	}
	return rights.Grants{All: []rights.Grant{{Full: true}}}, nil
}
