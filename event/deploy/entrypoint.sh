#!/bin/sh
# Runtime env substitution for the standalone build. The build baked each
# NEXT_PUBLIC_* value as a placeholder equal to its variable name wrapped in double
# underscores (__NEXT_PUBLIC_X__; the bare name is also an object key in the server code); here we
# replace those placeholders with the actual runtime env values so the same
# image works across environments without a rebuild.
set -e

# One container, two processes: nginx (the only listener) in front of Next.js on 127.0.0.1:3001.
# nginx config lives in /etc/cybericebox/nginx (nginx.conf, server.conf and the snippets); this script only
# picks which snippets are active from the env and fills the values (envsubst, fixed variable list). Env:
#   HTTP_PORT           plain HTTP listener (default 8080; empty = off)
#   HTTPS_PORT          TLS listener (default 8443), on only when TLS is on
#   TLS_CERT_FILE, TLS_KEY_FILE      PEM server certificate chain and key (defaults /tls/tls.crt, /tls/tls.key). TLS is on when both
#                       files exist; without them it is plain HTTP; a path set in the env that does not exist is a start error
#   TLS_MIN_VERSION     1.2 (default) or 1.3
#   TLS_CLIENT_CA_FILE  PEM bundle that signed the client certificates (default /aop/ca.crt)
#   TLS_CLIENT_AUTH     off | optional | require; default: require when TLS is on and /aop/ca.crt exists, else off;
#                       optional and require need TLS_CLIENT_CA_FILE
#   HEALTH_PORT         extra plain listener on HEALTH_BIND (default 0.0.0.0) that serves only /api/health (default 8081; empty = off)
#   NGINX_LIMIT_CONN_PER_IP concurrent requests per client address (default 400; 0 = no limit); over it nginx answers 429
#   TLS_RELOAD_INTERVAL seconds between certificate file checks (default 60; 0 = off)
# tini is PID 1 (reaps zombies, forwards signals); this script supervises: when either process exits, the other
# one is stopped and the container exits, so Kubernetes restarts it.
HTTP_PORT=${HTTP_PORT-8080}
HTTPS_PORT=${HTTPS_PORT:-8443}
HEALTH_PORT=${HEALTH_PORT-8081}
HEALTH_BIND=${HEALTH_BIND:-0.0.0.0}
TLS_MIN_VERSION=${TLS_MIN_VERSION:-1.2}
TLS_RELOAD_INTERVAL=${TLS_RELOAD_INTERVAL:-60}
NGINX_LIMIT_CONN_PER_IP=${NGINX_LIMIT_CONN_PER_IP-400}

fail() {
  echo "$1" >&2
  exit 1
}
is_port() {
  case "$1" in '' | *[!0-9]*) return 1 ;; esac
  [ "$1" -ge 1 ] && [ "$1" -le 65535 ]
}
# The per-client cap as its nginx directive: 0 (any number of zeros) prints nothing, 1..65535 the line, anything else fails.
# Leading zeros are dropped first, so "00" is 0 and "0400" is 400.
limit_conn_directive() {
  case "$1" in '' | *[!0-9]*) return 1 ;; esac
  n=$(printf '%s' "$1" | sed 's/^0*//')
  [ -n "$n" ] || return 0
  [ "${#n}" -le 5 ] && [ "$n" -le 65535 ] || return 1
  echo "limit_conn client_conn $n;"
}

# TLS is on when the certificate and the key exist at their paths (defaults /tls/tls.crt, /tls/tls.key). A path given in the env
# (non-empty) that does not exist is a start error. Client auth needs the CA file (default /aop/ca.crt).
default_cert=/tls/tls.crt
default_key=/tls/tls.key
default_ca=/aop/ca.crt
explicit_tls=false
{ [ -z "${TLS_CERT_FILE:-}" ] && [ -z "${TLS_KEY_FILE:-}" ]; } || explicit_tls=true
explicit_ca=false
[ -z "${TLS_CLIENT_CA_FILE:-}" ] || explicit_ca=true
TLS_CERT_FILE=${TLS_CERT_FILE:-$default_cert}
TLS_KEY_FILE=${TLS_KEY_FILE:-$default_key}
TLS_CLIENT_CA_FILE=${TLS_CLIENT_CA_FILE:-$default_ca}
tls=false
if [ -r "$TLS_CERT_FILE" ] && [ -r "$TLS_KEY_FILE" ]; then
  tls=true
elif [ "$explicit_tls" = true ]; then
  for f in "$TLS_CERT_FILE" "$TLS_KEY_FILE"; do
    [ -r "$f" ] || fail "TLS file $f does not exist or is not readable."
  done
fi
if [ -z "${TLS_CLIENT_AUTH:-}" ]; then
  TLS_CLIENT_AUTH=off
  if [ "$tls" = true ] && [ -r "$TLS_CLIENT_CA_FILE" ]; then
    TLS_CLIENT_AUTH=require
  elif [ "$tls" = true ] && [ "$explicit_ca" = true ]; then
    fail "TLS_CLIENT_CA_FILE $TLS_CLIENT_CA_FILE does not exist or is not readable."
  fi
fi
case "$TLS_MIN_VERSION" in
  1.2) TLS_PROTOCOLS="TLSv1.2 TLSv1.3" ;;
  1.3) TLS_PROTOCOLS="TLSv1.3" ;;
  *) fail "TLS_MIN_VERSION must be 1.2 or 1.3." ;;
esac
case "$TLS_CLIENT_AUTH" in
  off) TLS_CLIENT_VERIFY= ;;
  optional) TLS_CLIENT_VERIFY=optional ;;
  require) TLS_CLIENT_VERIFY=on ;;
  *) fail "TLS_CLIENT_AUTH must be off, optional or require." ;;
esac
if [ "$TLS_CLIENT_AUTH" != off ]; then
  [ "$tls" = true ] || fail "TLS_CLIENT_AUTH=$TLS_CLIENT_AUTH needs TLS_CERT_FILE and TLS_KEY_FILE (no certificate files found)."
  [ -r "$TLS_CLIENT_CA_FILE" ] || fail "TLS_CLIENT_AUTH=$TLS_CLIENT_AUTH needs TLS_CLIENT_CA_FILE: $TLS_CLIENT_CA_FILE does not exist or is not readable."
fi
[ -z "$HTTP_PORT" ] || is_port "$HTTP_PORT" || fail "HTTP_PORT must be a port number or empty."
[ "$tls" = false ] || is_port "$HTTPS_PORT" || fail "HTTPS_PORT must be a port number."
[ -z "$HEALTH_PORT" ] || is_port "$HEALTH_PORT" || fail "HEALTH_PORT must be a port number or empty."
case "$TLS_RELOAD_INTERVAL" in '' | *[!0-9]*) fail "TLS_RELOAD_INTERVAL must be a number of seconds." ;; esac
[ -n "$HTTP_PORT" ] || [ "$tls" = true ] || fail "Nothing to listen on: set HTTP_PORT or TLS_CERT_FILE and TLS_KEY_FILE."
export HTTP_PORT HTTPS_PORT HEALTH_PORT HEALTH_BIND TLS_CERT_FILE TLS_KEY_FILE TLS_PROTOCOLS TLS_CLIENT_CA_FILE TLS_CLIENT_VERIFY
# The whole directive is the value, so 0 leaves no limit_conn line at all.
NGINX_LIMIT_CONN=$(limit_conn_directive "$NGINX_LIMIT_CONN_PER_IP") || fail "NGINX_LIMIT_CONN_PER_IP must be a whole number from 0 (no limit) to 65535."
export NGINX_LIMIT_CONN
mode=http
if [ "$tls" = true ]; then
  mode=https
  [ "$TLS_CLIENT_AUTH" = off ] || mode=https+client-auth
  [ -z "$HTTP_PORT" ] || mode="$mode+http"
fi
echo "mode: $mode" >&2

# NEXT_PUBLIC_DOMAIN is the only host input (deploy/base-domain.sh, the same file in every frontend): every host derives from it in the
# code. The other operator values are required (no fallbacks); analytics is optional.
. /usr/local/lib/base-domain.sh
base_domain_check || exit 1
for name in NEXT_PUBLIC_SUPPORT_EMAIL RENDER_SECRET; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "$name is required." >&2
    exit 1
  fi
done
# Optional, with baked defaults.
: "${NEXT_PUBLIC_GOOGLE_ANALYTICS_ID:=}"
: "${NEXT_PUBLIC_SHOW_INTEGRITY:=true}"
: "${NEXT_PUBLIC_WIREGUARD_INSTALL_URL:=https://www.wireguard.com/install/}"
export NEXT_PUBLIC_GOOGLE_ANALYTICS_ID NEXT_PUBLIC_SHOW_INTEGRITY NEXT_PUBLIC_WIREGUARD_INSTALL_URL

# Installation settings (all optional, no value = not shown, deploy/cfg-check.sh): URLs are empty or https://; the flag is true or false (default false).
# The root layout writes each value into an attribute of <html> and src/styles/cfg.css hides the blocks by it, so every one is exported to be substituted
# (an empty value is substituted too: the placeholder must not stay). The substitution below reaches the server chunks and the client chunks alike.
. /usr/local/lib/cfg-check.sh
# The list is a variable, not a `for name in NEXT_PUBLIC_...` line: those lines are read as the REQUIRED values.
optional_urls="NEXT_PUBLIC_MAIN_SITE_URL NEXT_PUBLIC_COOKIES_URL NEXT_PUBLIC_TERMS_URL NEXT_PUBLIC_PRIVACY_URL"
for name in $optional_urls; do
  cfg_url_check "$name" || exit 1
  eval "export $name=\"\${$name:-}\""
done
cfg_flag_check NEXT_PUBLIC_SHOW_ICE_DEPARTMENT_SUPPORT || exit 1
export NEXT_PUBLIC_SHOW_ICE_DEPARTMENT_SUPPORT="${NEXT_PUBLIC_SHOW_ICE_DEPARTMENT_SUPPORT:-false}"

# One pass: a single sed script with an expression per NEXT_PUBLIC_* variable, run once over each
# file that holds a placeholder (in parallel: busybox sed is slow on the minified bundles). Only the
# wrapped token is replaced; the bare name is also an object key and plain text in the bundle.
# Files without a placeholder are never rewritten.
script=$(mktemp)
trap 'rm -f "$script"' EXIT
printenv | grep '^NEXT_PUBLIC_' | while IFS='=' read -r key value; do
  # Escape sed-special chars in the replacement (| delimiter, & match-ref, \).
  esc=$(printf '%s' "$value" | sed -e 's/[\\&|]/\\&/g')
  printf 's|__%s__|%s|g\n' "$key" "$esc"
done > "$script"

grep -rlIiE '__NEXT_PUBLIC_[A-Z0-9_]+__' /app/event/.next | xargs -r -n 1 -P "$(nproc)" sed -i -f "$script"

# A placeholder that is still there means its variable is missing: fail the start, not the page.
left=
# The cheap fixed-string scan first; the token names are only collected when something is left.
if grep -rqIiF '__NEXT_PUBLIC_' /app/event/.next; then
  left=$(grep -rhoIiE '__NEXT_PUBLIC_[A-Z0-9_]+__' /app/event/.next | sort -u | tr '\n' ' ')
fi
if [ -n "$left" ]; then
  echo "No value for: $left(set the variable, an empty one is fine for an optional value)." >&2
  exit 1
fi

rm -f "$script"

# nginx: the config files of /etc/cybericebox/nginx rendered into /tmp/nginx (the root filesystem is read-only).
# A snippet that is not active becomes an empty file. Static files are served from the same on-disk
# .next/static and public/ that the placeholder pass above just rewrote.
src=/etc/cybericebox/nginx
run=/tmp/nginx
conf=$run/nginx.conf
mkdir -p "$run"
# The domain as a regular expression for the $misdirected map (the dots are the only special characters of a valid domain).
PLATFORM_HOST_DOMAIN_RE=$(printf '%s' "$NEXT_PUBLIC_DOMAIN" | sed 's/\./\\./g')
export PLATFORM_HOST_DOMAIN_RE
vars='${HTTP_PORT} ${HTTPS_PORT} ${HEALTH_PORT} ${HEALTH_BIND} ${TLS_CERT_FILE} ${TLS_KEY_FILE} ${TLS_PROTOCOLS} ${TLS_CLIENT_CA_FILE} ${TLS_CLIENT_VERIFY} ${NGINX_LIMIT_CONN} ${PLATFORM_HOST_DOMAIN_RE}'
render() {
  envsubst "$vars" < "$src/$1" > "$run/$1"
}
skip() {
  : > "$run/$1"
}
render nginx.conf
render server.conf
if [ -n "$HTTP_PORT" ]; then render listen-http.conf; else skip listen-http.conf; fi
if [ "$tls" = true ]; then render listen-https.conf; else skip listen-https.conf; fi
if [ "$TLS_CLIENT_AUTH" != off ]; then render client-auth.conf; else skip client-auth.conf; fi
if [ -n "$HEALTH_PORT" ]; then render health.conf; else skip health.conf; fi
# A bad combination fails here, not at the first request.
nginx -e /dev/stderr -p "$run/" -c "$conf" -t

# Next.js stays internal. HOSTNAME is forced because Kubernetes sets it to the pod name.
# The internal port is a constant (the same 3001 as the nginx upstream in nginx.conf), not an input.
export PORT=3001
# It is "localhost", not 127.0.0.1: Next rewrites a loopback address in a URL to "localhost" and treats a rewrite whose host
# differs from its own as an external site to proxy to (the 404 rewrite of src/proxy.ts then fails with a 500).
# ipv4first makes "localhost" bind 127.0.0.1, the address of the nginx upstream.
export HOSTNAME=localhost

node --dns-result-order=ipv4first event/server.js &
node_pid=$!
nginx -e /dev/stderr -p "$run/" -c "$conf" &
nginx_pid=$!

stop() {
  kill -TERM "$node_pid" "$nginx_pid" 2>/dev/null || true
  wait "$node_pid" "$nginx_pid" 2>/dev/null || true
}
trap 'stop; exit 0' TERM INT

# Cert reload without a restart: poll a checksum of the TLS files (Kubernetes swaps Secret mounts by symlink,
# which inotify does not see). On a change nginx -t decides: a config that does not load keeps the old one running.
# The loop is a child of this script: it ends when this script (the container's main process) ends.
reload_pid=
if [ "$tls" = true ] && [ "$TLS_RELOAD_INTERVAL" -gt 0 ]; then
  (
    sum() { cat "$TLS_CERT_FILE" "$TLS_KEY_FILE" ${TLS_CLIENT_CA_FILE:+"$TLS_CLIENT_CA_FILE"} 2>/dev/null | cksum; }
    last=$(sum)
    while sleep "$TLS_RELOAD_INTERVAL"; do
      kill -0 "$$" 2>/dev/null || exit 0
      now=$(sum)
      [ "$now" != "$last" ] || continue
      last=$now
      if nginx -e /dev/stderr -p "$run/" -c "$conf" -t; then
        nginx -e /dev/stderr -p "$run/" -c "$conf" -s reload && echo "TLS files changed: nginx reloaded." >&2
      else
        echo "TLS files changed but nginx -t failed: keeping the running config." >&2
      fi
    done
  ) &
  reload_pid=$!
fi

# Supervise: the first process to exit takes the container down.
while kill -0 "$node_pid" 2>/dev/null && kill -0 "$nginx_pid" 2>/dev/null; do
  sleep 1 &
  wait $! || true
done
echo "A process exited (next: $(kill -0 "$node_pid" 2>/dev/null && echo up || echo down), nginx: $(kill -0 "$nginx_pid" 2>/dev/null && echo up || echo down)); stopping." >&2
[ -z "$reload_pid" ] || kill "$reload_pid" 2>/dev/null || true
stop
exit 1
