package eventStandModel

import labBindingModel "github.com/cybericebox/platform/backend/internal/model/labBinding"

// AfterRemoval makes the stand of a team follow its labs once all of them are gone: after the end of an event nothing
// assesses the stand again, and the stored status would keep saying it is being created. The platform-wide reads say
// the same in SQL (ListPlatformRemovedStands).
func AfterRemoval(status Status, reason string, labs []labBindingModel.Readiness) (Status, string) {
	for _, lab := range labs {
		if lab != labBindingModel.ReadinessDestroyed {
			return status, reason
		}
	}
	if len(labs) == 0 {
		return status, reason
	}
	return StatusRemoved, ""
}
