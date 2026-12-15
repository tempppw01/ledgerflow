import { mkdir } from 'node:fs/promises';
import { getDatabaseDataDirectory, getSqliteDatabasePath } from './databaseProvider.js';
import { withMysqlConnection } from './databaseConnection.js';
import { openSqliteDatabase } from './sqliteDatabase.js';
// 这一行是补回来的:下面 MySQL 迁移里用了 toMysqlDate,但它原先既没定义也没 import ——
// 走到那行就是 ReferenceError(MySQL 首次建库 / 升级必挂)。server/ 没有静态检查,
// 所以一直没人发现;给 server/ 套上 JS 规则后 no-undef 立刻报了出来。
import { toMysqlDate } from './sqlDateTime.js';

export const RELATIONAL_SCHEMA_VERSION = 10;
const DEFAULT_USER_ID = 'default';

const SQLITE_MIGRATION_TABLE = `CREATE TABLE IF NOT EXISTS ledger_schema_migrations (id INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`;

const SQLITE_V1_TABLES = [
  `CREATE TABLE IF NOT EXISTS ledger_users (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ledger_user_settings (user_id TEXT NOT NULL, setting_key TEXT NOT NULL, setting_value TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, setting_key), FOREIGN KEY (user_id) REFERENCES ledger_users(id))`,
  `CREATE TABLE IF NOT EXISTS ledger_accounts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, account_type TEXT, initial_balance REAL NOT NULL DEFAULT 0, balance REAL NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, trashed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id))`,
  `CREATE TABLE IF NOT EXISTS ledger_categories (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, category_kind TEXT NOT NULL, color TEXT, icon TEXT, sort_order INTEGER NOT NULL DEFAULT 0, parent_id TEXT, trashed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id))`,
  `CREATE TABLE IF NOT EXISTS ledger_transactions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, account_id TEXT NOT NULL, category_id TEXT NOT NULL, transaction_type TEXT NOT NULL, amount REAL NOT NULL, occurred_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', source TEXT, order_no TEXT, merchant_order_no TEXT, transaction_status TEXT, adjustment_kind TEXT, refund_of_transaction_id TEXT, trashed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id), FOREIGN KEY (account_id) REFERENCES ledger_accounts(id), FOREIGN KEY (category_id) REFERENCES ledger_categories(id), FOREIGN KEY (refund_of_transaction_id) REFERENCES ledger_transactions(id))`,
  `CREATE TABLE IF NOT EXISTS ledger_transaction_tags (transaction_id TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (transaction_id, tag), FOREIGN KEY (transaction_id) REFERENCES ledger_transactions(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS ledger_transaction_attachments (id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL, name TEXT NOT NULL, remote_path TEXT NOT NULL, mime_type TEXT, byte_size INTEGER, uploaded_at TEXT NOT NULL, FOREIGN KEY (transaction_id) REFERENCES ledger_transactions(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS ledger_balance_changes (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, account_id TEXT NOT NULL, transaction_id TEXT, related_transaction_id TEXT, change_type TEXT NOT NULL, amount REAL NOT NULL, before_balance REAL NOT NULL, after_balance REAL NOT NULL, note TEXT, remark TEXT, created_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id), FOREIGN KEY (account_id) REFERENCES ledger_accounts(id), FOREIGN KEY (transaction_id) REFERENCES ledger_transactions(id), FOREIGN KEY (related_transaction_id) REFERENCES ledger_transactions(id))`,
  `CREATE TABLE IF NOT EXISTS ledger_subscriptions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, account_id TEXT, name TEXT NOT NULL, subscription_kind TEXT NOT NULL, amount REAL NOT NULL, currency TEXT NOT NULL, billing_cycle TEXT NOT NULL, custom_cycle_days INTEGER, provider TEXT, note TEXT, renewal_date TEXT, expire_date TEXT, auto_renew INTEGER NOT NULL DEFAULT 0, subscription_status TEXT NOT NULL, last_generated_at TEXT, last_generated_transaction_id TEXT, prev_renewal_date TEXT, prev_expire_date TEXT, trashed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id), FOREIGN KEY (account_id) REFERENCES ledger_accounts(id), FOREIGN KEY (last_generated_transaction_id) REFERENCES ledger_transactions(id))`,
  `CREATE TABLE IF NOT EXISTS ledger_debts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, debt_type TEXT NOT NULL, debt_status TEXT NOT NULL, balance REAL NOT NULL, annual_rate REAL, remaining_months INTEGER, total_periods INTEGER, paid_periods INTEGER, loan_principal REAL, total_repayment REAL, custom_min_payment REAL, bill_day INTEGER, repayment_day INTEGER, repayment_method TEXT, repayment_record_mode TEXT, payment_account_id TEXT, grace_days INTEGER, entry_mode TEXT, simple_due_date TEXT, simple_amount REAL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id), FOREIGN KEY (payment_account_id) REFERENCES ledger_accounts(id))`,
  `CREATE TABLE IF NOT EXISTS ledger_debt_repayments (id TEXT PRIMARY KEY, debt_id TEXT NOT NULL, transaction_id TEXT, amount REAL NOT NULL, paid_at TEXT NOT NULL, payment_account_id TEXT, note TEXT, record_mode TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY (debt_id) REFERENCES ledger_debts(id) ON DELETE CASCADE, FOREIGN KEY (transaction_id) REFERENCES ledger_transactions(id), FOREIGN KEY (payment_account_id) REFERENCES ledger_accounts(id))`,
  `CREATE TABLE IF NOT EXISTS investment_instruments (id TEXT PRIMARY KEY, instrument_type TEXT NOT NULL, market TEXT, symbol TEXT, name TEXT NOT NULL, currency TEXT, fund_company TEXT, metadata_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (market, symbol))`,
  `CREATE TABLE IF NOT EXISTS investment_positions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, instrument_id TEXT, linked_account_id TEXT, name TEXT NOT NULL, category TEXT NOT NULL, platform TEXT, fund_code TEXT, invested_amount REAL NOT NULL, current_value REAL NOT NULL, holding_shares REAL, monthly_contribution REAL, target_allocation REAL, risk_level TEXT NOT NULL, note TEXT, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id), FOREIGN KEY (instrument_id) REFERENCES investment_instruments(id), FOREIGN KEY (linked_account_id) REFERENCES ledger_accounts(id))`,
  `CREATE TABLE IF NOT EXISTS investment_position_history (id TEXT PRIMARY KEY, position_id TEXT NOT NULL, action TEXT NOT NULL, invested_amount REAL NOT NULL, current_value REAL NOT NULL, profit REAL NOT NULL, profit_rate REAL NOT NULL, invested_amount_delta REAL, current_value_delta REAL, note TEXT, created_at TEXT NOT NULL, FOREIGN KEY (position_id) REFERENCES investment_positions(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS investment_goals (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, goal_kind TEXT NOT NULL, target_amount REAL NOT NULL, current_amount REAL NOT NULL, monthly_contribution REAL, target_date TEXT, priority TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id))`,
  `CREATE TABLE IF NOT EXISTS investment_watchlists (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, instrument_id TEXT, name TEXT NOT NULL, code TEXT, platform TEXT, note TEXT, holding_shares REAL, investment_advice TEXT, last_verdict TEXT, last_summary TEXT, last_risk_level TEXT, last_analysis_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id), FOREIGN KEY (instrument_id) REFERENCES investment_instruments(id))`,
  `CREATE TABLE IF NOT EXISTS investment_watch_tags (watchlist_id TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (watchlist_id, tag), FOREIGN KEY (watchlist_id) REFERENCES investment_watchlists(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS investment_analysis_runs (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, watchlist_id TEXT, workflow_run_id TEXT, verdict TEXT, risk_level TEXT, summary TEXT, analysis_payload TEXT NOT NULL, market_context TEXT, created_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id), FOREIGN KEY (watchlist_id) REFERENCES investment_watchlists(id) ON DELETE SET NULL)`,
  `CREATE TABLE IF NOT EXISTS market_quotes (id TEXT PRIMARY KEY, instrument_id TEXT NOT NULL, price REAL, change_amount REAL, change_percent REAL, turnover_amount REAL, quoted_at TEXT NOT NULL, source TEXT NOT NULL, raw_payload TEXT, created_at TEXT NOT NULL, FOREIGN KEY (instrument_id) REFERENCES investment_instruments(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS market_news (id TEXT PRIMARY KEY, source TEXT NOT NULL, external_id TEXT, category TEXT, title TEXT NOT NULL, url TEXT, published_at TEXT, content_summary TEXT, raw_payload TEXT, fetched_at TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (source, external_id))`,
  `CREATE TABLE IF NOT EXISTS market_news_summaries (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, summary_type TEXT NOT NULL, source_start_at TEXT, source_end_at TEXT, summary TEXT NOT NULL, sentiment TEXT, created_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id))`,
  `CREATE TABLE IF NOT EXISTS ai_workflows (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, workflow_type TEXT NOT NULL, system_prompt TEXT NOT NULL, settings_json TEXT, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES ledger_users(id))`,
  `CREATE TABLE IF NOT EXISTS ai_workflow_runs (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, workflow_id TEXT, run_type TEXT NOT NULL, status TEXT NOT NULL, model TEXT, input_summary TEXT, output_summary TEXT, usage_json TEXT, error_message TEXT, started_at TEXT NOT NULL, completed_at TEXT, FOREIGN KEY (user_id) REFERENCES ledger_users(id), FOREIGN KEY (workflow_id) REFERENCES ai_workflows(id) ON DELETE SET NULL)`,
  `CREATE TABLE IF NOT EXISTS ai_workflow_messages (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, reasoning TEXT, attachments_json TEXT, created_at TEXT NOT NULL, FOREIGN KEY (run_id) REFERENCES ai_workflow_runs(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS ai_workflow_context_refs (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, context_type TEXT NOT NULL, reference_id TEXT, snapshot_text TEXT, created_at TEXT NOT NULL, FOREIGN KEY (run_id) REFERENCES ai_workflow_runs(id) ON DELETE CASCADE)`
];

const SQLITE_V2_TABLES = [
  `CREATE TABLE IF NOT EXISTS auth_users (id TEXT PRIMARY KEY, ledger_user_id TEXT NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, display_name TEXT NOT NULL, status TEXT NOT NULL, password_updated_at TEXT NOT NULL, last_login_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY (ledger_user_id) REFERENCES ledger_users(id))`,
  `CREATE TABLE IF NOT EXISTS auth_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS auth_password_reset_tokens (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS auth_audit_log (id TEXT PRIMARY KEY, user_id TEXT, event_type TEXT NOT NULL, success INTEGER NOT NULL, ip_hash TEXT, metadata_json TEXT, created_at TEXT NOT NULL, FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE SET NULL)`
];

const SQLITE_V3_STATEMENTS = [`ALTER TABLE auth_sessions ADD COLUMN device_name TEXT`];

// 记录登录设备的来源 IP。null 表示当时拿不到可信地址(例如反代没传、
// 或请求里只有畸形值),前端据此显示「未知」而不是伪造一个地址。
const SQLITE_V5_STATEMENTS = [`ALTER TABLE auth_sessions ADD COLUMN client_ip TEXT`];

// 登记还款时前端会同步扣减负债本金与期数,删除该记录必须精确回退。
// 只靠「余额 + 还款额」回退在足额还清时偏大(登记时 max(0, 余额-还款额)
// 丢弃了超额部分),所以这里把登记前的状态一并存下来,让删除可以照原样还原。
// 用「缺列才加」的方式而不是裸 ALTER:裸 ALTER 不幂等,重复执行会报
// duplicate column name。
const V6_COLUMNS = [
  ['ledger_debt_repayments', 'balance_before', 'REAL', 'DECIMAL(20, 6)'],
  ['ledger_debt_repayments', 'paid_periods_before', 'INTEGER', 'BIGINT'],
  ['ledger_debt_repayments', 'remaining_months_before', 'INTEGER', 'BIGINT']
];

/*
 * v7:分类的父子关系。
 *
 * 「子分类」此前只存在于浏览器 store —— 服务端连 parent_id 这一列都没有,
 * 于是新建的子分类一刷新就变回一级分类(换设备同样丢)。
 * 这里只做**加列**,不动既有约束,风险最低。
 */
const V7_COLUMNS = [['ledger_categories', 'parent_id', 'TEXT', 'VARCHAR(191)']];

/*
 * v8:「简单录入」负债的三项内容。
 *
 * 简单模式只要求用户填「还款项目 + 还款日期 + 本期应还金额」,这三项此前
 * 从未落库(列不存在、写入与读取都没有),于是刷新之后负债只剩一个名字:
 * 到期日、金额、连「这是简单模式」都消失,界面上显示成「待补日期」。
 */
/*
 * 订阅「生成支出」会把续费日推进一期。用户把生成的那笔流水删掉时,必须把日期退回上一期,
 * 否则再点一次生成会**再推进一期**,整个账单周期被跳过(提醒与资产负债预测都用这个日期)。
 *
 * 退回需要「上一期到底是什么」,而日期推算是有损的:1月31日 +1月 = 2月28日,
 * 从 2月28日 倒推只能得到 1月28日。所以这里把推进前的值**存下来**,退回时精确还原。
 */
const V9_COLUMNS = [
  ['ledger_subscriptions', 'prev_renewal_date', 'TEXT', 'TEXT'],
  ['ledger_subscriptions', 'prev_expire_date', 'TEXT', 'TEXT']
];

const V8_COLUMNS = [
  ['ledger_debts', 'entry_mode', 'TEXT', 'VARCHAR(32)'],
  ['ledger_debts', 'simple_due_date', 'TEXT', 'TEXT'],
  ['ledger_debts', 'simple_amount', 'REAL', 'DECIMAL(20, 6)']
];

const SQLITE_V4_TABLES = [
  `CREATE TABLE IF NOT EXISTS market_history_cache (cache_key TEXT PRIMARY KEY, provider TEXT NOT NULL, target_id TEXT NOT NULL, range_start TEXT NOT NULL, range_end TEXT NOT NULL, payload_json TEXT NOT NULL, fetched_at TEXT NOT NULL, expires_at TEXT NOT NULL, last_accessed_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`
];

function toMysqlTable(statement, migrationTable = false) {
  if (migrationTable) {
    return `CREATE TABLE IF NOT EXISTS ledger_schema_migrations (id INT NOT NULL, applied_at DATETIME(3) NOT NULL, PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
  }

  return statement
    .replace(/\bTEXT PRIMARY KEY\b/g, 'VARCHAR(64) PRIMARY KEY')
    .replace(/\bTEXT NOT NULL\b/g, 'LONGTEXT NOT NULL')
    .replace(/\bTEXT\b/g, 'LONGTEXT')
    .replace(/\bREAL\b/g, 'DECIMAL(20, 6)')
    .replace(/\bINTEGER\b/g, 'BIGINT')
    .replace(
      /\b(display_name|name|note) LONGTEXT NOT NULL DEFAULT ''/g,
      "$1 VARCHAR(1024) NOT NULL DEFAULT ''"
    )
    .replace(/\b(setting_key|tag) LONGTEXT NOT NULL/g, '$1 VARCHAR(64) NOT NULL')
    .replace(/\bemail LONGTEXT/g, 'email VARCHAR(320)')
    .replace(/\btoken_hash LONGTEXT/g, 'token_hash CHAR(64)')
    .replace(/\bip_hash LONGTEXT/g, 'ip_hash CHAR(64)')
    .replace(/\bevent_type LONGTEXT/g, 'event_type VARCHAR(64)')
    .replace(/\b(status|[a-z][a-z0-9_]*_status|category_kind) LONGTEXT/g, '$1 VARCHAR(32)')
    .replace(/\b([a-z][a-z0-9_]*_at) LONGTEXT/g, '$1 DATETIME(3)')
    .replace(/\bmarket LONGTEXT/g, 'market VARCHAR(24)')
    .replace(/\bsymbol LONGTEXT/g, 'symbol VARCHAR(40)')
    .replace(/\bsource LONGTEXT/g, 'source VARCHAR(48)')
    .replace(/\bexternal_id LONGTEXT/g, 'external_id VARCHAR(96)')
    .replace(/\b[a-z][a-z0-9_]*_id LONGTEXT/g, (column) => `${column.split(' ')[0]} VARCHAR(64)`)
    .replace(/\)$/, ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
}

const MYSQL_MIGRATION_TABLE = toMysqlTable(SQLITE_MIGRATION_TABLE, true);
const MYSQL_V1_TABLES = SQLITE_V1_TABLES.map((statement) => toMysqlTable(statement));
const MYSQL_V2_TABLES = SQLITE_V2_TABLES.map((statement) => toMysqlTable(statement));
const MYSQL_V3_STATEMENTS = SQLITE_V3_STATEMENTS.map((statement) => toMysqlTable(statement));
const MYSQL_V4_TABLES = SQLITE_V4_TABLES.map((statement) => toMysqlTable(statement));
const MYSQL_V5_STATEMENTS = SQLITE_V5_STATEMENTS.map((statement) => toMysqlTable(statement));

const V1_INDEXES = [
  ['idx_accounts_user_sort', 'ledger_accounts', 'user_id, sort_order'],
  ['idx_categories_user_kind_sort', 'ledger_categories', 'user_id, category_kind, sort_order'],
  ['idx_transactions_user_occurred', 'ledger_transactions', 'user_id, occurred_at'],
  ['idx_transactions_account_occurred', 'ledger_transactions', 'account_id, occurred_at'],
  ['idx_balance_changes_account_created', 'ledger_balance_changes', 'account_id, created_at'],
  ['idx_subscriptions_user_status', 'ledger_subscriptions', 'user_id, subscription_status'],
  ['idx_debts_user_status', 'ledger_debts', 'user_id, debt_status'],
  ['idx_debt_repayments_debt_paid', 'ledger_debt_repayments', 'debt_id, paid_at'],
  ['idx_positions_user_active', 'investment_positions', 'user_id, is_active'],
  [
    'idx_position_history_position_created',
    'investment_position_history',
    'position_id, created_at'
  ],
  ['idx_watchlists_user_updated', 'investment_watchlists', 'user_id, updated_at'],
  ['idx_analysis_watchlist_created', 'investment_analysis_runs', 'watchlist_id, created_at'],
  ['idx_quotes_instrument_quoted', 'market_quotes', 'instrument_id, quoted_at'],
  ['idx_market_news_published', 'market_news', 'published_at'],
  ['idx_workflow_runs_user_started', 'ai_workflow_runs', 'user_id, started_at'],
  ['idx_workflow_messages_run_created', 'ai_workflow_messages', 'run_id, created_at']
];

const V2_INDEXES = [
  [
    'idx_transactions_user_occurred_created',
    'ledger_transactions',
    'user_id, occurred_at, created_at, id'
  ],
  ['idx_transaction_attachments_transaction', 'ledger_transaction_attachments', 'transaction_id'],
  ['idx_balance_changes_transaction', 'ledger_balance_changes', 'transaction_id'],
  ['idx_balance_changes_related_transaction', 'ledger_balance_changes', 'related_transaction_id'],
  ['idx_subscriptions_account', 'ledger_subscriptions', 'account_id'],
  ['idx_subscriptions_last_transaction', 'ledger_subscriptions', 'last_generated_transaction_id'],
  ['idx_debt_repayments_transaction', 'ledger_debt_repayments', 'transaction_id'],
  ['idx_debt_repayments_account', 'ledger_debt_repayments', 'payment_account_id'],
  ['idx_positions_instrument', 'investment_positions', 'instrument_id'],
  ['idx_positions_account', 'investment_positions', 'linked_account_id'],
  ['idx_watchlists_instrument', 'investment_watchlists', 'instrument_id'],
  ['idx_analysis_workflow_run', 'investment_analysis_runs', 'workflow_run_id'],
  ['idx_workflow_context_refs_run_created', 'ai_workflow_context_refs', 'run_id, created_at'],
  ['idx_auth_sessions_user_expires', 'auth_sessions', 'user_id, expires_at'],
  ['idx_auth_sessions_expires', 'auth_sessions', 'expires_at'],
  ['idx_auth_reset_user_expires', 'auth_password_reset_tokens', 'user_id, expires_at'],
  ['idx_auth_audit_user_created', 'auth_audit_log', 'user_id, created_at'],
  ['idx_auth_audit_event_created', 'auth_audit_log', 'event_type, created_at']
];

const V4_INDEXES = [
  ['idx_market_history_cache_expires', 'market_history_cache', 'expires_at'],
  ['idx_market_history_cache_target', 'market_history_cache', 'target_id, range_start, range_end']
];

const passkeysTable = `CREATE TABLE IF NOT EXISTS auth_passkeys (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, rp TEXT NOT NULL,
  credential TEXT NOT NULL, public_key TEXT NOT NULL, counter INTEGER NOT NULL,
  label TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT,
  FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE CASCADE)`;

function migrationsFor(provider) {
  const mysql = provider === 'mysql';
  return [
    {
      version: 1,
      tables: mysql ? MYSQL_V1_TABLES : SQLITE_V1_TABLES,
      indexes: V1_INDEXES,
      seedDefaultUser: true
    },
    { version: 2, tables: mysql ? MYSQL_V2_TABLES : SQLITE_V2_TABLES, indexes: V2_INDEXES },
    { version: 3, statements: mysql ? MYSQL_V3_STATEMENTS : SQLITE_V3_STATEMENTS },
    { version: 4, tables: mysql ? MYSQL_V4_TABLES : SQLITE_V4_TABLES, indexes: V4_INDEXES },
    { version: 5, statements: mysql ? MYSQL_V5_STATEMENTS : SQLITE_V5_STATEMENTS },
    { version: 6, columns: V6_COLUMNS },
    { version: 7, columns: V7_COLUMNS },
    { version: 8, columns: V8_COLUMNS },
    { version: 9, columns: V9_COLUMNS },
    {
      version: 10,
      tables: [mysql ? toMysqlTable(passkeysTable) : passkeysTable],
      indexes: [['idx_passkeys_user', 'auth_passkeys', 'user_id']]
    }
  ];
}

export function getRelationalMigrationStatements(provider) {
  assertProvider(provider);
  const migrationTable = provider === 'sqlite' ? SQLITE_MIGRATION_TABLE : MYSQL_MIGRATION_TABLE;
  return [
    migrationTable,
    ...migrationsFor(provider).flatMap((migration) => [
      ...(migration.tables || []),
      ...(migration.statements || [])
    ])
  ];
}

function now() {
  return new Date().toISOString();
}

function openSqlite(env) {
  return openSqliteDatabase(env);
}

function assertProvider(provider) {
  if (provider !== 'sqlite' && provider !== 'mysql') {
    throw new Error(`Unsupported relational database provider: ${provider}.`);
  }
}

function ensureSqliteIndexes(database, indexes) {
  for (const [name, table, columns] of indexes) {
    database.exec(`CREATE INDEX IF NOT EXISTS ${name} ON ${table} (${columns})`);
  }
}

async function ensureMysqlIndexes(connection, indexes) {
  for (const [name, table, columns] of indexes) {
    const [rows] = await connection.execute(`SHOW INDEX FROM ${table} WHERE Key_name = ?`, [name]);
    if (!Array.isArray(rows) || rows.length === 0) {
      await connection.query(`CREATE INDEX ${name} ON ${table} (${columns})`);
    }
  }
}

// 与 ensure*Indexes 同理:列已存在就跳过,让迁移可以安全重跑。
// 即使某个库此前被别的方式建成了完整结构,也不会因为重复执行而失败。
function ensureSqliteColumns(database, columns) {
  const known = new Map();
  for (const [table, column, sqliteType] of columns) {
    if (!known.has(table)) {
      known.set(
        table,
        new Set(
          database
            .prepare(`PRAGMA table_info(${table})`)
            .all()
            .map((row) => row.name)
        )
      );
    }
    const existing = known.get(table);
    if (existing.has(column)) continue;
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${sqliteType}`);
    existing.add(column);
  }
}

async function ensureMysqlColumns(connection, columns) {
  for (const [table, column, , mysqlType] of columns) {
    const [rows] = await connection.execute(
      `SELECT COLUMN_NAME FROM information_schema.columns
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column]
    );
    if (Array.isArray(rows) && rows.length > 0) continue;
    await connection.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${mysqlType}`);
  }
}

function seedSqliteDefaultUser(database) {
  const timestamp = now();
  database
    .prepare(
      `INSERT OR IGNORE INTO ledger_users (id, display_name, created_at, updated_at) VALUES (?, ?, ?, ?)`
    )
    .run(DEFAULT_USER_ID, '默认用户', timestamp, timestamp);
}

async function seedMysqlDefaultUser(connection) {
  const timestamp = now();
  await connection.execute(
    `INSERT INTO ledger_users (id, display_name, created_at, updated_at)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE id = id`,
    [DEFAULT_USER_ID, '默认用户', timestamp, timestamp]
  );
}

function migrateSqlite(env) {
  const database = openSqlite(env);
  try {
    database.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    database.exec(SQLITE_MIGRATION_TABLE);
    const applied = new Set(
      database
        .prepare('SELECT id FROM ledger_schema_migrations')
        .all()
        .map((row) => Number(row.id))
    );
    for (const migration of migrationsFor('sqlite')) {
      if (applied.has(migration.version)) continue;
      database.exec('BEGIN IMMEDIATE');
      try {
        for (const statement of [...(migration.tables || []), ...(migration.statements || [])]) {
          database.exec(statement);
        }
        ensureSqliteIndexes(database, migration.indexes || []);
        ensureSqliteColumns(database, migration.columns || []);
        if (migration.seedDefaultUser) seedSqliteDefaultUser(database);
        database
          .prepare('INSERT INTO ledger_schema_migrations (id, applied_at) VALUES (?, ?)')
          .run(migration.version, now());
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    }
    return {
      provider: 'sqlite',
      currentVersion: RELATIONAL_SCHEMA_VERSION,
      expectedVersion: RELATIONAL_SCHEMA_VERSION,
      ready: true,
      path: getSqliteDatabasePath(env)
    };
  } finally {
    database.close();
  }
}

async function migrateMysql(env) {
  return withMysqlConnection(async (connection) => {
    const lockName = 'ledgerflow_schema_migration';
    const lockTimeout = Math.min(
      Math.max(Number(env.LEDGERFLOW_MIGRATION_LOCK_TIMEOUT_SECONDS || 30), 1),
      300
    );
    const [lockRows] = await connection.execute('SELECT GET_LOCK(?, ?) AS acquired', [
      lockName,
      lockTimeout
    ]);
    if (Number(lockRows?.[0]?.acquired) !== 1) {
      throw new Error('Timed out while waiting for the database migration lock.');
    }
    try {
      await connection.query(MYSQL_MIGRATION_TABLE);
      const [rows] = await connection.query('SELECT id FROM ledger_schema_migrations');
      const applied = new Set((Array.isArray(rows) ? rows : []).map((row) => Number(row.id)));
      for (const migration of migrationsFor('mysql')) {
        if (applied.has(migration.version)) continue;
        await connection.beginTransaction();
        try {
          for (const statement of [...(migration.tables || []), ...(migration.statements || [])]) {
            await connection.query(statement);
          }
          await ensureMysqlIndexes(connection, migration.indexes || []);
          await ensureMysqlColumns(connection, migration.columns || []);
          if (migration.seedDefaultUser) await seedMysqlDefaultUser(connection);
          await connection.execute(
            'INSERT INTO ledger_schema_migrations (id, applied_at) VALUES (?, ?)',
            [migration.version, toMysqlDate(now())]
          );
          await connection.commit();
        } catch (error) {
          await connection.rollback();
          throw error;
        }
      }
    } finally {
      await connection.execute('SELECT RELEASE_LOCK(?)', [lockName]);
    }
    return {
      provider: 'mysql',
      currentVersion: RELATIONAL_SCHEMA_VERSION,
      expectedVersion: RELATIONAL_SCHEMA_VERSION,
      ready: true
    };
  }, env);
}

export async function migrateRelationalDatabase(provider, env = process.env) {
  assertProvider(provider);
  if (provider === 'sqlite') {
    await mkdir(getDatabaseDataDirectory(env), { recursive: true });
    return migrateSqlite(env);
  }
  return migrateMysql(env);
}

export async function getRelationalDatabaseStatus(provider, env = process.env) {
  assertProvider(provider);
  if (provider === 'sqlite') {
    const database = openSqlite(env);
    try {
      const row = database.prepare('SELECT MAX(id) AS version FROM ledger_schema_migrations').get();
      return {
        provider,
        currentVersion: Number(row?.version || 0),
        expectedVersion: RELATIONAL_SCHEMA_VERSION,
        ready: Number(row?.version || 0) >= RELATIONAL_SCHEMA_VERSION
      };
    } finally {
      database.close();
    }
  }

  return withMysqlConnection(async (connection) => {
    const [rows] = await connection.query(
      'SELECT MAX(id) AS version FROM ledger_schema_migrations'
    );
    const version = Number(rows?.[0]?.version || 0);
    return {
      provider,
      currentVersion: version,
      expectedVersion: RELATIONAL_SCHEMA_VERSION,
      ready: version >= RELATIONAL_SCHEMA_VERSION
    };
  }, env);
}
