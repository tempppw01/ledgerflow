# LedgerFlow

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [Español](README.es.md)

Gestor de finanzas personales para tu propio servidor. Reúne extractos de WeChat Pay y Alipay, concilia saldos y consulta los próximos cobros de suscripciones.

**[Probar la demo](https://ledgerflow.shuaihong.fun)** · [Instalación y copias](docs/setup.es.md) · [Versiones](https://github.com/tempppw01/ledgerflow/releases)

![LedgerFlow · Resumen](docs/images/screenshot-1.png)

Entra en modo demo y carga los datos de ejemplo sin registrarte. Las capturas usan esos mismos datos. Al recargar o iniciar sesión se borra la demo. Las cotizaciones y los tipos de cambio pueden consultar servicios externos.

## Del registro al análisis

- **Conciliación.** Revisa los duplicados al importar y filtra por fecha, cuenta o categoría. Distingue reembolsos, transferencias y pagos de deuda.
- **Organización.** Crea «Almuerzo» dentro de «Comidas» y usa una etiqueta para agrupar gastos de un viaje en distintas categorías. Las sugerencias de bancos solo ayudan a escribir el nombre; no conectan con tu banco.
- **Planificación.** Consulta presupuestos por categoría, cobros periódicos, cuotas de préstamos y patrimonio neto. Busca acciones y fondos por nombre para seguir su evolución.
- **Cuenta y seguridad.** Inicia sesión con claves de acceso WebAuthn guardadas en 1Password, el Llavero de iCloud u otro gestor de contraseñas, manteniendo la contraseña para recuperación y gestión.
- **IA opcional.** Configura un proveedor compatible con OpenAI para registrar gastos por chat, leer recibos o resumir movimientos. La recuperación opcional admite modelos de embeddings y reranking de Jina. Revisa los datos enviados, las respuestas y la hora de las cotizaciones.

| Movimientos                                                       | Cuentas y categorías                                               |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![LedgerFlow · Movimientos](docs/images/screenshot-2.png)         | ![LedgerFlow · Cuentas y categorías](docs/images/screenshot-3.png) |
| **Análisis financiero**                                           | **Inversiones**                                                    |
| ![LedgerFlow · Análisis financiero](docs/images/screenshot-4.png) | ![LedgerFlow · Inversiones](docs/images/screenshot-5.png)          |

## Instalación y copias

[Docker Compose · SQLite / MySQL · Railway](docs/setup.es.md)

En el archivo `.env` de la raíz, asigna un valor aleatorio largo a `LEDGERFLOW_API_TOKEN` y ejecuta:

```bash
docker compose up -d
```

Abre http://localhost:18080 y elige SQLite para una instalación personal sencilla. La elección queda registrada en data/database-provider.json. Cambiar una variable de entorno no migra los datos existentes.

## Desarrollo local

Necesitas Node.js 22 o posterior (se recomienda 24) y npm. Desde la raíz del repositorio:

```bash
git clone https://github.com/tempppw01/ledgerflow.git
cd ledgerflow
npm ci
npm run dev
```

Abre la URL indicada en la terminal. El servidor de desarrollo lee .env e inicia la API local en el puerto 8787 de forma predeterminada. Para probar sin instalar, usa la demo.

## Documentación técnica en chino

[Database](docs/database-architecture.md) · [Accounts](docs/account-service.md) · [Ledger, rules & health](docs/ledger-rules-and-health.md) · [Tests](docs/verification-recipes.md) · [Release workflow](docs/release-process.md) · [Changelog](CHANGELOG.md)

## Licencia

[CC BY-NC-SA 4.0](LICENSE) · Atribución, uso no comercial y compartir igual.
