# LedgerFlow · 導入と運用

[简体中文](setup.zh.md) · [English](setup.en.md) · [日本語](setup.ja.md) · [Español](setup.es.md)

[プロジェクトに戻る](../README.ja.md) · [docker-compose.yml](../docker-compose.yml) · [.env.example](../.env.example)

## 初回起動

Git と Compose プラグイン付きの Docker を用意し、リポジトリを取得します。

```bash
git clone https://github.com/tempppw01/ledgerflow.git
cd ledgerflow
```

ルートに .env を作成し、LEDGERFLOW_API_TOKEN に十分長いランダムな値を設定します。管理 API 用であり、ログインパスワードではありません。.env と data/ はコミットしないでください。

MySQL の場合は初回起動前に .env で MYSQL_HOST、MYSQL_PORT、MYSQL_USER、MYSQL_PASSWORD、MYSQL_DATABASE、MYSQL_SSL を設定します。コンテナから接続できるホストを指定してください。

```bash
docker compose up -d
```

http://localhost:18080 を開きます。個人利用には SQLite が手軽です。選択は data/database-provider.json に保存されます。環境変数を変更するだけでは帳簿は移行されません。

## 登録とアクセス

既定の first-user では最初の 1 人だけ登録できます。公開前に信頼できるネットワークで登録してください。LEDGERFLOW_REGISTRATION_MODE は open または closed に変更できます。HTTPS プロキシを使う場合は LEDGERFLOW_COOKIE_SECURE=true にします。

## 保存とバックアップ

Compose は ./data を /app/data にマウントします。Railway でも同じ場所に永続ボリュームを割り当て、LEDGERFLOW_API_TOKEN を設定します。SQLite の既定ファイルは ledgerflow.sqlite です。MySQL は別途バックアップします。

更新前に JSON をエクスポートし、別環境で復元を試してください。WebDAV、Alibaba Cloud OSS、S3 互換ストレージにも対応します。LEDGERFLOW_WEBDAV_ALLOWED_HOSTS で宛先を制限できます。ブラウザのキャッシュはバックアップではありません。

## 更新と確認

Compose は latest イメージを使います。バックアップ後、イメージを取得してサービスを再作成します。ログイン後に残高と直近の取引を確認してください。

```bash
docker compose pull
docker compose up -d
docker compose ps
```

依存関係をインストールした開発環境では次のコマンドで検証します。

```bash
npm run test:all
npm run build
npm run lint
```

## よくある問題

**初期設定に戻る場合**：再初期化する前にボリュームと権限を確認します。**登録できない場合**：登録モードと既存ユーザーを確認します。**再設定メールが届かない場合**：SMTP と LEDGERFLOW_APP_URL を設定してください。
