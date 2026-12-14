# LedgerFlow

<p align="center">
  <strong>把每一笔流水，变成看得懂的生活账本。</strong><br />
  面向个人长期财务管理的 AI 原生工作台：记账、预算、负债、投资与复盘，一处管理。
</p>

<p align="center">
  <a href="https://github.com/tempppw01/ledgerflow/releases"><img src="https://img.shields.io/github/v/release/tempppw01/ledgerflow?display_name=tag&style=flat-square" alt="Latest release" /></a>
  <img src="https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 22+" />
  <img src="https://img.shields.io/badge/Docker-ready-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker ready" />
  <a href="https://ledgerflow.shuaihong.fun"><img src="https://img.shields.io/badge/在线体验-LedgerFlow-f59e0b?style=flat-square" alt="Try LedgerFlow" /></a>
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> · <a href="#功能一览">功能一览</a> · <a href="#快速开始">部署</a> · <a href="#开发与验证">开发与验证</a>
</p>

> 当前版本以 [GitHub Releases](https://github.com/tempppw01/ledgerflow/releases) 为准。项目持续迭代，请定期备份重要数据；升级前也建议先保留数据库或 JSON 快照。

## 在线体验

访问 **[ledgerflow.shuaihong.fun](https://ledgerflow.shuaihong.fun)** 可直接体验。

未登录时可以进入演示模式，试用记账、图表与分析功能。演示数据仅保存在当前页面运行期间，不会写入数据库；刷新页面或登录后会清空。演示模式仍可能访问行情、汇率等第三方服务。

<details>
<summary><strong>查看产品截图</strong></summary>

<table>
  <tr>
    <th width="50%">投资理财工作台</th>
    <th width="50%">AI 财务助手</th>
  </tr>
  <tr>
    <td><img src="docs/images/screenshot-1.png" alt="LedgerFlow 投资理财工作台" /></td>
    <td><img src="docs/images/screenshot-2.png" alt="LedgerFlow AI 财务助手" /></td>
  </tr>
  <tr>
    <th>交易流水</th>
    <th>数据与备份</th>
  </tr>
  <tr>
    <td><img src="docs/images/screenshot-3.png" alt="LedgerFlow 交易流水管理" /></td>
    <td><img src="docs/images/screenshot-4.png" alt="LedgerFlow 数据与备份" /></td>
  </tr>
</table>

</details>

## 功能一览

### 账本与财务概览

- 管理收入、支出、转账、还款及余额调整等交易；支持分类、账户、标签、批量处理、退款和回收站。
- 导入微信与支付宝账单，处理重复记录并保留导入来源。
- 概览净资产、账户与投资构成、月度收支、趋势和分类分布。
- 查看财务分析、余额变化、订阅支出及工资、汇率等辅助工具。

### AI 助手

- 在 AI 助手中用自然语言记账、识别账单图片、查询账本和分析收支。
- Agent 可按授权工具查找或更改交易及账户；支持撤销操作。
- 独立的 AI 信贷管家与 AI 投资助手，分别辅助整理负债、还款与投资信息。
- 支持 OpenAI-compatible 模型服务、自定义 API 地址、模型与密钥；可配置联网检索和全局记忆。
- AI 输出仅供参考；涉及投资、借贷和还款时，请自行核对数据与来源。

### 预算、负债与投资

- 智能预算方案、分类预算追踪与超预算提醒。
- 负债清单、还款计划、实际还款记录及还款走势。
- 投资持仓、自选基金、持仓流水、目标进度与基金资料。
- 汇总全球主要市场与指数行情、市场快讯、行业和概念板块；支持美股盘前/盘后时段信息。
- 投资 AI 可结合持仓与市场资料生成分析；联网检索结果可展示引用来源。

### 账号、存储与备份

- 注册、登录、密码管理、会话查看与撤销；业务数据按账号隔离。
- 首次初始化选择 SQLite 或 MySQL。初始化后关系型数据库为业务数据源，Provider 选择会持久化并锁定。
- 支持 JSON 导入/导出、WebDAV、阿里云 OSS / S3 兼容对象存储以及数据库快照备份与恢复。
- 支持按数据范围备份；服务端导入和恢复使用事务处理。

## 快速开始

### Docker Compose（推荐）

仓库已提供一体化 Compose 配置，包含 Nginx 前端与 Node API。先在项目根目录创建 `.env`，至少配置 API 服务令牌：

```env
LEDGERFLOW_API_TOKEN=请替换为足够长的随机字符串
```

然后启动：

```bash
docker compose up -d
```

打开 <http://localhost:18080>。首次访问选择 SQLite 或 MySQL，然后创建账号。需要 MySQL 时，在 `.env` 中配置连接参数，例如：

```env
DATABASE_PROVIDER=mysql
MYSQL_HOST=db.example.com
MYSQL_PORT=3306
MYSQL_USER=ledgerflow
MYSQL_PASSWORD=请替换
MYSQL_DATABASE=ledgerflow
MYSQL_SSL=false
```

不配置 MySQL 时可保留默认 `DATABASE_PROVIDER=auto`，首次初始化选择 SQLite。

**请保留持久化目录 `./data`。** 它挂载到容器 `/app/data`，保存 SQLite 数据库、数据库 Provider 锁及运行数据；删除或未持久化该目录可能导致数据丢失。HTTPS 反向代理部署请设置 `LEDGERFLOW_COOKIE_SECURE=true`。完整变量和账号服务配置见 [docker-compose.yml](docker-compose.yml) 及 [docs/account-service.md](docs/account-service.md)。

升级镜像：

```bash
docker compose pull
docker compose up -d
```

### Railway

从 GitHub 部署本仓库时，为服务添加挂载到 `/app/data` 的持久化 Volume，并设置 `LEDGERFLOW_API_TOKEN`。SQLite 部署无需填写 MySQL 配置。首次打开后选择数据库并创建账号。部署平台自动提供的 `PORT` 由 Nginx 接管；容器内部 API 端口无需单独映射。

## 本地开发

要求：**Node.js 22 或更高版本**（仓库运行环境使用 Node 24），npm。

安装依赖并启动前端和本地 API：

```bash
npm install
npm run dev
```

`npm run dev` 和构建后的 `npm run preview` 自动读取项目根目录的 `.env`，启动同进程 API（默认 `127.0.0.1:8787`）。首次进入可选择 SQLite 或 MySQL，之后复用 `data/database-provider.json` 与原数据库。SQLite 默认保存在 `data/ledgerflow.sqlite`。请保留整个 data 目录，勿提交数据库或 .env。

本地只需设置 `LEDGERFLOW_API_PORT`。连接外部服务时设置 `LEDGERFLOW_API_PROXY_TARGET`，或使用 `npm run dev:web` 单独启动前端。`npm run dev:local` 保留 5175 端口。

## 开发与验证

```bash
npm run test          # 前端 Vitest 单元测试
npm run test:server   # Node 服务端测试
npm run build         # TypeScript 检查与 Vite 生产构建
npm run lint          # ESLint，禁止 warning
npm run test:all      # 前端与服务端测试
```

仓库还提供本地化、日期、金额、版本同步、文档不变量和发布记录等检查脚本。CI 配置及其它常用验证方式见 [package.json](package.json)、[docs/verification-recipes.md](docs/verification-recipes.md) 与 [docs/release-process.md](docs/release-process.md)。

## 项目结构

```text
src/
  app/                 应用入口、路由与全局样式
  pages/               页面级模块
  features/            业务功能、模型与界面
  shared/              共享 API、状态、工具与 UI
server/                Node.js API、SQLite / MySQL 服务端逻辑
docker/                容器启动相关文件
docs/                  部署、架构与验证文档
release-notes/         按版本记录的完整更新说明
```

每版更新请查看 [CHANGELOG.md](CHANGELOG.md) 与 [release-notes/](release-notes/)，避免 README 的功能概览与逐版本日志重复或过期。数据架构说明见 [docs/database-architecture.md](docs/database-architecture.md)，账号与会话说明见 [docs/account-service.md](docs/account-service.md)。

## 安全与数据说明

- 不要将 API 令牌、模型密钥、MySQL 密码或其它凭据提交到仓库。
- `LEDGERFLOW_API_TOKEN` 是服务端基础设施接口令牌，不是用户登录密码；请使用长随机值。
- 建议配置 `LEDGERFLOW_WEBDAV_ALLOWED_HOSTS` 限制 WebDAV 代理可访问的域名，并定期执行异地备份。
- 模型和联网服务可能会处理你主动提交的提示词或资料；请先阅读对应服务的隐私条款，不要提交不应外传的财务信息。
- 登录后账本以服务端关系型数据库为准；本地缓存用于启动与恢复，不应替代独立备份。

## License

本仓库采用 **CC BY-NC-SA 4.0**。详情见 [LICENSE](LICENSE) 与 [LICENSES/CC-BY-NC-SA-4.0.md](LICENSES/CC-BY-NC-SA-4.0.md)。
