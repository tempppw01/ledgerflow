# LedgerFlow

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [Español](README.es.md)

自托管的个人财务管理工具。把微信和支付宝账单放进同一本账，核对账户余额，查看本月结余和接下来要扣的订阅费。

**[在线体验](https://ledgerflow.shuaihong.fun)** · [部署与备份](docs/setup.zh.md) · [版本记录](https://github.com/tempppw01/ledgerflow/releases)

![LedgerFlow · 财务概览](docs/images/screenshot-1.png)

选择「进入演示模式」→「载入示例账本」，无需注册。截图来自示例账本。刷新或登录后演示数据会清空；行情和汇率仍可能访问第三方服务。

## 从一笔支出开始

- **记账与核对**：导入微信或支付宝账单，检查重复项，再按日期、账户和分类筛选。退款、转账和还款可分别记录。
- **分类与账户**：把「午餐」放到「餐饮」下，用标签串联不同分类的旅行开销。银行名称联想仅辅助录入，不会连接你的银行。
- **计划与复盘**：按分类跟踪预算，查看订阅续费、还款计划和净资产变化。自选列表支持按名称搜索股票和基金。
- **账号与安全**：支持 WebAuthn 通行密钥，可通过 1Password、iCloud 钥匙串等密码管理器登录，同时保留密码以便恢复和管理凭证。
- **可选 AI**：配置兼容 OpenAI 的服务后，可用自然语言记账、识别账单图片或分析收支。检索增强支持接入 Jina 嵌入与重排模型，提交前确认数据范围，核对模型回答和行情时间。

| 交易流水                                               | 账户与分类                                               |
| ------------------------------------------------------ | -------------------------------------------------------- |
| ![LedgerFlow · 交易流水](docs/images/screenshot-2.png) | ![LedgerFlow · 账户与分类](docs/images/screenshot-3.png) |
| **财务分析**                                           | **投资理财**                                             |
| ![LedgerFlow · 财务分析](docs/images/screenshot-4.png) | ![LedgerFlow · 投资理财](docs/images/screenshot-5.png)   |

## 部署与备份

[Docker Compose · SQLite / MySQL · Railway](docs/setup.zh.md)

在仓库根目录的 `.env` 中设置长随机值 `LEDGERFLOW_API_TOKEN`，然后运行：

```bash
docker compose up -d
```

打开 http://localhost:18080 。个人使用建议选择 SQLite。首次初始化后，数据库选择保存在 data/database-provider.json。切换数据库需迁移数据，直接修改环境变量不会迁移账本。

## 本地开发

使用 Node.js 22 以上版本（推荐 24）和 npm。在仓库根目录运行：

```bash
git clone https://github.com/tempppw01/ledgerflow.git
cd ledgerflow
npm ci
npm run dev
```

打开终端显示的网址。开发服务器会读取根目录的 `.env` 并启动本地 API（默认端口 8787）。只想试用时，优先选择上方在线演示。

## 技术文档（中文）

[Database](docs/database-architecture.md) · [Accounts](docs/account-service.md) · [Ledger, rules & health](docs/ledger-rules-and-health.md) · [Tests](docs/verification-recipes.md) · [Release workflow](docs/release-process.md) · [Changelog](CHANGELOG.md)

## 使用许可

[CC BY-NC-SA 4.0](LICENSE) · 署名、非商业性使用、相同方式共享。
