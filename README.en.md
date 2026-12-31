# LedgerFlow

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [Español](README.es.md)

Self-hosted personal finance software. Import WeChat Pay and Alipay statements into one ledger, reconcile balances, and see what remains after the next subscription renewals.

**[Live demo](https://ledgerflow.shuaihong.fun)** · [Setup and backups](docs/setup.en.md) · [Releases](https://github.com/tempppw01/ledgerflow/releases)

![LedgerFlow · Overview](docs/images/screenshot-1.png)

Choose demo mode and load the sample ledger. No signup is needed. The screenshots use sample data. Refreshing or signing in clears the demo; quotes and exchange rates may still contact third parties.

## Follow an expense

- **Record and reconcile.** Check imports for duplicates, then filter by date, account or category. Track refunds, transfers and repayments separately.
- **Organize.** Nest lunch under dining and tag expenses across categories for one trip. Bank name suggestions help with entry; they do not connect to your bank.
- **Plan and review.** Track category budgets, recurring charges, debt payments and net worth. Search for stocks and funds by name to build a watchlist.
- **Accounts and security.** Sign in with WebAuthn passkeys stored in 1Password, iCloud Keychain or another password manager, while keeping your password for recovery and passkey management.
- **Optional AI.** Connect an OpenAI-compatible provider for conversational entry, receipt images or spending summaries. Optional retrieval augmentation supports Jina embedding and reranking models. Review what you share and verify answers and quote timestamps.

| Transactions                                               | Accounts and categories                                               |
| ---------------------------------------------------------- | --------------------------------------------------------------------- |
| ![LedgerFlow · Transactions](docs/images/screenshot-2.png) | ![LedgerFlow · Accounts and categories](docs/images/screenshot-3.png) |
| **Cash flow**                                              | **Investments**                                                       |
| ![LedgerFlow · Cash flow](docs/images/screenshot-4.png)    | ![LedgerFlow · Investments](docs/images/screenshot-5.png)             |

## Setup and backups

[Docker Compose · SQLite / MySQL · Railway](docs/setup.en.md)

Set `LEDGERFLOW_API_TOKEN` to a long random value in `.env` at the repository root, then run:

```bash
docker compose up -d
```

Open http://localhost:18080 and choose SQLite for a simple personal setup. Initialization records your choice in data/database-provider.json. Changing an environment variable does not migrate an existing ledger.

## Local development

Use Node.js 22 or later (24 recommended) and npm. From the repository root:

```bash
git clone https://github.com/tempppw01/ledgerflow.git
cd ledgerflow
npm ci
npm run dev
```

Open the URL printed in the terminal. The dev server reads the root .env and starts the local API on port 8787 by default. To explore without installing, use the live demo.

## Technical references (Chinese)

[Database](docs/database-architecture.md) · [Accounts](docs/account-service.md) · [Ledger, rules & health](docs/ledger-rules-and-health.md) · [Tests](docs/verification-recipes.md) · [Release workflow](docs/release-process.md) · [Changelog](CHANGELOG.md)

## License

[CC BY-NC-SA 4.0](LICENSE) · Attribution, noncommercial use and share alike.
