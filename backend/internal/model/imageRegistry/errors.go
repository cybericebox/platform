package imageRegistryModel

import (
	"github.com/cybericebox/platform/backend/pkg/err"

	"github.com/cybericebox/platform/backend/internal/model"
)

// Error-code convention: see internal/model/auth/errors.go. Enforced by
// `mise run lint:errors`. Vars without a call site yet are used by the later
// image-registry layers (settings, upload, availability use cases).
//
// ImageRegistryObjectCode — next free detail code: 37
var (
	ErrRegistryNotConfigured = err.ErrConflict.WithObjectCode(model.ImageRegistryObjectCode).
					WithMessage("The image registry is not configured").WithDetailCode(1)
	// ErrRegistryUnavailable: upload refusal; admins additionally see the reason.
	ErrRegistryUnavailable = err.ErrConflict.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("Image uploads are unavailable right now: the image registry is not configured or not responding").WithDetailCode(2)
	// ErrImagesUnavailable: deploy refusal when an image cannot be pulled.
	ErrImagesUnavailable = err.ErrConflict.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("Image unavailable").WithDetailCode(3)
	ErrInvalidSettings = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("Invalid image registry settings").WithDetailCode(4)
	ErrInvalidPlatformRef = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("Invalid platform image reference").WithDetailCode(5)
	// ErrSecretsKeyMissing: PlatformCipher is unset, so the platform registry tokens cannot be sealed.
	ErrSecretsKeyMissing = err.ErrConflict.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("Secret storage is not configured: registry tokens cannot be saved").WithDetailCode(8)
	ErrInvalidImageArchive = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("Invalid image archive").WithDetailCode(9)
	ErrImageTooLarge = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("The image archive is too large").WithDetailCode(10)
	// ErrPushTokenRequired: the first save (or a new provider account) needs a push token.
	ErrPushTokenRequired = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("Enter the registry token").WithDetailCode(11)
	ErrInvalidRepositoryListing = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
					WithMessage("Choose the provider and enter the account name").WithDetailCode(12)
	// ErrConflictingPullToken: a new pull token and "remove the pull token" in one save.
	ErrConflictingPullToken = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("Either enter a new pull token or remove it, not both").WithDetailCode(13)
	// ErrBlobDigestMismatch: the upload's size is not the blob's the client named; nothing is pushed (a wrong
	// sha256 is found by the background push: state failed, reason digest_mismatch).
	ErrBlobDigestMismatch = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("The uploaded layer does not match its digest or size").WithDetailCode(16)
	// ErrBlobMissing: an image names a blob the registry does not have (public context "digest"); upload it first.
	ErrBlobMissing = err.ErrConflict.WithObjectCode(model.ImageRegistryObjectCode).
			WithMessage("An image layer is not uploaded yet").WithDetailCode(17)
	// ErrStagedBlobNotFound (category A, anti-enumeration): the upload does not exist, expired or belongs to
	// another user; the client cannot tell them apart.
	ErrStagedBlobNotFound = err.ErrObjectNotFound.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("The uploaded layer was not found").WithDetailCode(18)
	ErrInvalidBlobDigest = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("Invalid layer digest").WithDetailCode(19)
	// ErrBlobUploadNotReady: the upload named for a blob push is not an image-layer upload, or not all its chunks
	// arrived yet.
	ErrBlobUploadNotReady = err.ErrConflict.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("The layer upload is not complete").WithDetailCode(20)
	// ErrBlobSizeMismatch: an image names a blob with a size other than the registry's (public context "digest").
	ErrBlobSizeMismatch = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("An image layer has a different size than stated").WithDetailCode(21)
	// ErrInvalidImageConfig: the image config is not linux/amd64, does not list one diff id per layer, cannot be
	// read, or is larger than MaxImageConfigBytes.
	ErrInvalidImageConfig = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("The image must be a linux/amd64 image with a valid config").WithDetailCode(22)
	// ErrUploaderUnknown: an image upload call without a signed-in caller.
	ErrUploaderUnknown = err.ErrUnauthenticated.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("Sign in to upload images").WithDetailCode(23)
	// ErrImageTagTaken: the platform tag of an image is already recorded for another digest. Tags carry the whole
	// digest, so this means a bug; the upload is refused rather than re-point a tag another image may serve.
	ErrImageTagTaken = err.ErrConflict.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("Another image already uses this registry tag").WithDetailCode(28)
	// ErrImageArchiveUnreadable: an image file of a task archive is not one linux/amd64 image in an uncompressed
	// docker save tar, is over MaxImageArchiveBytes, or a blob's bytes are not its digest. The public context
	// "reason" says which: gzip, not_tar, no_image, multi_image, no_amd64, too_large, digest_mismatch.
	ErrImageArchiveUnreadable = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
					WithMessage("The image archive cannot be imported").WithDetailCode(29)
	// ErrImageNotExportable: a platform image of a task cannot be written into an export "with images": the registry
	// is not configured, refused, failed, or does not have the image. The public context "reason" says which
	// (not_configured, not_found, unauthorized, rate_limited, unreachable, invalid_reference, invalid_image); the
	// export adds "device" and "file".
	ErrImageNotExportable = err.ErrConflict.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("A platform image cannot be exported: the image registry is not configured, not responding or does not have it").WithDetailCode(30)
	// ErrDeviceImageInvalid: a device image a variant sets for itself (a linked variant's own image) is not a valid
	// image reference. Public context "variant" (1-based position) and "device" (its name).
	ErrDeviceImageInvalid = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("The device image is not a valid image reference").WithDetailCode(31)
	// ErrRegistryAccessDenied: the registry answered, but refused the platform token (401/403 on the token or the
	// repository). Not an outage: retrying cannot help until an admin fixes the token in the platform panel. The
	// public context "token" names which token was refused ("push" or "pull"), never its value; "reason" is
	// "unauthorized" (the same Reason the availability checks use).
	ErrRegistryAccessDenied = err.ErrConflict.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("The image registry refused the platform token: check the registry token in the platform panel").WithDetailCode(32)
	// ErrImagePinFailed: an import could not fix an image reference by digest, because its registry did not give the
	// digest of the manifest. Public context "image" (the reference as written) and "reason" (not_found,
	// unauthorized, unreachable, unsupported: the Service* reasons of the image checks).
	ErrImagePinFailed = err.ErrConflict.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("The image cannot be fixed by its digest: the registry did not return it").WithDetailCode(33)
	// ErrInvalidServiceAccountKey: a token of the Google provider is not the JSON key of a service account. Public
	// context "token" names which one ("push" or "pull"), never its value.
	ErrInvalidServiceAccountKey = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
					WithMessage("The key is not the JSON key of a service account").WithDetailCode(34)
	// ErrInvalidAccessKey: a token of the Amazon provider is not a long-term access key with its secret. Public context
	// "token" names which one, as above.
	ErrInvalidAccessKey = err.ErrInvalidData.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("The key is not an AWS access key ID with its secret access key").WithDetailCode(35)
	// ErrPullPasswordTooLong: the registry gives the pull key a password no lab would take (MaxPullPasswordBytes; AWS sets
	// no limit on its length).
	ErrPullPasswordTooLong = err.ErrConflict.WithObjectCode(model.ImageRegistryObjectCode).
				WithMessage("The registry gives this key a password longer than the laboratory accepts").WithDetailCode(36)
)

// ContextReason is the public error context of ErrRegistryUnavailable naming
// why the registry failed (a Reason value); shown to platform admins.
// ContextToken names which token failed ("push" or "pull"), never its value.
//
// ContextImages is the public error context of ErrImagesUnavailable: the list
// of unavailable images ([]Availability, JSON objects {Image, Status, Reason}),
// so the client can name each image and why. It never carries a token.
const (
	ContextReason = "reason"
	ContextToken  = "token"
	ContextImages = "images"
	// ContextDigest is the public error context of ErrBlobMissing and ErrBlobSizeMismatch: the blob's digest.
	ContextDigest = "digest"
)
