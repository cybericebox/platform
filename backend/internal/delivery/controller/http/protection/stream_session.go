package protection

import (
	"context"

	"github.com/gin-gonic/gin"

	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
)

// StreamSession is the check a long stream repeats: an open stream passed the gate only once. It answers false once the
// session of the request is over (expired, revoked, its owner blocked or gone). A failure to find out keeps the stream.
func (p *Protection) StreamSession(ctx *gin.Context) func(context.Context) bool {
	cookie := getCookie(ctx, authModel.SessionCookie)
	return func(c context.Context) bool {
		pass, err := p.useCase.OpenSession(cookie)
		if err == nil {
			_, err = p.useCase.LoadCaller(c, pass)
		}
		return err == nil || !isUnauthorized(err)
	}
}
