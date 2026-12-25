package download_test

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/download"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
)

func TestShowInlineServesOnlyShownTypesWithRanges(t *testing.T) {
	gin.SetMode(gin.TestMode)
	png := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte("a"), 1000)...)
	var refused any
	serve := func(body []byte, header http.Header) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(w)
		ctx.Request = httptest.NewRequest(http.MethodGet, "/", nil)
		for name, values := range header {
			ctx.Request.Header[name] = values
		}
		download.ShowInline(ctx, bytes.NewReader(body), "hash")
		refused, _ = ctx.Get(response.ErrorCtxKey)
		ctx.Writer.WriteHeaderNow()
		return w
	}

	w := serve(png, nil)
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, png, w.Body.Bytes())
	require.Equal(t, "image/png", w.Header().Get("Content-Type"))
	require.Equal(t, "nosniff", w.Header().Get("X-Content-Type-Options"))
	require.Equal(t, "inline", w.Header().Get("Content-Disposition"))
	require.Contains(t, w.Header().Get("Content-Security-Policy"), "sandbox")
	require.Equal(t, "private, max-age=3600", w.Header().Get("Cache-Control"))

	w = serve(png, http.Header{"Range": {"bytes=8-17"}})
	require.Equal(t, http.StatusPartialContent, w.Code)
	require.Equal(t, png[8:18], w.Body.Bytes())
	require.Equal(t, "bytes 8-17/1008", w.Header().Get("Content-Range"))

	w = serve(png, http.Header{"Range": {"bytes=0-0,100-100"}})
	require.Equal(t, http.StatusOK, w.Code, "several ranges are answered with the whole file")

	w = serve(png, http.Header{"If-None-Match": {`"hash"`}})
	require.Equal(t, http.StatusNotModified, w.Code)

	// The content decides, not the name: an SVG or a page uploaded as a picture is not shown.
	for _, body := range []string{"<svg onload='alert(1)'/>", "<script>alert(1)</script>", ""} {
		w = serve([]byte(body), nil)
		// The error middleware writes the answer of the missing file; nothing of the content leaves here.
		require.ErrorIs(t, refused.(error), mediaModel.ErrFileNotFound.Err(), body)
		require.Empty(t, w.Body.Bytes())
		require.Empty(t, w.Header().Get("Content-Type"))
	}
}
