package exercise

import (
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/gofrs/uuid"
)

// exportLinkedVariantV2 writes a linked variant by its own parts when its base is an unlinked variant of the
// same version and its tasks match the base's (count and ids); ok is false otherwise, and the variant is then
// written whole without the link.
func exportLinkedVariantV2(variant exerciseModel.Variant, variants []exerciseModel.Variant, paths map[uuid.UUID]string, imagePaths map[string]string) (archiveVariantV2, bool) {
	if !variant.LinkedTo.Valid {
		return archiveVariantV2{}, false
	}
	position := -1
	for i, candidate := range variants {
		if candidate.ID == variant.LinkedTo.UUID {
			position = i
			break
		}
	}
	if position < 0 || variants[position].LinkedTo.Valid || variants[position].ID == variant.ID {
		return archiveVariantV2{}, false
	}
	base := variants[position]
	if len(base.Tasks) != len(variant.Tasks) {
		return archiveVariantV2{}, false
	}
	linkedTo := position + 1
	out := archiveVariantV2{ID: optionalID(variant.ID), Index: variant.Index, Note: variant.Note, Weight: weightPointer(variant.Weight), LinkedTo: &linkedTo}
	// An own image is written by the device's name, so that name must be the base's alone.
	for _, override := range variant.ImageOverrides {
		name, count := "", 0
		for _, device := range base.Topology.Devices {
			if device.ID == override.DeviceID {
				name = device.Name
			}
		}
		for _, device := range base.Topology.Devices {
			if name != "" && device.Name == name {
				count++
			}
		}
		if count != 1 {
			return archiveVariantV2{}, false
		}
		if out.DeviceImages == nil {
			out.DeviceImages = map[string]archiveImageV2{}
		}
		out.DeviceImages[name] = exportDeviceImage(override.Image, imagePaths)
	}
	for ti, task := range variant.Tasks {
		if task.ID != uuid.Nil && task.ID != base.Tasks[ti].ID {
			return archiveVariantV2{}, false
		}
		linkedTask := archiveTaskV2{
			ID:          optionalID(task.ID),
			Attachments: exportAttachmentRefsV2(task.Attachments, paths),
		}
		if task.Check.Answer != nil {
			// A variant that takes everything from its base writes no check.
			if answer := linkedAnswer(*task.Check.Answer); answer != nil {
				linkedTask.Check = &archiveCheckV2{Answer: answer}
			}
		}
		out.Tasks = append(out.Tasks, linkedTask)
	}
	return out, true
}
