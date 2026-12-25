package download

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
)

// ShowInline answers with a stored file shown inside a page, when its content is one of the shown types; anything
// else is a missing file, whatever its name says.
func ShowInline(ctx *gin.Context, content io.ReadSeeker, etag string) {
	showInline(ctx, content, etag, ownerCache)
}

// ShowInlineUncached is ShowInline for an address that must ask again every time (the preview and the moderators'
// board).
func ShowInlineUncached(ctx *gin.Context, content io.ReadSeeker, etag string) {
	showInline(ctx, content, etag, "private, no-store")
}

// ownerCache: only the viewer's own browser keeps it, the address answers to the access rule of the task.
const ownerCache = "private, max-age=3600"

func showInline(ctx *gin.Context, content io.ReadSeeker, etag, cache string) {
	head := make([]byte, mediaModel.InlineHeadBytes)
	n, err := io.ReadFull(content, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
		response.AbortWithError(ctx, err)
		return
	}
	contentType, ok := mediaModel.InlineType(head[:n])
	if !ok {
		response.AbortWithError(ctx, mediaModel.ErrFileNotFound.Err())
		return
	}
	if _, err = content.Seek(0, io.SeekStart); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	inline(ctx, content, contentType, etag, cache)
}

// Inline answers with a stored picture or film to be shown inside a page: byte ranges, private caching, and headers
// that leave the body harmless when its address is opened directly. contentType is the one read from the content
// (mediaModel.InlineType), never the uploader's. etag names the content.
func Inline(ctx *gin.Context, content io.ReadSeeker, contentType, etag string) {
	inline(ctx, content, contentType, etag, ownerCache)
}

func inline(ctx *gin.Context, content io.ReadSeeker, contentType, etag, cache string) {
	ExtendDeadline(ctx)
	ctx.Header("Content-Type", contentType)
	ctx.Header("Content-Disposition", "inline")
	ctx.Header("X-Content-Type-Options", "nosniff")
	ctx.Header("Content-Security-Policy", "default-src 'none'; sandbox; frame-ancestors 'none'")
	ctx.Header("Cache-Control", cache)
	ctx.Header("ETag", `"`+etag+`"`)
	// A browser asks for one range; many small ones in one request would each open the store.
	if strings.Contains(ctx.Request.Header.Get("Range"), ",") {
		ctx.Request.Header.Del("Range")
	}
	http.ServeContent(ctx.Writer, ctx.Request, "", time.Time{}, content)
}
