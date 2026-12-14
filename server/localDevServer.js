import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getDatabaseSetupStatus } from './databaseProvider.js';

// Read project configuration before the API captures environment variables on import.
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
if (existsSync('.env')) process.loadEnvFile('.env');

const port = Number(process.env.LEDGERFLOW_API_PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Invalid LEDGERFLOW_API_PORT');
}
const local = 'http://127.0.0.1:' + port;
const target = new URL(process.env.LEDGERFLOW_API_PROXY_TARGET || local);

async function startLocalApi() {
  const setup = await getDatabaseSetupStatus();
  if (setup.configurationMismatch) {
    throw new Error('DATABASE_PROVIDER conflicts with database-provider.json');
  }
  const { createLedgerFlowServer } = await import('./mysqlSnapshotServer.js');
  const api = createLedgerFlowServer();
  try {
    api.listen(port, '127.0.0.1');
    await once(api, 'listening');
    api.unref();
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    // Reuse only a running API bound to this project's initialized ledger.
    const status = await fetch(local + '/api/setup/status', {
      signal: AbortSignal.timeout(5000),
      redirect: 'error'
    })
      .then((response) => response.json())
      .catch(() => null);
    if (
      !setup.deploymentId ||
      !status?.ok ||
      status.configurationMismatch ||
      status.deploymentId !== setup.deploymentId
    ) {
      throw new Error('LedgerFlow API port ' + port + ' is busy. Check LEDGERFLOW_API_PORT.');
    }
  }
  console.log('[ledgerflow] ' + local + ' (' + (setup.provider || 'first setup') + ')');
}

if (target.origin === local || target.origin === 'http://localhost:' + port) {
  process.env.LEDGERFLOW_API_PROXY_TARGET = local;
  await startLocalApi();
}

// Keep Vite's CLI options and the shared dev/preview proxy configuration.
if (process.env.npm_lifecycle_event === 'dev:local') {
  process.argv.push('--port', process.env.LEDGERFLOW_DEV_PORT || '5175', '--strictPort');
}
if (!process.argv.includes('--host')) {
  process.argv.push('--host', process.env.LEDGERFLOW_DEV_HOST || '127.0.0.1');
}
await import(new URL('./bin/vite.js', import.meta.resolve('vite/package.json')).href);
