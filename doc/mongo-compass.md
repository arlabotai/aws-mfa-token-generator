# Mongo de dev y staging sin contraseña (Compass)

Para quien entra a Mongo con un editor y no corre los proyectos. Se usa la misma sesión de `get-token` que el resto del equipo: MFA, 12 horas y sin contraseña de Mongo.

## Una sola vez

1. Instalar Node 16 y, en esta carpeta, `npm install`.
2. Crear el `.env` de este repo con tu access key y tu MFA (ver `README.md`).
3. Instalar [MongoDB Compass](https://www.mongodb.com/try/download/compass). Robo 3T no sirve: no soporta autenticación AWS.
4. En Compass, crear una conexión por cada línea de abajo (New connection → pegar la URI → Save as favorite). En **Authentication** tiene que figurar **AWS IAM** con los campos de access key vacíos.

| Conexión | URI |
|---|---|
| dev | `mongodb+srv://client-dev.xmzbf.mongodb.net/dev?authSource=%24external&authMechanism=MONGODB-AWS` |
| backoffice dev | `mongodb+srv://shared.agbfs3.mongodb.net/backoffice-dev?authSource=%24external&authMechanism=MONGODB-AWS` |
| staging (todos los tenants) | `mongodb+srv://client-staging.zcbu5.mongodb.net/staging?authSource=%24external&authMechanism=MONGODB-AWS` |
| backoffice staging | `mongodb+srv://shared.agbfs3.mongodb.net/backoffice-staging?authSource=%24external&authMechanism=MONGODB-AWS` |

En staging, una sola conexión alcanza: desde Compass se ven las bases de todos los tenants (`staging`, `demo`, `aoc`, `testing`, …).

## Cada día

Doble clic en `mongo-compass.cmd`: pide el código del MFA y abre Compass. La sesión dura 12 horas.

## Si falla

- **`Could not load credentials from any providers`:** Compass lee `~/.aws/credentials` una sola vez y lo guarda hasta que se cierra. Si estaba abierto antes de `get-token` (o desde el día anterior), sigue con la sesión vieja o sin ninguna. Cerralo del todo (también desde el Administrador de tareas si quedó `MongoDBCompass.exe`) y abrilo de nuevo, o usá `mongo-compass.cmd`.

| Error | Qué hacer |
|---|---|
| `Authentication failed` | La sesión venció o Compass quedó con la anterior: cerrar Compass y volver a abrirlo con `mongo-compass.cmd` |
| `not authorized on <base>` | Esa base no está en tu acceso (por ejemplo, prod). Pedirlo a Leandro |
| `No MFA session` | Código MFA mal escrito o vencido: volver a correrlo |

Staging tiene datos de pacientes (PHI): no copiar datos fuera de la base (capturas, planillas, chats).
