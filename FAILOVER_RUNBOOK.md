# FLIX Emergency Failover Runbook

## Five-minute domain rotation

1. Verify the backup node:
   - `curl -fsS https://backup.example.com/health`
   - Confirm the response contains `"status":"ok"` and a neutral node ID.
2. Update DNS for `primary.example.com` to the healthy node or load balancer address.
3. Set a low TTL of 60 seconds before rotation.
4. Update `PRIMARY_WEB`, `PRIMARY_API`, `BACKUP_WEBS`, `BACKUP_APIS`, and `CONFIG_MIRRORS` in the deployment environment.
5. Publish `public/remote-config.json` with `primary_web`, `primary_api`, ordered mirror arrays, `timeout_ms: 3000`, and `cache_ttl_seconds: 300`.
6. Rebuild or restart nodes; do not restart all nodes at once.
7. Verify in order:
   - `curl -I https://primary.example.com/health`
   - `curl -fsS https://primary.example.com/api/remote-config`
   - `curl -fsS https://backup.example.com/remote-config.json`
8. Undo the DNS change only after `/health` remains stable for 5 minutes.

## Local Docker HA

```sh
docker compose -f docker-compose.ha.yml up -d --build
curl -fsS http://localhost:8080/health
npm run test-failover
npm run test:failover
```

## Node names

Use only neutral identifiers such as `node-alpha` and `node-beta`. Do not add hostnames, account names, or client identifiers to health responses.
