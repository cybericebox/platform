package exercise

import (
	"context"
	"slices"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// What a stand is told to do shows how the task is solved: the bootstrap of a device (start variables, device files,
// script), its command, the values of the lab variables, the state checks and the credentials of the defender. It is
// for who may change the module (Access.Stand). Everybody else sees that the module has a stand - machines, sizes,
// networks, access - and nothing of what runs inside. Running a module reads the stored version, never a view.

// WithoutStand is the version as who may not change the module sees it. The view's own variants are never mutated.
func WithoutStand(v VersionView) VersionView {
	hidden := standFiles(v.Variants)
	variants := slices.Clone(v.Variants)
	for i := range variants {
		variant := &variants[i]
		variant.Topology.Devices = slices.Clone(variant.Topology.Devices)
		for d := range variant.Topology.Devices {
			device := &variant.Topology.Devices[d]
			device.Bootstrap, device.Command, device.Args = exerciseModel.Bootstrap{}, nil, nil
		}
		variant.Topology = withoutSignInSecrets(variant.Topology)
		variant.Topology.Variables = slices.Clone(variant.Topology.Variables)
		for n := range variant.Topology.Variables {
			variant.Topology.Variables[n].Value, variant.Topology.Variables[n].Template = "", ""
		}
		variant.Tasks = slices.Clone(variant.Tasks)
		for t := range variant.Tasks {
			variant.Tasks[t].Check.State = nil
		}
		if variant.Defender != nil {
			defender := exerciseModel.CopyDefender(variant.Defender)
			defender.Credentials = nil
			variant.Defender = defender
		}
		variant.Opponents = slices.Clone(variant.Opponents)
		for o := range variant.Opponents {
			variant.Opponents[o].Brief = ""
		}
	}
	v.Variants = variants
	v.SecretGroups, v.MissingSecrets, v.HasMissingSecrets = nil, nil, false
	if len(hidden) > 0 {
		hashes, sizes := map[uuid.UUID]string{}, map[uuid.UUID]int64{}
		for id, hash := range v.FileHashes {
			if !hidden[id] {
				hashes[id] = hash
			}
		}
		for id, size := range v.FileSizes {
			if !hidden[id] {
				sizes[id] = size
			}
		}
		v.FileHashes, v.FileSizes = hashes, sizes
	}
	return v
}

// standFiles are the files the devices of the variants are given.
func standFiles(variants []exerciseModel.Variant) map[uuid.UUID]bool {
	out := map[uuid.UUID]bool{}
	for _, variant := range variants {
		for _, device := range variant.Topology.Devices {
			for _, file := range device.Bootstrap.Files {
				if file.Source != nil {
					out[file.Source.FileID] = true
				}
			}
		}
	}
	return out
}

// isStandFile: the file is given to a device of some version of the module, or holds its sources, and no participant is
// offered it. Such a file is downloaded only by who may change the module.
func (u *ExerciseUseCase) isStandFile(ctx context.Context, exerciseID, fileID uuid.UUID) (bool, error) {
	versions, err := u.exercises.ListVersions(ctx, exerciseID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to list exercise versions").Err()
	}
	stand := false
	for _, version := range versions {
		if version.Narrative.CoverFileID != nil && *version.Narrative.CoverFileID == fileID {
			return false, nil
		}
		for _, variant := range version.Variants {
			for _, task := range variant.Tasks {
				if slices.ContainsFunc(task.Attachments, func(a exerciseModel.AttachmentRef) bool { return a.FileID == fileID }) ||
					slices.ContainsFunc(task.Content, func(c exerciseModel.ContentBlock) bool { return c.FileID == fileID }) {
					return false, nil
				}
			}
		}
		stand = stand || standFiles(version.Variants)[fileID] || version.Sources != nil && version.Sources.FileID == fileID
	}
	return stand, nil
}
