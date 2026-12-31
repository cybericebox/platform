package imageRegistryUseCase

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/model"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	infraModel "github.com/cybericebox/platform/backend/internal/model/infrastructure"
	"github.com/cybericebox/platform/backend/pkg/ociregistry"
)

const (
	// availableFor is how long a positive check is trusted. Negative results are
	// never cached: a fixed image must show as fixed on the next check.
	availableFor = 60 * time.Second
	// defaultHeadTimeout bounds one registry request; defaultCallTimeout one
	// whole check call. A registry that runs out of time is unreachable.
	defaultHeadTimeout = 10 * time.Second
	defaultCallTimeout = 30 * time.Second
	// parallelChecks is how many images are checked at once.
	parallelChecks = 8
)

type (
	// DeployImages is what one lab deploy needs from the image registry.
	DeployImages struct {
		// Topology is a copy of the input with platform references rewritten to
		// <registry host>/<repository>@sha256:<digest>; other images unchanged.
		Topology exerciseModel.Topology
		// Credentials are exactly the pull credentials the images need, one per
		// registry host (imageRegistryModel.CredentialHost): the platform pull credential when a platform
		// image is present. Nil on a refusal.
		Credentials []infraModel.RegistryCredential
		// Unavailable lists the images that cannot be pulled (one per image).
		Unavailable []imageRegistryModel.Availability
	}

	// EventExerciseImages is one attachment of an event with its unavailable images.
	EventExerciseImages struct {
		EventExerciseID uuid.UUID
		ExerciseID      uuid.UUID
		ExerciseName    string
		Unavailable     []imageRegistryModel.Availability
	}
)

// CheckImageAvailability checks each distinct non-empty image (results in the
// order given).
func (u *ImageRegistryUseCase) CheckImageAvailability(ctx context.Context, images []string) ([]imageRegistryModel.Availability, error) {
	checked, err := u.checkImages(ctx, images)
	if err != nil {
		return nil, err
	}
	out := make([]imageRegistryModel.Availability, 0, len(checked))
	seen := make(map[string]bool, len(checked))
	for _, image := range images {
		if r, ok := checked[image]; ok && !seen[image] {
			seen[image] = true
			out = append(out, r.availability)
		}
	}
	return out, nil
}

// ImageServiceInfo is what the platform knows about the start configuration of one image reference.
type ImageServiceInfo struct {
	Image string
	// Known: the start configuration is stored for the image (an image that declares nothing has a stored empty one: it
	// runs as root). False for an image by reference to an external registry (nothing reads its config), for a platform
	// image published before the configuration was kept, and when the read fails; the other fields are then empty.
	Known   bool
	Service exerciseModel.ImageService
	// Reason says why it is not known (ResolveImageServices only; the Service* constants), "" when it is.
	Reason string
}

// ImageServices gives the stored start configuration (entrypoint, cmd, user, working directory) of each distinct
// non-empty image reference, in the order given. It makes no registry call. Only platform references
// (platform:<name>@sha256:...) can be known; a failed read answers "not known" for all.
func (u *ImageRegistryUseCase) ImageServices(ctx context.Context, images []string) []ImageServiceInfo {
	seen := make(map[string]bool, len(images))
	out := make([]ImageServiceInfo, 0, len(images))
	var digests []string
	for _, image := range images {
		if image == "" || seen[image] {
			continue
		}
		seen[image] = true
		out = append(out, ImageServiceInfo{Image: image})
		if ref, ok := imageRegistryModel.ParsePlatformRef(image); ok {
			digests = append(digests, ref.Digest)
		}
	}
	if len(digests) > 0 && u.configs != nil {
		configs, err := u.configs.Get(ctx, digests)
		if err != nil {
			log.Warn().Err(err).Msg("image config: the start configurations of the images cannot be read")
		} else {
			for i := range out {
				ref, ok := imageRegistryModel.ParsePlatformRef(out[i].Image)
				if !ok {
					continue
				}
				if service, found := configs[ref.Digest]; found {
					out[i].Known, out[i].Service = true, service
				}
			}
		}
	}
	// An external image whose configuration was read when an exercise with it was published (it is read
	// anonymously, so only public images have one).
	external := u.storedExternalServices(ctx, images)
	for i := range out {
		if service, found := external[out[i].Image]; found && !out[i].Known {
			out[i].Known, out[i].Service = true, service
		}
	}
	return out
}

// PrepareDeployImages checks every device image of a lab topology right before
// the deploy (forwarding devices and empty images are skipped), rewrites the
// platform references and collects the pull credentials, one per registry
// host. Any
// unavailable image refuses the deploy with ErrImagesUnavailable, whose public
// context "images" carries the list (also in DeployImages.Unavailable);
// nothing else is returned then.
func (u *ImageRegistryUseCase) PrepareDeployImages(ctx context.Context, topo exerciseModel.Topology) (DeployImages, error) {
	var images []string
	for _, d := range topo.Devices {
		if !d.Type.IsForwarding() && d.Image != "" {
			images = append(images, d.Image)
		}
	}
	checked, err := u.checkImages(ctx, images)
	if err != nil {
		return DeployImages{}, err
	}

	out := topo
	out.Devices = slices.Clone(topo.Devices)
	var (
		unavailable []imageRegistryModel.Availability
		creds       []infraModel.RegistryCredential
		credSeen    = map[string]bool{}
		imageSeen   = map[string]bool{}
	)
	for i, d := range out.Devices {
		if d.Type.IsForwarding() || d.Image == "" {
			continue
		}
		r := checked[d.Image]
		var host string
		if r.credential != nil {
			host = imageRegistryModel.CredentialHost(r.credential.Registry)
		}
		if r.availability.Status != imageRegistryModel.StatusAvailable {
			if !imageSeen[d.Image] {
				imageSeen[d.Image] = true
				unavailable = append(unavailable, r.availability)
			}
			continue
		}
		if r.rewritten != "" {
			out.Devices[i].Image = r.rewritten
		}
		if host != "" && !credSeen[host] {
			credSeen[host] = true
			c := *r.credential
			c.Registry = host
			creds = append(creds, c)
		}
	}
	if len(unavailable) > 0 {
		return DeployImages{Unavailable: unavailable}, imageRegistryModel.ErrImagesUnavailable.
			WithPublicContext(imageRegistryModel.ContextImages, unavailable).Err()
	}
	u.fillImageServices(ctx, topo, &out)
	return DeployImages{Topology: out, Credentials: creds}, nil
}

// fillImageServices gives every device the start configuration stored for its image (what the image runs and as whom), so the
// laboratory can be told what to start after a bootstrap and as which user: the platform image's by digest, and an external
// image's as it was read from its registry when the exercise was published (by reference).
// No registry is asked here. A device whose image has none cannot be started through the launcher (the deploy refuses with
// the device named). A failed read leaves the devices without one.
func (u *ImageRegistryUseCase) fillImageServices(ctx context.Context, original exerciseModel.Topology, out *exerciseModel.Topology) {
	digests := map[string]struct{}{}
	var external []string
	for _, d := range original.Devices {
		if ref, ok := imageRegistryModel.ParsePlatformRef(d.Image); ok {
			digests[ref.Digest] = struct{}{}
		} else if d.Image != "" && !strings.HasPrefix(d.Image, "platform:") {
			external = append(external, d.Image)
		}
	}
	var platform map[string]exerciseModel.ImageService
	if len(digests) > 0 && u.configs != nil {
		list := make([]string, 0, len(digests))
		for digest := range digests {
			list = append(list, digest)
		}
		configs, err := u.configs.Get(ctx, list)
		if err != nil {
			log.Warn().Err(err).Msg("image config: the start configurations of the images cannot be read")
		} else {
			platform = configs
		}
	}
	stored := u.storedExternalServices(ctx, external)
	for i, d := range original.Devices {
		if ref, ok := imageRegistryModel.ParsePlatformRef(d.Image); ok {
			if service, found := platform[ref.Digest]; found {
				service := service
				out.Devices[i].ImageService = &service
			}
			continue
		}
		if service, found := stored[d.Image]; found {
			service := service
			out.Devices[i].ImageService = &service
		}
	}
}

// EventImagesAvailability checks the images of every active attachment of the
// event (its pinned version, all variants) and
// returns the attachments that have unavailable images; none means all can be
// pulled.
func (u *ImageRegistryUseCase) EventImagesAvailability(ctx context.Context, eventID uuid.UUID) ([]EventExerciseImages, error) {
	rows, err := u.settings.EventExerciseImages(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to load the event's exercise images").Err()
	}
	var images []string
	for _, row := range rows {
		images = append(images, row.Images...)
	}
	checked, err := u.checkImages(ctx, images)
	if err != nil {
		return nil, err
	}
	out := []EventExerciseImages{}
	for _, row := range rows {
		var bad []imageRegistryModel.Availability
		for _, image := range row.Images {
			if r, ok := checked[image]; ok && r.availability.Status != imageRegistryModel.StatusAvailable {
				bad = append(bad, r.availability)
			}
		}
		if len(bad) > 0 {
			out = append(out, EventExerciseImages{
				EventExerciseID: row.EventExerciseID, ExerciseID: row.ExerciseID,
				ExerciseName: row.ExerciseName, Unavailable: bad,
			})
		}
	}
	return out, nil
}

// agentRefuses is true for a credential the laboratory agent rejects (it would
// refuse the whole deploy): an empty or too long password or a username with ':'.
func agentRefuses(username, password string) bool {
	return password == "" || len(password) > imageRegistryModel.MaxPullPasswordBytes || strings.Contains(username, ":")
}

// checkImages checks the distinct non-empty images, at most parallelChecks at
// once, within the call timeout. The error is a failure to read the settings, or the caller's own context error; registry answers
// (including running out of time) are results.
func (u *ImageRegistryUseCase) checkImages(parent context.Context, images []string) (map[string]checkResult, error) {
	ctx, cancel := context.WithTimeout(parent, u.callTimeout)
	defer cancel()

	var distinct []string
	seen := map[string]bool{}
	needPlatform := false
	for _, image := range images {
		if image == "" || seen[image] {
			continue
		}
		seen[image] = true
		distinct = append(distinct, image)
		if strings.HasPrefix(image, "platform:") {
			needPlatform = true
		}
	}
	c := &imageChecker{u: u}
	if needPlatform {
		s, token, err := u.platformToken(ctx, false)
		if err != nil {
			return nil, contextErr(parent, err)
		}
		c.platform, c.platformToken = s, token
		if token != "" {
			// once for all images of the call: the same password travels with each
			if c.client, c.login, c.loginErr = u.client(ctx, s, token, false); c.loginErr != nil {
				log.Warn().Err(c.loginErr).Msg("image registry: signing in failed")
			}
		}
	}
	results := make([]checkResult, len(distinct))
	sem := make(chan struct{}, parallelChecks)
	var wg sync.WaitGroup
	for i, image := range distinct {
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			results[i] = c.check(ctx, image)
		}()
	}
	wg.Wait()
	if err := parent.Err(); err != nil {
		return nil, err
	}
	out := make(map[string]checkResult, len(distinct))
	for i, image := range distinct {
		out[image] = results[i]
	}
	return out, nil
}

// contextErr prefers the caller's context error over a failure it caused.
func contextErr(parent context.Context, err error) error {
	if perr := parent.Err(); perr != nil {
		return perr
	}
	return err
}

// imageChecker checks images with the settings read up front; check is safe for concurrent use.
type imageChecker struct {
	u *ImageRegistryUseCase

	platform      imageRegistryModel.Settings
	platformToken string
	client        *ociregistry.Client
	login         registryLogin
	loginErr      error
}

type checkResult struct {
	availability imageRegistryModel.Availability
	rewritten    string
	credential   *infraModel.RegistryCredential
	// identity names the credential (never the token); "" for anonymous.
	identity string
}

func unavailableResult(image string, reason imageRegistryModel.Reason) checkResult {
	return checkResult{availability: imageRegistryModel.Availability{Image: image, Status: imageRegistryModel.StatusUnavailable, Reason: reason}}
}

func (c *imageChecker) check(ctx context.Context, image string) checkResult {
	if strings.HasPrefix(image, "platform:") {
		ref, ok := imageRegistryModel.ParsePlatformRef(image)
		if !ok {
			return unavailableResult(image, imageRegistryModel.ReasonInvalidReference)
		}
		return c.checkPlatform(ctx, image, ref)
	}
	ref, err := imageRegistryModel.ParseImageRef(image)
	if err != nil {
		return unavailableResult(image, imageRegistryModel.ReasonInvalidReference)
	}
	reference := ref.Digest
	if reference == "" {
		reference = ref.Tag
	}
	r := c.manifest(ctx, image, "anon", reference, c.u.external(ref.Host, ref.Repository, "", ""), true)
	r.identity = ""
	return r
}

func (c *imageChecker) checkPlatform(ctx context.Context, image string, ref imageRegistryModel.PlatformRef) checkResult {
	if c.platformToken == "" {
		return unavailableResult(image, imageRegistryModel.ReasonNotConfigured)
	}
	s := c.platform
	if c.loginErr != nil {
		return unavailableResult(image, ReasonOf(c.loginErr))
	}
	if agentRefuses(c.login.username, c.login.password) {
		return unavailableResult(image, imageRegistryModel.ReasonUnauthorized)
	}
	host, path := s.Provider.Address(s.Repository)
	identity := "platform:" + string(s.Provider) + "/" + s.Account + "/" + s.Repository + "@" + strconv.FormatInt(s.UpdatedAt.UnixNano(), 10)
	r := c.manifest(ctx, image, identity, ref.Digest, c.client, false)
	r.rewritten = host + "/" + path + "@" + ref.Digest
	r.credential = &infraModel.RegistryCredential{Registry: host, Username: c.login.username, Password: c.login.password}
	return r
}

// manifest asks the registry for the manifest (within the request timeout),
// unless a positive answer for the same image and credential identity is
// younger than availableFor.
func (c *imageChecker) manifest(ctx context.Context, image, identity, reference string, client *ociregistry.Client, public bool) checkResult {
	key := cacheKey{image: image, identity: identity}
	now := c.u.now()
	if !c.u.available.fresh(key, now) {
		hctx, cancel := context.WithTimeout(ctx, c.u.headTimeout)
		ok, err := client.ManifestExists(hctx, reference)
		cancel()
		var res checkResult
		switch {
		case err != nil:
			reason := imageRegistryModel.ReasonUnreachable
			switch {
			case errors.Is(err, ociregistry.ErrUnauthorized):
				reason = imageRegistryModel.ReasonUnauthorized
				if public {
					reason = imageRegistryModel.ReasonNeedsKey
				}
			case errors.Is(err, ociregistry.ErrNotFound):
				reason = imageRegistryModel.ReasonNotFound
			case errors.Is(err, ociregistry.ErrInvalidReference):
				// accepted by ParseImageRef, refused by the client (e.g. "x:y:z"): definitive
				reason = imageRegistryModel.ReasonInvalidReference
			}
			// rate limits, timeouts and everything else: the registry cannot serve the pull now
			res = unavailableResult(image, reason)
		case !ok:
			res = unavailableResult(image, imageRegistryModel.ReasonNotFound)
		}
		if err != nil || !ok {
			res.identity = identity
			return res
		}
		c.u.available.put(key, now)
	}
	return checkResult{identity: identity, availability: imageRegistryModel.Availability{Image: image, Status: imageRegistryModel.StatusAvailable}}
}

type cacheKey struct{ image, identity string }

// availabilityCache holds positive results only, in memory, per process.
type availabilityCache struct {
	mu    sync.Mutex
	until map[cacheKey]time.Time
}

func newAvailabilityCache() *availabilityCache {
	return &availabilityCache{until: map[cacheKey]time.Time{}}
}

func (a *availabilityCache) fresh(k cacheKey, now time.Time) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	until, ok := a.until[k]
	return ok && now.Before(until)
}

func (a *availabilityCache) put(k cacheKey, now time.Time) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for key, until := range a.until {
		if !now.Before(until) {
			delete(a.until, key)
		}
	}
	a.until[k] = now.Add(availableFor)
}
