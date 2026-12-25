package exercise

import (
	"github.com/cybericebox/platform/backend/internal/exercisedoc"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

var workingImportVersion = exerciseModel.WorkingImportVersion

func importItemKey(prefix string) string {
	if prefix == "" {
		return "."
	}
	return prefix
}

// keepOneVersionAsDraft reduces a parsed archive to the one version the import brings (see
// exercisedoc.KeepImportVersion). The other versions, and the images only they name, are dropped. Their attachments stay
// in Files but are not copied, as the copy takes only the files the kept version links.
func (p *ParsedExerciseArchive) keepOneVersionAsDraft() {
	versions, number := exercisedoc.KeepImportVersion(p.Versions)
	if number == 0 {
		return
	}
	p.Versions = versions
	version := versions[0]
	used := map[string]bool{}
	for _, variant := range version.Variants {
		for _, device := range variant.Topology.Devices {
			used[device.Image] = true
		}
		for _, override := range variant.ImageOverrides {
			used[override.Image] = true
		}
	}
	kept := p.Images[:0]
	for _, image := range p.Images {
		if used[image.Marker] {
			kept = append(kept, image)
		}
	}
	p.Images = kept
}
