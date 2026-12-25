package http_utils

import (
	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/pkg/pagination"
)

// GetCursorPaginationParams binds and validates the cursor-pagination query
// parameters (cursor, sort, pageSize) from ctx.
func GetCursorPaginationParams(ctx *gin.Context) (pagination.CursorParams, error) {
	var p pagination.CursorParams
	if err := BindQuery(ctx, &p); err != nil {
		return pagination.CursorParams{}, err
	}
	return p, nil
}

// GetOffsetPaginationParams binds and validates the offset-pagination query
// parameters (page, pageSize) from ctx.
func GetOffsetPaginationParams(ctx *gin.Context) (pagination.OffsetParams, error) {
	var p pagination.OffsetParams
	if err := BindQuery(ctx, &p); err != nil {
		return pagination.OffsetParams{}, err
	}
	return p, nil
}

// QueryValues are the values of a repeated query parameter (?x=a&x=b), the empty ones left out: ?x= filters nothing.
func QueryValues(ctx *gin.Context, name string) []string {
	return NonEmpty(ctx.QueryArray(name))
}

// NonEmpty leaves the empty values out.
func NonEmpty(values []string) []string {
	var out []string
	for _, v := range values {
		if v != "" {
			out = append(out, v)
		}
	}
	return out
}

// ParseIDs reads the values of a repeated id filter; the empty ones are left out.
func ParseIDs(values []string) ([]uuid.UUID, error) {
	var out []uuid.UUID
	for _, v := range NonEmpty(values) {
		id, err := uuid.FromString(v)
		if err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, nil
}
