# LedgerFlow · Deployment and maintenance

[简体中文](setup.zh.md) · [English](setup.en.md) · [日本語](setup.ja.md) · [Español](setup.es.md)

[Back to project](../README.en.md) · [docker-compose.yml](../docker-compose.yml) · [.env.example](../.env.example)

## First launch

Install Git and Docker with the Compose plugin, then clone the project.

```bash
git clone https://github.com/tempppw01/ledgerflow.git
cd ledgerflow
```

Create .env at the repository root. Set LEDGERFLOW_API_TOKEN to a unique, long random value. It protects administrative endpoints and is not a login password. Never commit .env or data/.

For MySQL, set MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE and MYSQL_SSL in .env before first launch. The database host must be reachable from the container.

```bash
docker compose up -d
```

Open http://localhost:18080 and choose SQLite for a simple personal setup. Initialization records your choice in data/database-provider.json. Changing an environment variable does not migrate an existing ledger.

## Accounts and access

The default first-user policy allows only the first signup. Register on a trusted network before exposing the service. Set LEDGERFLOW_REGISTRATION_MODE to open or closed as needed. Behind an HTTPS proxy, set LEDGERFLOW_COOKIE_SECURE=true.

## Storage and backups

Compose mounts ./data at /app/data. On Railway, mount a persistent volume there and set LEDGERFLOW_API_TOKEN. SQLite uses ledgerflow.sqlite in this directory by default. Back up MySQL separately if used.

Export JSON before upgrading and test a restore on an isolated instance. WebDAV, Alibaba Cloud OSS and S3-compatible storage are optional. Restrict destinations with LEDGERFLOW_WEBDAV_ALLOWED_HOSTS. A browser cache is not a backup.

## Upgrade and verify

Compose tracks the latest image. After backing up, pull the image and recreate the service. Sign in and check balances and the most recent transaction.

```bash
docker compose pull
docker compose up -d
docker compose ps
```

To verify local changes from a source checkout with dependencies installed:

```bash
npm run test:all
npm run build
npm run lint
```

## Troubleshooting

**Setup appears again?** Check the volume and permissions before initializing another database. **No signup?** Check registration mode and existing users. **No reset email?** Configure SMTP and LEDGERFLOW_APP_URL on your instance.
