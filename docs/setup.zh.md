# LedgerFlow · 部署与维护

[简体中文](setup.zh.md) · [English](setup.en.md) · [日本語](setup.ja.md) · [Español](setup.es.md)

[返回项目](../README.md) · [docker-compose.yml](../docker-compose.yml) · [.env.example](../.env.example)

## 首次启动

安装 Git 和带 Compose 插件的 Docker，然后获取项目。

```bash
git clone https://github.com/tempppw01/ledgerflow.git
cd ledgerflow
```

在项目根目录新建 .env，为 LEDGERFLOW_API_TOKEN 设置独立的长随机值。它保护管理接口，不是登录密码。不要提交 .env 或 data/。

使用 MySQL 时，首次启动前在 .env 配置 MYSQL_HOST、MYSQL_PORT、MYSQL_USER、MYSQL_PASSWORD、MYSQL_DATABASE 和 MYSQL_SSL。主机地址必须能从容器访问。

```bash
docker compose up -d
```

打开 http://localhost:18080 。个人使用建议选择 SQLite。首次初始化后，数据库选择保存在 data/database-provider.json。切换数据库需迁移数据，直接修改环境变量不会迁移账本。

## 账号与访问

默认 first-user 仅允许创建第一个账号。先在受信任的网络完成注册，再开放访问。LEDGERFLOW_REGISTRATION_MODE 可设为 open 或 closed。使用 HTTPS 反向代理时设置 LEDGERFLOW_COOKIE_SECURE=true。

## 数据与备份

Compose 将 ./data 挂载到 /app/data。Railway 也需挂载同一路径的持久卷并设置 LEDGERFLOW_API_TOKEN。SQLite 账本默认位于该目录的 ledgerflow.sqlite；使用 MySQL 还要单独备份数据库。

升级前导出 JSON 并在独立实例试恢复。可选 WebDAV、阿里云 OSS 或 S3 兼容存储；建议通过 LEDGERFLOW_WEBDAV_ALLOWED_HOSTS 限制目标。浏览器缓存不能替代备份。

## 升级与验证

Compose 使用 latest 镜像。备份完成后，拉取镜像并重建服务。登录后核对账户余额和最近一笔交易。

```bash
docker compose pull
docker compose up -d
docker compose ps
```

在已安装依赖的源码目录验证本地修改：

```bash
npm run test:all
npm run build
npm run lint
```

## 常见问题

**重启后又要求初始化？** 先检查数据卷和权限，不要重建空库。**看不到注册入口？** 检查注册模式和是否已有账号。**忘记密码？** 自托管实例需配置邮件服务和 LEDGERFLOW_APP_URL 才能发送重置链接。
