package provider

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/cybericebox/platform/backend/pkg/ociregistry"
)

const (
	amazonTestHost = "123456789012.dkr.ecr.eu-west-1.amazonaws.com"
	amazonTestID   = "AKIAEXAMPLEEXAMPLE00"
	amazonTestKey  = amazonTestID + ":" + tok
)

// signedV4 recomputes the signature of a request from the published steps of Signature Version 4.
func signedV4(q *http.Request, body []byte, secret string) bool {
	auth := q.Header.Get("Authorization")
	field := func(name string) string {
		_, rest, _ := strings.Cut(auth, name+"=")
		value, _, _ := strings.Cut(rest, ",")
		return value
	}
	scope := strings.SplitN(field("Credential"), "/", 2)
	names := strings.Split(field("SignedHeaders"), ";")
	if len(scope) != 2 || !slices.Contains(names, "host") || !slices.Contains(names, "x-amz-target") {
		return false
	}
	var canonical strings.Builder
	canonical.WriteString("POST\n/\n\n")
	for _, name := range names {
		value := q.Header.Get(name)
		if name == "host" {
			value = q.Host
		}
		canonical.WriteString(name + ":" + value + "\n")
	}
	hash := func(b []byte) string { sum := sha256.Sum256(b); return hex.EncodeToString(sum[:]) }
	canonical.WriteString("\n" + strings.Join(names, ";") + "\n" + hash(body))
	mac := func(key []byte, s string) []byte {
		m := hmac.New(sha256.New, key)
		m.Write([]byte(s))
		return m.Sum(nil)
	}
	key := []byte("AWS4" + secret)
	for _, part := range strings.Split(scope[1], "/") {
		key = mac(key, part)
	}
	toSign := "AWS4-HMAC-SHA256\n" + q.Header.Get("X-Amz-Date") + "\n" + scope[1] + "\n" + hash([]byte(canonical.String()))
	return strings.HasSuffix(scope[1], "/eu-west-1/ecr/aws4_request") && hex.EncodeToString(mac(key, toSign)) == field("Signature")
}

func amazonServer(t *testing.T, answer func(action string, body []byte) (int, string)) *Amazon {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		body, _ := io.ReadAll(q.Body)
		if !signedV4(q, body, tok) {
			t.Errorf("wrong signature: %s", q.Header.Get("Authorization"))
		}
		for name, values := range q.Header {
			if strings.Contains(strings.Join(values, ""), tok) {
				t.Errorf("the secret is sent in %s", name)
			}
		}
		code, out := answer(strings.TrimPrefix(q.Header.Get("X-Amz-Target"), "AmazonEC2ContainerRegistry_V20150921."), body)
		w.WriteHeader(code)
		_, _ = io.WriteString(w, out)
	}))
	t.Cleanup(srv.Close)
	return NewAmazon(func(region string) string {
		if region != "eu-west-1" {
			t.Errorf("region %q", region)
		}
		return srv.URL
	}, srv.Client())
}

func TestAmazonPassword(t *testing.T) {
	at := time.Date(2026, 12, 31, 23, 0, 0, 0, time.UTC)
	for _, expires := range []string{fmt.Sprintf("%d.5", at.Unix()), `"2026-12-31T23:00:00.500000+00:00"`} {
		a := amazonServer(t, func(action string, _ []byte) (int, string) {
			if action != "GetAuthorizationToken" {
				t.Errorf("action %s", action)
			}
			return 200, `{"authorizationData":[{"authorizationToken":"` + base64.StdEncoding.EncodeToString([]byte("AWS:temporary")) + `","expiresAt":` + expires + `}]}`
		})
		got, err := a.Password(context.Background(), amazonTestHost, amazonTestKey)
		if err != nil || got.Username != "AWS" || got.Password != "temporary" || !got.ExpiresAt.Equal(at.Add(500*time.Millisecond)) {
			t.Fatalf("%+v %v", got, err)
		}
	}
}

func TestAmazonErrorsNameTheKindOnly(t *testing.T) {
	cases := []struct {
		code int
		body string
		want error
	}{
		{400, `{"__type":"UnrecognizedClientException","message":"` + tok + `"}`, ociregistry.ErrUnauthorized},
		{400, `{"__type":"com.amazonaws#AccessDeniedException"}`, ociregistry.ErrUnauthorized},
		{400, `{"__type":"ThrottlingException"}`, ociregistry.ErrRateLimited},
		{400, `{"__type":"RepositoryNotFoundException"}`, ociregistry.ErrNotFound},
		{403, "", ociregistry.ErrUnauthorized},
		{500, `{"__type":"ServerException"}`, ociregistry.ErrUnreachable},
		{200, `{"authorizationData":[]}`, ociregistry.ErrUnreachable},
	}
	for _, c := range cases {
		a := amazonServer(t, func(string, []byte) (int, string) { return c.code, c.body })
		_, err := a.Password(context.Background(), amazonTestHost, amazonTestKey)
		if !errors.Is(err, c.want) || strings.Contains(err.Error(), tok) {
			t.Errorf("%d %s: %v", c.code, c.body, err)
		}
	}
	if _, err := NewAmazon(nil, nil).Password(context.Background(), "registry.example.com", amazonTestKey); !errors.Is(err, ociregistry.ErrInvalidReference) {
		t.Errorf("another host: %v", err)
	}
}

func TestAmazonDeletesTagsByTheHundred(t *testing.T) {
	var sizes []int
	failure := "ImageNotFound"
	a := amazonServer(t, func(action string, body []byte) (int, string) {
		var in struct {
			RegistryID     string              `json:"registryId"`
			RepositoryName string              `json:"repositoryName"`
			ImageIDs       []map[string]string `json:"imageIds"`
		}
		_ = json.Unmarshal(body, &in)
		if action != "BatchDeleteImage" || in.RegistryID != "123456789012" || in.RepositoryName != "modules/platform" || in.ImageIDs[0]["imageTag"] == "" || len(in.ImageIDs[0]) != 1 {
			t.Errorf("%s %s", action, body)
		}
		sizes = append(sizes, len(in.ImageIDs))
		return 200, `{"failures":[{"failureCode":"` + failure + `"}]}`
	})
	tags := make([]string, 101)
	for i := range tags {
		tags[i] = fmt.Sprintf("sha256-%d", i)
	}
	if err := a.DeleteTags(context.Background(), "AWS", amazonTestKey, amazonTestHost+"/modules/platform", tags); err != nil || !slices.Equal(sizes, []int{100, 1}) {
		t.Fatalf("%v %v", sizes, err)
	}
	failure = "ImageReferencedByManifestList"
	if err := a.DeleteTags(context.Background(), "AWS", amazonTestKey, amazonTestHost+"/modules/platform", tags[:1]); err == nil {
		t.Fatal("a kept tag is reported as removed")
	}
}
