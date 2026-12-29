package middleware

import (
	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/model/usertext"
)

// languageCookie is the choice the sites share on the parent domain.
const languageCookie = "cib_lang"

// CaptureLanguage keeps the language the person reads the site in, for the few texts the server writes into data.
func CaptureLanguage() gin.HandlerFunc {
	return func(c *gin.Context) {
		language, _ := c.Cookie(languageCookie)
		c.Request = c.Request.WithContext(usertext.WithLanguage(c.Request.Context(), language))
		c.Next()
	}
}
