package protection

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/routerights"
)

// Allows says whether the rights of the caller open another GET route of the same objects now: exactly the check that
// route makes, with the grants read anew. A stream that carries a part of what the route answers asks it before it
// tells about that part, so a right taken away while the stream is open ends it.
func (p *Protection) Allows(ctx context.Context, userID uuid.UUID, path string, decl authz.Decl, param func(string) string) (bool, error) {
	if p.rights == nil {
		return false, nil
	}
	store := rights.Memo(p.rights)
	verdict, _, listed, err := routerights.Admit(ctx, rights.NewChecker(store, p.factors, nil), p.rights, routerights.Request{
		UserID: userID, Method: "GET", Path: path, Decl: decl, Param: param, Tenant: uuid.Nil,
	})
	return err == nil && listed && verdict == routerights.Admitted, err
}
