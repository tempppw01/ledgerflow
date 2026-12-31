# LedgerFlow

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [Español](README.es.md)

自分のサーバーで運用できる家計簿です。WeChat Pay と Alipay の明細をまとめ、口座残高を照合し、今月の収支と次回の定期支払いを確認できます。

**[デモ](https://ledgerflow.shuaihong.fun)** · [導入とバックアップ](docs/setup.ja.md) · [リリース](https://github.com/tempppw01/ledgerflow/releases)

![LedgerFlow · 家計の概要](docs/images/screenshot-1.png)

デモモードでサンプル帳簿を読み込むと、登録せずに試せます。以下の画像もサンプルです。再読み込みやログインでデモの記録は消えます。相場や為替の取得には外部サービスを使う場合があります。

## 支出を記録してから振り返るまで

- **取引を照合する**：明細の重複を確認し、日付・口座・カテゴリで絞り込みます。返金、振替、返済は別々に記録できます。
- **支出を整理する**：「外食」に「昼食」を追加し、旅行中の支出にはカテゴリをまたいでタグを付けられます。銀行名の候補は入力補助で、銀行口座には接続しません。
- **予算と資産を見直す**：カテゴリ別の予算、定期支払い、返済予定、純資産の推移を確認できます。株式や投資信託は名前で検索できます。
- **アカウントとセキュリティ**：WebAuthn のパスキーに対応し、1Password や iCloud キーチェーンなどのパスワードマネージャーでログインできます。復旧とパスキー管理のためパスワードも保持します。
- **任意の AI 機能**：OpenAI 互換サービスを設定すると、会話での記帳、レシート画像の読み取り、収支分析が可能です。検索拡張には Jina の埋め込み・リランクモデルを任意で接続できます。送信内容、回答、相場の時刻をご確認ください。

| 取引明細                                               | 口座とカテゴリ                                               |
| ------------------------------------------------------ | ------------------------------------------------------------ |
| ![LedgerFlow · 取引明細](docs/images/screenshot-2.png) | ![LedgerFlow · 口座とカテゴリ](docs/images/screenshot-3.png) |
| **収支分析**                                           | **投資**                                                     |
| ![LedgerFlow · 収支分析](docs/images/screenshot-4.png) | ![LedgerFlow · 投資](docs/images/screenshot-5.png)           |

## 導入とバックアップ

[Docker Compose · SQLite / MySQL · Railway](docs/setup.ja.md)

リポジトリのルートにある `.env` で `LEDGERFLOW_API_TOKEN` に長いランダムな値を設定し、次を実行します。

```bash
docker compose up -d
```

http://localhost:18080 を開きます。個人利用には SQLite が手軽です。選択は data/database-provider.json に保存されます。環境変数を変更するだけでは帳簿は移行されません。

## ローカル開発

Node.js 22 以降（24 推奨）と npm を使用します。リポジトリのルートで実行してください。

```bash
git clone https://github.com/tempppw01/ledgerflow.git
cd ledgerflow
npm ci
npm run dev
```

端末に表示された URL を開きます。開発サーバーはルートの .env を読み込み、ローカル API を起動します（既定ポート 8787）。インストールせずに試すにはデモをご利用ください。

## 技術資料（中国語）

[Database](docs/database-architecture.md) · [Accounts](docs/account-service.md) · [Ledger, rules & health](docs/ledger-rules-and-health.md) · [Tests](docs/verification-recipes.md) · [Release workflow](docs/release-process.md) · [Changelog](CHANGELOG.md)

## ライセンス

[CC BY-NC-SA 4.0](LICENSE) · 表示・非営利・継承。
