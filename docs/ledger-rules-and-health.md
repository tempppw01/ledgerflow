# 账务内核、分类规则与账本健康检查

这份文档串起 LedgerFlow 在原有 React + TypeScript 架构上新增的几块能力：共享账务内核、确定性分类规则、账单导入来源解释、账本健康检查与标准导出。它们都尽量把逻辑放在 `src/shared/lib` 的纯函数里，界面与导入器共用同一套判定。

## 模块地图

- `src/shared/lib/ledgerCore.ts`
  - 账户排序与余额重算（`normalizeAccountOrder` / `computeAccountBalances`），store 直接复用；
  - 复式分录投影（`buildLedgerJournals`）：收入借资产/贷收入，支出借费用/贷资产，退款反向，预算型计入权益类投射；
  - 账本审计（`auditLedger`）：重复 id、非法金额、未知账户/分类、孤儿/未关联/对退款退款/超额退款、分录借贷不平、传入余额过期、余额漂移。
- `src/shared/lib/beancountExport.ts`
  - 生成可供 Fava / Beancount 加载的 `.beancount` 文本；
  - 带期初余额、稳定 ASCII 科目名与中文映射注释、`lf-id / lf-type / lf-source / lf-adjustment` metadata；
  - 只有审计无 error 时才允许导出。
- `src/shared/lib/ledgerAuditExport.ts`
  - 生成 JSON 审计报告（schema、生成时间、币种、计数、问题、借贷合计、账户余额）；
  - 存在 error 时仍允许导出，用于排查坏账。
- `src/shared/lib/categoryLearning.ts`
  - token 归一化、规则排序、排除词、启停、金额上下限、手动 upsert、应用次数与置信度；
  - 规则排序固定为：**优先级 > 关键词具体度 > 命中次数 > 最近应用 > id**；
  - `planCategoryRuleBackfill` 生成历史交易重分类计划（纯函数，不改状态）。
- `src/shared/lib/categoryRulesTransfer.ts`
  - 规则集 JSON 导出、解析与合并；合并按 id 或「类型 + 关键词」覆盖，未出现在文件里的本地规则保留。
- `src/shared/lib/billImport.ts`
  - 解析微信/支付宝账单，按「学习规则 → 关键词 → 默认分类」选分类；
  - 返回与行一一对应的 `categoryInferences`（来源、规则 id/token）；
  - 汇总 `skippedBreakdown`：`meta / malformed / invalidStatus / neutral / invalidAmount / fullyRefunded / invalidDate`。
- 界面接线
  - `src/features/category-rules/ui/CategoryRulePanel.tsx`：规则管理、搜索/启停筛选、试算、金额区间、历史回填预览、规则导出/合并导入、删除撤销；
  - `src/features/ledger-audit/ui/LedgerHealthPanel.tsx`：健康检查、问题展开、Beancount 与审计报告下载、交易/账户直达链接；
  - `src/pages/transactions/TransactionsPage.tsx`：导入预检来源统计、全部解析结果筛选、跨页 highlight 定位、快速记账规则建议；
  - `src/pages/transaction-edit/TransactionEditPage.tsx`：新增/编辑表单规则建议与 AI 建议共存处理。

## 关键数据流

### 账单导入

1. 解析器读取文件，逐行计算分类，并记录每行的分类来源与跳过原因；
2. 预检展示前 5 条样例、分类来源汇总、中性转账跳过数量；超过 5 条可展开，按备注/分类关键词与来源在全部解析结果中筛选，列表最多展示前 200 条匹配项；
3. 用户确认后：只对实际新增/更新的来源行累计 `appliedCount`，并写入 `ruleId` 对应规则；
4. 交易页不再运行第二套静态关键词表，解析器算出的分类就是预检和落库使用的分类。

### 分类规则匹配

- 规则按交易类型过滤；关键词在归一化后的备注/订单号文本中匹配；
- 排除词命中则整条规则跳过；
- 设置 `minAmount` / `maxAmount` 时以金额绝对值闭区间判断；调用方没有金额时不命中；
- `enabled === false` 的规则不参与匹配；
- 多条命中按排序规则取第一条，试算会解释命中、被排除与被停用的规则；
- `hitCount` 是用户改分类学到的次数；`appliedCount` 是导入确认、历史回填、手动采用建议并成功保存，或 AI 重分类回退实际采用规则改分类后的应用次数；二者共同影响置信度。

### 历史回填

1. `planCategoryRuleBackfill` 只读扫描现有交易，跳过退款/冲正、分类已一致、目标分类不存在的行；
2. 可勾选“仅处理未分类交易”，避免覆盖已手动分类的流水；
3. 预览先展示前 5 笔，超过 5 笔可展开查看其余全部变更；
4. 确认后通过批量更新只改 `categoryId`，不改金额、余额、日期，不写学习事件，也不新建规则。

### 账本健康检查与导出

- `auditLedger` 是唯一审计入口；
- 健康检查实时展示核对数量、问题列表（超过 5 项可展开全部）；问题文案按问题码本地化，并优先显示交易备注/账户名称；
- 交易类问题可点“查看交易”直达 `/transactions?highlight=<id>`，目标在后续分页时会自动翻页并保留 `highlight` 直到定位完成；
- 账户类问题可点“查看账户”直达 `/categories-accounts?highlight=<id>`，账户页会自动切到资金账户、展开全部并高亮卡片；
- Beancount 导出要求审计无 error；JSON 审计报告在存在 error 时仍可下载。

## 数据边界与迁移

- 规则/事件在本地水合、备份恢复、SQL 引导载入时都经过 `normalizeCategoryLearningRules` / `normalizeCategoryLearningEvents`；坏条目不会进入 store；
- 规则导入先展示新增/更新数量和覆盖范围，确认后才写回；只迁移规则，不迁移学习事件/撤销历史；
- 规则导出包含归一化后的规则字段（含金额区间、排除词、优先级、启停、应用次数），文件名 `ledgerflow-category-rules-YYYY-MM-DD.json`。

## 已知边界

- Beancount 导出是派生视图，不包含成本批次、多币种折算与税务语义；
- 不计收支/转账行仍按既有语义跳过，只在预检与导入报告中透明展示数量；是否支持“转账”类型仍是产品层面的未决问题；
- AI 猜测与关键词兜底不会写入学习规则（通过 `skipCategoryLearning`）；
- 规则建议只提供一键采用，不自动修改用户已选分类；采用 AI 建议会清除尚未计数的规则应用；
- 没有切换技术栈，也没有重写 Rails / Flutter 模块；新增能力集中在共享 TS 纯函数与现有 React 页面。

## 验证入口

```bash
npx tsc --noEmit
npm test -- --reporter=dot --silent
npm run test:server -- --test-reporter=dot
npm run build
npm run i18n:check
node scripts/check-doc-invariants.mjs
node scripts/check-dead-exports.mjs
```

对应守门测试：

- `src/shared/lib/ledgerCore.test.ts`、`src/shared/store/ledgerCore.integration.test.ts`
- `src/shared/lib/beancountExport.test.ts`、`src/shared/lib/ledgerAuditExport.test.ts`
- `src/features/ledger-audit/ui/LedgerHealthPanel.test.tsx`
- `src/shared/lib/categoryLearning.test.ts`、`src/shared/lib/categoryLearning.normalization.test.ts`
- `src/shared/lib/categoryRulesTransfer.test.ts`、`src/shared/store/categoryLearning.wiring.test.ts`
- `src/features/category-rules/ui/CategoryRulePanel.test.tsx`
- `src/shared/lib/billImport.category.test.ts`
- `src/pages/transactions/TransactionsPage.importCategory.test.tsx`、`src/pages/transactions/TransactionsPage.highlight.test.tsx`、`src/pages/transactions/TransactionsPage.quickAddRule.test.tsx`
- `src/pages/transaction-edit/TransactionEditPage.test.tsx`
- `src/pages/categories-accounts/CategoriesAccountsPage.test.tsx`
- `src/features/database-provider/ui/SqlDataSyncGate.test.tsx`
