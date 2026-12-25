# admin-frontend — static export, served by nginx.
#
# NEXT_PUBLIC_* are normally inlined at BUILD time. To allow RUNTIME config (no
# rebuild per env change), we build with placeholders equal to the variable
# names wrapped in double underscores (__NEXT_PUBLIC_X__), and an entrypoint substitutes the real values at container start
# (nginx:alpine runs /docker-entrypoint.d/*.sh before launching).
# Run with: -e NEXT_PUBLIC_DOMAIN=… (every host derives from it) -e NEXT_PUBLIC_SUPPORT_EMAIL=… [-e NEXT_PUBLIC_GOOGLE_ANALYTICS_ID=…]
FROM --platform=$BUILDPLATFORM mirror.gcr.io/library/node:26.14.0-alpine@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .

ENV NEXT_PUBLIC_DOMAIN="__NEXT_PUBLIC_DOMAIN__"
ENV NEXT_PUBLIC_SUPPORT_EMAIL="__NEXT_PUBLIC_SUPPORT_EMAIL__"
ENV NEXT_PUBLIC_GOOGLE_ANALYTICS_ID="__NEXT_PUBLIC_GOOGLE_ANALYTICS_ID__"
# Optional installation settings (empty or unset = not shown): the entrypoint substitutes the value, or an empty string.
ENV NEXT_PUBLIC_MAIN_SITE_URL="__NEXT_PUBLIC_MAIN_SITE_URL__" \
    NEXT_PUBLIC_COOKIES_URL="__NEXT_PUBLIC_COOKIES_URL__" \
    NEXT_PUBLIC_RETENTION_URL="__NEXT_PUBLIC_RETENTION_URL__"
RUN npm run build && node scripts/csp-inline.mjs

FROM mirror.gcr.io/library/nginx:1.31.10-alpine-slim@sha256:c293b28729906d97fa5302fce3bd79bd27a3ea9a5d9604e21c6ff0ebf14549fc AS runner
COPY --from=build /app/out /usr/share/nginx/html
COPY deploy/nginx/nginx.conf deploy/nginx/server.conf /etc/nginx/
COPY deploy/nginx/listen-http.conf deploy/nginx/listen-https.conf deploy/nginx/client-auth.conf deploy/nginx/health.conf /etc/nginx/snippets/
COPY deploy/docker-entrypoint.sh /docker-entrypoint.d/40-next-public-env.sh
# The base-domain derivation (NEXT_PUBLIC_DOMAIN check, the API host for the CSP), sourced by 40-next-public-env.sh and 50-csp.sh.
COPY deploy/base-domain.sh /usr/local/lib/base-domain.sh
# The rule for the optional installation settings (URLs), sourced by 40-next-public-env.sh.
COPY deploy/cfg-check.sh /usr/local/lib/cfg-check.sh
# 50-csp.sh runs after the env substitution: it hashes the inline scripts and writes the CSP header
# snippet that server.conf includes (see the header comment in deploy/csp.sh).
COPY deploy/csp.sh /docker-entrypoint.d/50-csp.sh
# 60-nginx-config.sh renders the listener snippets from the TLS_* / HTTP_PORT / HEALTH_PORT env and runs nginx -t.
COPY deploy/nginx-entrypoint.sh /docker-entrypoint.d/60-nginx-config.sh
# Listener defaults (overridable): HTTP_PORT 8080, HTTPS_PORT 8443, HEALTH_PORT 8081, HEALTH_BIND 0.0.0.0. TLS_* default to /tls/tls.{crt,key}
# and /aop/ca.crt when those files exist (see deploy/nginx-entrypoint.sh), so they are not ENV here.
ENV HTTP_PORT=8080 HTTPS_PORT=8443 HEALTH_PORT=8081 HEALTH_BIND=0.0.0.0
RUN chmod +x /docker-entrypoint.d/40-next-public-env.sh /docker-entrypoint.d/50-csp.sh /docker-entrypoint.d/60-nginx-config.sh
EXPOSE 8080 8443 8081
