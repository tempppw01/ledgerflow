# LedgerFlow · Instalación y mantenimiento

[简体中文](setup.zh.md) · [English](setup.en.md) · [日本語](setup.ja.md) · [Español](setup.es.md)

[Volver al proyecto](../README.es.md) · [docker-compose.yml](../docker-compose.yml) · [.env.example](../.env.example)

## Primer inicio

Instala Git y Docker con el complemento Compose y clona el repositorio.

```bash
git clone https://github.com/tempppw01/ledgerflow.git
cd ledgerflow
```

Crea .env en la raíz y asigna a LEDGERFLOW_API_TOKEN un valor aleatorio largo y único. Protege las rutas administrativas y no es tu contraseña. No subas .env ni data/ al repositorio.

Para MySQL, configura MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE y MYSQL_SSL en .env antes del primer inicio. El contenedor debe poder acceder al servidor de base de datos.

```bash
docker compose up -d
```

Abre http://localhost:18080 y elige SQLite para una instalación personal sencilla. La elección queda registrada en data/database-provider.json. Cambiar una variable de entorno no migra los datos existentes.

## Registro y acceso

La opción predeterminada first-user solo admite el primer registro. Crea tu cuenta en una red de confianza antes de publicar el servicio. LEDGERFLOW_REGISTRATION_MODE admite open y closed. Con un proxy HTTPS, usa LEDGERFLOW_COOKIE_SECURE=true.

## Datos y copias de seguridad

Compose monta ./data en /app/data. En Railway, monta allí un volumen persistente y configura LEDGERFLOW_API_TOKEN. SQLite usa ledgerflow.sqlite en ese directorio. Si usas MySQL, haz también una copia de la base de datos.

Antes de actualizar, exporta un archivo JSON y prueba su restauración en otra instancia. Puedes usar WebDAV, Alibaba Cloud OSS o almacenamiento compatible con S3. Limita los destinos con LEDGERFLOW_WEBDAV_ALLOWED_HOSTS. La caché del navegador no sustituye una copia.

## Actualización y pruebas

Compose usa la imagen latest. Tras la copia, descarga la imagen y vuelve a crear el servicio. Inicia sesión y comprueba los saldos y el último movimiento.

```bash
docker compose pull
docker compose up -d
docker compose ps
```

Para verificar los cambios locales con las dependencias instaladas:

```bash
npm run test:all
npm run build
npm run lint
```

## Solución de problemas

**¿Vuelve a aparecer la configuración inicial?** Revisa el volumen y sus permisos antes de reinicializar. **¿No puedes registrarte?** Comprueba el modo de registro y los usuarios existentes. **¿No recibes el correo de recuperación?** Configura SMTP y LEDGERFLOW_APP_URL.
