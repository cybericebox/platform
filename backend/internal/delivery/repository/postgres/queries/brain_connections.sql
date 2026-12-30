-- name: GetBrainConnection :one
-- The stored connection: the newest row. A row with an empty endpoint says the connection was removed in the platform.
SELECT *
FROM brain_connections
ORDER BY created_at DESC, endpoint
LIMIT 1;

-- name: CreateBrainConnection :execrows
-- A connection enrolled at start-up. Two replicas enrolling at once: the first row stays (0 rows for the second).
INSERT INTO brain_connections (endpoint, grpc_endpoint, tenant, client_cert_pem, client_key_ciphertext, ca_pem, cert_not_after,
                               created_at, updated_at, speaks_v2)
VALUES (sqlc.arg(endpoint), sqlc.arg(grpc_endpoint), sqlc.arg(tenant), sqlc.arg(client_cert_pem), sqlc.arg(client_key_ciphertext),
        sqlc.arg(ca_pem), sqlc.arg(cert_not_after), sqlc.arg(created_at), sqlc.arg(updated_at), sqlc.arg(speaks_v2))
ON CONFLICT (endpoint) DO NOTHING;

-- name: ReplaceBrainConnection :exec
-- The one connection from now on: every other row goes, with its key and certificate.
WITH gone AS (DELETE FROM brain_connections WHERE brain_connections.endpoint <> sqlc.arg(endpoint))
INSERT INTO brain_connections (endpoint, grpc_endpoint, tenant, client_cert_pem, client_key_ciphertext, ca_pem, cert_not_after,
                               created_at, updated_at, speaks_v2)
VALUES (sqlc.arg(endpoint), sqlc.arg(grpc_endpoint), sqlc.arg(tenant), sqlc.arg(client_cert_pem), sqlc.arg(client_key_ciphertext),
        sqlc.arg(ca_pem), sqlc.arg(cert_not_after), sqlc.arg(created_at), sqlc.arg(updated_at), sqlc.arg(speaks_v2))
ON CONFLICT (endpoint) DO UPDATE SET grpc_endpoint         = excluded.grpc_endpoint,
                                     tenant                = excluded.tenant,
                                     client_cert_pem       = excluded.client_cert_pem,
                                     client_key_ciphertext = excluded.client_key_ciphertext,
                                     ca_pem                = excluded.ca_pem,
                                     cert_not_after        = excluded.cert_not_after,
                                     created_at            = excluded.created_at,
                                     updated_at            = excluded.updated_at,
                                     speaks_v2             = excluded.speaks_v2;

-- name: SetBrainConnectionSpeaksV2 :exec
-- The connected brain answered the v2 controller. created_at names the enrollment that was asked.
UPDATE brain_connections
SET speaks_v2 = true
WHERE endpoint = sqlc.arg(endpoint)
  AND created_at = sqlc.arg(created_at);

-- name: SetBrainConnectionCertificate :execrows
-- A renewed client certificate with its new key (the tenant is the certificate CN and stays). created_at names the
-- enrollment that was renewed: a connection replaced meanwhile is left alone.
UPDATE brain_connections
SET client_cert_pem       = sqlc.arg(client_cert_pem),
    client_key_ciphertext = sqlc.arg(client_key_ciphertext),
    ca_pem                = sqlc.arg(ca_pem),
    cert_not_after        = sqlc.arg(cert_not_after),
    updated_at            = sqlc.arg(updated_at)
WHERE endpoint = sqlc.arg(endpoint)
  AND tenant = sqlc.arg(tenant)
  AND created_at = sqlc.arg(created_at);
