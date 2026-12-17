# Mongo sin contraseña (Compass): dev, staging y producción

Para quien entra a Mongo con un editor y no corre los proyectos. Se usa la misma sesión de `get-token` que el resto del equipo: MFA, 12 horas y sin contraseña de Mongo.

## Una sola vez

1. Instalar Node 16 y, en esta carpeta, `npm install`.
2. Crear el `.env` de este repo con tu access key y tu MFA (ver `README.md`).
3. Instalar [MongoDB Compass](https://www.mongodb.com/try/download/compass). Robo 3T no sirve: no soporta autenticación AWS.
4. **Rápido:** en Compass, menú *Connections → Import Saved Connections*, elegir el archivo `compass-connections.json` (se comparte aparte, no está en el repo) e importar. Crea las 18 conexiones de abajo como favoritas; el nombre de cada una lleva las bases que tiene adentro. En prod, el nombre de cada cluster lleva sus tenants: escribís el tenant (por ejemplo `aoc2`) en el buscador de la barra lateral y aparece su cluster (`prod-7 · …`); al conectarte, el mismo buscador filtra las bases. Cada conexión tiene un `id` fijo, así que importar una versión nueva del archivo la actualiza en vez de duplicarla. Si antes las creaste a mano o con otro archivo, borrá esas.
   **A mano:** crear una conexión por cada línea de las tablas de abajo que necesites (New connection → pegar la URI → Save as favorite). En **Authentication** tiene que figurar **AWS IAM** con los campos de access key vacíos.

### Dev, staging y shared

| Conexión | Bases adentro | URI |
|---|---|---|
| dev | dev | `mongodb+srv://client-dev.xmzbf.mongodb.net/dev?authSource=%24external&authMechanism=MONGODB-AWS` |
| staging | aoc, demo, pineapplelab, staging, testing | `mongodb+srv://client-staging.zcbu5.mongodb.net/staging?authSource=%24external&authMechanism=MONGODB-AWS` |
| shared | backoffice-dev, backoffice-staging, backoffice-production, config-dev, config-staging, config-production | `mongodb+srv://shared.agbfs3.mongodb.net/?authSource=%24external&authMechanism=MONGODB-AWS` |

En `shared` solo ves las bases a las que tenés acceso: hoy los `backoffice-*`. Los `config-*` no están dados a las personas.

### Producción

Datos reales de pacientes (PHI). Entrás con lectura y escritura, y cada cosa que hacés queda en el log de Atlas con tu nombre. Usalo solo para soporte o diagnóstico.

Una conexión por cluster. En los multitenant, desde Compass se ven las bases de todos sus tenants (cada base se llama como el tenant). Para buscar en qué cluster está un tenant, usá la columna **Tenants** (Ctrl+F).

| Cluster | Tenants (bases) | URI |
|---|---|---|
| production-1 | anchormi, athome, caregiverpro, codpa, excellent, heritagenj, link, lybl, nohr, nyhc, seniorhelperspa1, seniorhelperspa2, stayathome, ultracare, vital | `mongodb+srv://mt-production-1.6w7kqq.mongodb.net/?authSource=%24external&authMechanism=MONGODB-AWS` |
| production-2 | abj, bhrags, bryanskilled, chericare, citadel, constantcare, h2h, harbor, haven, individual, ladorch, pearl, primeassisted, sundance, tol | `mongodb+srv://mt-production-2.1zp4kg.mongodb.net/?authSource=%24external&authMechanism=MONGODB-AWS` |
| production-3 | aj, angelcare, bayshore, benevolent, caringhome, castlerock, citadelnj, crown, harperdavis, joyful, mrsg, peoplecare, preview, responsible, saunified | `mongodb+srv://mt-production-3.kb9awu.mongodb.net/?authSource=%24external&authMechanism=MONGODB-AWS` |
| production-4 | affinity, anchoracd, aoc1, dailydove, fourseasons, hih, humancare, lg, modern, mourningdove, pademo, platinum, primarycare, risingstars, ultimate | `mongodb+srv://mt-production-4.hk5uob.mongodb.net/?authSource=%24external&authMechanism=MONGODB-AWS` |
| production-5 | advanced, agapeslove, aplus, caringconnections, connectedhc, friendsfamily, gr, highstandard, incare, lifecare, reliance, suma, sunray, trivium, ujc | `mongodb+srv://mt-production-5.2l2qte.mongodb.net/?authSource=%24external&authMechanism=MONGODB-AWS` |
| production-6 | allhealth, arista, avondale, bh, bwell, countrywide, ezliving, fb, magic, nfg, pellacare, pellacare2, regency, silver, swift | `mongodb+srv://mt-production-6.hyph54.mongodb.net/?authSource=%24external&authMechanism=MONGODB-AWS` |
| production-7 | aidesathome, allathome, aoc2, arum, betterlifepa, bnv, carelink, circleofhope, familycares, hislovinghands, np, paragonhc, saferhc, welcomecare, youareloved | `mongodb+srv://mt-production-7.1ac0ej.mongodb.net/?authSource=%24external&authMechanism=MONGODB-AWS` |
| production-8 | advent, anchoroh, angeltouch, arvut, blossom, countrywidenj, fhch, goldenheart, nj, seniorhelpersnj, sparknj, tah, vitalhc, youfirst | `mongodb+srv://mt-production-8.ombqh5.mongodb.net/?authSource=%24external&authMechanism=MONGODB-AWS` |
| client-acd | acd | `mongodb+srv://client-acd.mo04t.mongodb.net/acd?authSource=%24external&authMechanism=MONGODB-AWS` |
| client-anchor | anchor | `mongodb+srv://client-anchor.tad96.mongodb.net/anchor?authSource=%24external&authMechanism=MONGODB-AWS` |
| client-attending | attending | `mongodb+srv://client-attending.abk8r.mongodb.net/attending?authSource=%24external&authMechanism=MONGODB-AWS` |
| client-hcs | hcs | `mongodb+srv://client-hcs.5rj5s.mongodb.net/hcs?authSource=%24external&authMechanism=MONGODB-AWS` |
| client-marks | marks | `mongodb+srv://client-marks.tmspm.mongodb.net/marks?authSource=%24external&authMechanism=MONGODB-AWS` |
| client-quality | quality | `mongodb+srv://client-quality.aotkb.mongodb.net/quality?authSource=%24external&authMechanism=MONGODB-AWS` |
| client-ultimatecare | ultimatecare | `mongodb+srv://client-ultimatecare.iwf2t.mongodb.net/ultimatecare?authSource=%24external&authMechanism=MONGODB-AWS` |

La lista sale de Terraform (`infrastructure/terraform/v2_production.tf`, `module.multitenant_production` y los `client-*` dedicados). Si se suma un tenant o un cluster, hay que actualizar esta tabla y el `compass-connections.json` que se comparte fuera del repo (mismos nombres; el `id` de cada conexión es fijo por nombre de cluster, así el import reemplaza).

## Cada día

Doble clic en `mongo-compass.cmd`: pide el código del MFA y abre Compass. La sesión dura 12 horas.

## Si falla

- **`Could not load credentials from any providers`:** Compass lee `~/.aws/credentials` una sola vez y lo guarda hasta que se cierra. Si estaba abierto antes de `get-token` (o desde el día anterior), sigue con la sesión vieja o sin ninguna. Cerralo del todo (también desde el Administrador de tareas si quedó `MongoDBCompass.exe`) y abrilo de nuevo, o usá `mongo-compass.cmd`.

| Error | Qué hacer |
|---|---|
| `Authentication failed` | La sesión venció o Compass quedó con la anterior: cerrar Compass y volver a abrirlo con `mongo-compass.cmd` |
| `not authorized on <base>` | Esa base no está en tu acceso (por ejemplo, `config-production`). Pedirlo a Leandro |
| `No MFA session` | Código MFA mal escrito o vencido: volver a correrlo |

Staging y producción tienen datos de pacientes (PHI): no copiar datos fuera de la base (capturas, planillas, chats).
