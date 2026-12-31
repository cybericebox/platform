package provider

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/minio/minio-go/v7/pkg/signer"

	"github.com/cybericebox/platform/backend/pkg/ociregistry"
)

const (
	amazonTarget = "AmazonEC2ContainerRegistry_V20150921."
	// amazonMaxImages is how many images one BatchDeleteImage takes.
	amazonMaxImages = 100
)

// Amazon is the API of Amazon ECR: the temporary password of a registry and the deletion of tags. Repositories here open
// with their registry host ("<account id>.dkr.ecr.<region>.amazonaws.com/name"); a key is
// "<access key id>:<secret access key>" and only signs requests to the API of that region: it is never sent.
type Amazon struct {
	endpoint func(region string) string
	hc       *http.Client
}

// NewAmazon returns the adapter; endpoint (region to base URL) defaults to the real API, hc to http.DefaultClient.
func NewAmazon(endpoint func(region string) string, hc *http.Client) *Amazon {
	if endpoint == nil {
		endpoint = func(region string) string { return "https://ecr." + region + ".amazonaws.com" }
	}
	return &Amazon{endpoint: endpoint, hc: safeClient(hc)}
}

// Password is a temporary password of a registry.
type Password struct {
	Username, Password string
	ExpiresAt          time.Time
}

// Password asks for a temporary password (GetAuthorizationToken, 12 hours) with the rights of the key.
func (a *Amazon) Password(ctx context.Context, host, key string) (Password, error) {
	const op = "get authorization token"
	_, region, err := amazonHost(op, host)
	if err != nil {
		return Password{}, err
	}
	var out struct {
		AuthorizationData []struct {
			AuthorizationToken string          `json:"authorizationToken"`
			ExpiresAt          json.RawMessage `json:"expiresAt"`
		} `json:"authorizationData"`
	}
	if err = a.call(ctx, op, region, key, "GetAuthorizationToken", struct{}{}, &out); err != nil {
		return Password{}, err
	}
	malformed := fmt.Errorf("%s: %w: malformed response", op, ociregistry.ErrUnreachable)
	if len(out.AuthorizationData) != 1 {
		return Password{}, malformed
	}
	raw, err := base64.StdEncoding.DecodeString(out.AuthorizationData[0].AuthorizationToken)
	if err != nil {
		return Password{}, malformed
	}
	user, password, ok := strings.Cut(string(raw), ":")
	expires, known := amazonTime(out.AuthorizationData[0].ExpiresAt)
	if !ok || user == "" || password == "" || !known {
		return Password{}, malformed
	}
	return Password{Username: user, Password: password, ExpiresAt: expires}, nil
}

// amazonTime reads a timestamp of the API: seconds since the epoch (the documented type) or RFC 3339 (its example).
func amazonTime(raw json.RawMessage) (time.Time, bool) {
	if seconds, err := strconv.ParseFloat(string(raw), 64); err == nil {
		return time.UnixMilli(int64(seconds * 1000)), true
	}
	var at time.Time
	return at, json.Unmarshal(raw, &at) == nil && !at.IsZero()
}

// ListRepositories is not offered: the key of one repository may not list the registry, so the repository is typed.
func (a *Amazon) ListRepositories(context.Context, string, string) ([]string, error) {
	return nil, errors.ErrUnsupported
}

// DeleteTags removes the tags (BatchDeleteImage by tag). ECR deletes an image with its last tag.
func (a *Amazon) DeleteTags(ctx context.Context, _, key, repository string, tags []string) error {
	const op = "delete tags"
	host, name, _ := strings.Cut(repository, "/")
	registry, region, err := amazonHost(op, host)
	if err != nil {
		return err
	}
	type image struct {
		ImageTag string `json:"imageTag"`
	}
	for len(tags) > 0 {
		n := min(len(tags), amazonMaxImages)
		in := struct {
			RegistryID     string  `json:"registryId"`
			RepositoryName string  `json:"repositoryName"`
			ImageIDs       []image `json:"imageIds"`
		}{RegistryID: registry, RepositoryName: name}
		for _, tag := range tags[:n] {
			in.ImageIDs = append(in.ImageIDs, image{tag})
		}
		tags = tags[n:]
		var out struct {
			Failures []struct {
				FailureCode string `json:"failureCode"`
			} `json:"failures"`
		}
		if err = a.call(ctx, op, region, key, "BatchDeleteImage", in, &out); err != nil {
			return err
		}
		for _, f := range out.Failures {
			if f.FailureCode != "ImageNotFound" {
				return fmt.Errorf("%s: %w: the registry kept a tag", op, ociregistry.ErrUnreachable)
			}
		}
	}
	return nil
}

// amazonHost reads the account id and the region from a registry host.
func amazonHost(op, host string) (registry, region string, err error) {
	parts := strings.Split(host, ".")
	if len(parts) != 6 || parts[1] != "dkr" || parts[2] != "ecr" || parts[4] != "amazonaws" || parts[5] != "com" {
		return "", "", fmt.Errorf("%s: %w: not an ECR registry", op, ociregistry.ErrInvalidReference)
	}
	return parts[0], parts[3], nil
}

// call signs one request (Signature Version 4) and reads the answer. An error names its kind and the status only.
func (a *Amazon) call(ctx context.Context, op, region, key, action string, in, out any) error {
	id, secret, _ := strings.Cut(key, ":")
	if id == "" || secret == "" {
		return fmt.Errorf("%s: %w: no access key", op, ociregistry.ErrUnauthorized)
	}
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	url := a.endpoint(region) + "/"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, nil)
	if err != nil {
		return fmt.Errorf("%s: %w: bad request", op, ociregistry.ErrUnreachable)
	}
	sum := sha256.Sum256(body)
	req.Header.Set("Content-Type", "application/x-amz-json-1.1")
	req.Header.Set("X-Amz-Target", amazonTarget+action)
	req.Header.Set("X-Amz-Content-Sha256", hex.EncodeToString(sum[:]))
	signed := signer.SignV4WithServiceType(*req, id, secret, "", region, "ecr")
	headers := make(map[string]string, len(signed.Header))
	for name := range signed.Header {
		headers[name] = signed.Header.Get(name)
	}
	code, h, answer, err := call(ctx, a.hc, op, http.MethodPost, url, headers, body)
	if err != nil {
		return err
	}
	if code != http.StatusOK {
		return amazonErr(op, code, h, answer)
	}
	return decode(op, answer, out)
}

// amazonErr maps an error answer: the API says what went wrong in "__type", often with status 400.
func amazonErr(op string, code int, h http.Header, body []byte) error {
	var e struct {
		Type string `json:"__type"`
	}
	_ = json.Unmarshal(body, &e)
	kind := e.Type[strings.LastIndex(e.Type, "#")+1:]
	var sentinel error
	switch kind {
	case "AccessDeniedException", "UnrecognizedClientException", "InvalidSignatureException", "IncompleteSignature",
		"IncompleteSignatureException", "ExpiredTokenException", "NotAuthorized", "OptInRequired":
		sentinel = ociregistry.ErrUnauthorized
	case "ThrottlingException":
		sentinel = ociregistry.ErrRateLimited
	case "RepositoryNotFoundException":
		sentinel = ociregistry.ErrNotFound
	default:
		return statusErr(op, code, h)
	}
	return fmt.Errorf("%s: %w (status %d)", op, sentinel, code)
}
