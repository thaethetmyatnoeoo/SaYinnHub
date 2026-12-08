# Render deployment preparation

This configuration does not deploy anything or migrate local business data.

## Web service

- Use a native Node Web Service with repository root as its working directory.
- Runtime: Node 24.23.0 from `.node-version` and `package.json`. Remove any conflicting Render `NODE_VERSION` override.
- Build: `npm ci && npm run build`. CI/release validation: `npm test`.
- Start: `npm start`.
- Health Check Path: `/readyz` (database readiness). `/healthz` reports process liveness.
- Set `NODE_ENV=production`, `HOST=0.0.0.0`, `DEMO=false`, `TRUST_PROXY=render`, and `APP_ORIGIN=https://<actual-public-host>` without a trailing slash.
- Render supplies `PORT` and `RENDER=true`. Do not spoof `RENDER` on a directly exposed local/VPS server.
- Configure `DATABASE_URL` with the managed PostgreSQL **internal connection URL** from the same Render region. Keep it in Render's secret environment settings.
- No email configuration is required for existing registration. Existing optional email work is preserved.

## Proxy boundary

`TRUST_PROXY=none` is the default. Render mode trusts exactly one immediate ingress hop, not arbitrary client-supplied addresses further left in X-Forwarded-For. Only enable it for a service reached through Render ingress, which must overwrite forwarded protocol/host and append or replace client IP headers. Do not expose a second direct entry path or blindly increase the hop count when adding a CDN. Confirm client IP and HTTPS handling in staging before launch. All Express apps, including tenant apps, use the same setting.

## PostgreSQL connection budget and isolation

Root and tenant adapters share one pool per database URL per process, default maximum 10 connections. Every query/transaction sets transaction-local `search_path` to `public` for root or the exact generated tenant schema. Tenant paths do not fall back to public. Commit/rollback clears the setting; rollback failure destroys the connection. Tenant schema names and existing records are unchanged.

Set `PG_POOL_MAX`, `PG_CONNECT_TIMEOUT_MS`, `PG_IDLE_TIMEOUT_MS`, and `PG_STATEMENT_TIMEOUT_MS` as documented in `.env.example`. Budget `PG_POOL_MAX × simultaneous processes` plus admin connections; include old/new processes during rolling deploys. Idle transaction timeout is 30 seconds. Use the direct internal endpoint initially; third-party poolers need their own validation.

Readiness performs a bounded root database/schema query, returning 503 on outage, overload, or shutdown without exposing DB details. It does not open or migrate every tenant schema on each health check, and is not a substitute for tenant-integrity monitoring.

## Still required before commercial launch

- Run PostgreSQL integration/staging tests with representative multi-shop traffic, including concurrent checkout, schema provisioning, rollback, and reconnection. SQLite tests alone cannot establish PostgreSQL correctness.
- Configure managed backups/PITR and test restoring all root and tenant schemas, images, and memberships.
- Plan a separate, backed-up SQLite-to-PostgreSQL data migration if existing local records must be transferred. Setting DATABASE_URL does not copy them.
- Review startup DDL permissions and release migrations before scaling multiple processes. Schema provisioning currently requires CREATE privileges.
- Configure monitoring, alerts, and a shared rate-limit store before horizontal scaling.
- Validate Linux build/native Sharp installation on Render staging. No hosted environment is created by this change.

References: https://render.com/docs/node-version, https://render.com/docs/web-services, https://expressjs.com/en/guide/behind-proxies/
