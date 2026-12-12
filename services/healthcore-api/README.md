# HealthCore API y portal

Este servicio es el backend propio de HealthCore. Usa FastAPI, autenticación JWT con TinyDB e inventario en PostgreSQL mediante SQLModel. El portal web está en `uis/talent-pipeline-tracker` y también contiene el Talent Tracker, que consume una API externa. **La API externa y la API de HealthCore son distintas; configura sus URLs por separado.**

## Requisitos

- Git.
- [uv](https://docs.astral.sh/uv/getting-started/installation/) y Python 3.11 o superior.
- Node.js 20.9 o superior y npm (requeridos por Next.js 16).
- Una terminal. Los comandos siguientes son para Linux/macOS, incluido Codespaces.

## Clonar el monorepo

Reemplaza `<URL_DEL_REPOSITORIO>` con la URL de tu repositorio (HTTPS o SSH):

```bash
git clone <URL_DEL_REPOSITORIO>
cd <nombre-de-la-carpeta-clonada>
```

El backend y el frontend se instalan por separado; no hay un comando `npm` global para ejecutar todo el monorepo.

## Configurar y arrancar

### 1. Preparar la API

En la primera terminal, desde la raíz del repositorio:

```bash
cd services/healthcore-api
uv sync --locked
uv run --locked python -c "from passlib.hash import bcrypt; print(bcrypt.get_backend())"
```

`uv sync --locked` crea o actualiza `.venv` a partir de `uv.lock`. La comprobación del hash debe imprimir `bcrypt`. Ejecuta los comandos del backend con `uv run --locked` para usar ese entorno.

Crea `services/healthcore-api/.env` (junto a `pyproject.toml`) y añade la configuración indicada en [Variables de entorno](#variables-de-entorno). El archivo `.env` contiene secretos: no lo subas al repositorio ni compartas su contenido.

Inicia la API:

```bash
uv run --locked uvicorn app.main:app --reload
```

Déjala ejecutándose en esta terminal. La API queda en <http://127.0.0.1:8000>, la documentación interactiva en <http://127.0.0.1:8000/docs> y ReDoc en <http://127.0.0.1:8000/redoc>.

### 2. Configurar y arrancar el portal

Abre una segunda terminal desde la raíz del repositorio:

```bash
cd uis/talent-pipeline-tracker
npm ci
```

Crea `uis/talent-pipeline-tracker/.env.local` y añade las variables del frontend indicadas abajo. Después ejecuta:

```bash
npm run dev
```

Abre <http://localhost:3000/login> para ingresar o registrarte. Después de iniciar sesión, el portal incluye el pipeline de talentos, el directorio de proveedores y el análisis de incidentes.

Para abrir la landing o el formulario «Solicitar atención», inicia el [sitio público](../../uis/website/README.md) en otra terminal desde la raíz:

```bash
npm --prefix uis/website ci
npm run serve:website
```

La aplicación pública escucha en <http://localhost:4173> y ofrece las rutas `/`, `/en`, `/care-request` y `/en/care-request`. Las URL históricas de la landing y del formulario redirigen allí a sus rutas actuales.

### 3. Crear la cuenta administradora inicial

La forma recomendada es la herramienta de terminal. Detén temporalmente el servidor API (Ctrl+C) para evitar que dos procesos locales escriban TinyDB a la vez y, desde `services/healthcore-api`, ejecuta:

```bash
uv run --locked python -m scripts.manage_admin
```

La herramienta muestra primero las cuentas y perfiles existentes, sin revelar hashes ni contraseñas. Si aún no hay admin, pide el correo y solicita la contraseña de forma oculta (mínimo 12 caracteres). Si el correo ya pertenece a una cuenta, pide confirmación antes de promoverla y cambiar la contraseña. Si ya existe cualquier administrador, termina sin modificar cuentas ni credenciales. Al terminar, vuelve a iniciar la API con `uv run --locked uvicorn app.main:app --reload` y entra al portal con esa cuenta.

El registro público siempre crea usuarios regulares. Los usuarios regulares solo pueden gestionar su propio perfil; únicamente un administrador puede consultar y administrar las cuentas y perfiles de otras personas. También existe un bootstrap opcional al iniciar la API mediante variables de entorno; no lo combines con secretos guardados en el repositorio.

## Variables de entorno

La API y el portal privado tienen configuraciones independientes. Las variables del backend van en `services/healthcore-api/.env`; las que comienzan con `NEXT_PUBLIC_` van en `uis/talent-pipeline-tracker/.env.local`. En los ejemplos, reemplaza los valores de muestra en tu propia máquina. No uses secretos de ejemplo en producción.

### Backend: `services/healthcore-api/.env`

```dotenv
HEALTHCORE_JWT_SECRET=REEMPLAZA_POR_UN_SECRETO_ALEATORIO_LARGO
ACCESS_TOKEN_EXPIRE_MINUTES=30
HEALTHCORE_FRONTEND_URL=http://localhost:3000

# Opcionales: correo transaccional mediante Resend
RESEND_API_KEY=
RESEND_FROM_EMAIL=

# Opcionales: bootstrap automático del primer administrador al arrancar
# HEALTHCORE_BOOTSTRAP_ADMIN_EMAIL=admin@tu-dominio.example
# HEALTHCORE_BOOTSTRAP_ADMIN_PASSWORD=REEMPLAZA_POR_UNA_CONTRASENA_LARGA

# Opcional: ruta personalizada para el archivo de TinyDB
# HEALTHCORE_DB_PATH=/ruta/local/healthcore.json
```

| Variable | Obligatoria | Uso |
| --- | --- | --- |
| `HEALTHCORE_JWT_SECRET` | Sí | Secreto fuerte que firma los tokens. Genera uno localmente con `uv run --locked python -c 'import secrets; print(secrets.token_urlsafe(48))'` y pega el resultado como valor. No publiques ni reutilices el valor del ejemplo. El backend también admite `SECRET_KEY` como alternativa heredada, pero si ambas están definidas prevalece `HEALTHCORE_JWT_SECRET`. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | Duración del token de acceso; por defecto, 30 minutos. También se reconoce `HEALTHCORE_ACCESS_TOKEN_MINUTES` como nombre alternativo heredado. |
| `HEALTHCORE_FRONTEND_URL` | No en desarrollo local | Único origen del frontend, sin ruta final; por defecto `http://localhost:3000`. Se usa tanto para el permiso CORS como para construir enlaces de restablecimiento de contraseña. Configura el origen del portal privado. El formulario público funciona localmente sin llamar a FastAPI. |
| `RESEND_API_KEY` | No | Clave privada de Resend. Necesaria para enviar emails de notificación y recuperación de contraseña. |
| `RESEND_FROM_EMAIL` | No | Dirección remitente verificada en Resend. Configúrala junto con la clave anterior. Si falta cualquiera de las dos, el envío se omite. |
| `HEALTHCORE_BOOTSTRAP_ADMIN_EMAIL` | No | Correo para crear automáticamente el primer admin al arrancar la API. Se recomienda usar `scripts.manage_admin` en vez de almacenar credenciales en el `.env`. |
| `HEALTHCORE_BOOTSTRAP_ADMIN_PASSWORD` | No | Contraseña para el bootstrap automático. Debe definirse junto con el email; el bootstrap no altera una instalación que ya tenga admin. Mantén este secreto fuera de Git. |
| `HEALTHCORE_DB_PATH` | No | Ruta alternativa del archivo JSON de TinyDB. Si se omite, se usa `services/healthcore-api/data/healthcore.json`. |

Genera el secreto sin mostrar ni guardar el resultado en documentación:

```bash
uv run --locked python -c 'import secrets; print(secrets.token_urlsafe(48))'
```

Resend es opcional para ejecutar el portal y registrar/iniciar sesión. Sin ambas variables de Resend no se enviarán emails de alta, acceso ni recuperación de contraseña; por ello, para probar el restablecimiento de contraseña por email, configura una cuenta de Resend y un remitente verificado.

### Frontend: `uis/talent-pipeline-tracker/.env.local`

```dotenv
# API propia de HealthCore (no es la API del Talent Tracker)
HEALTHCORE_API_URL=http://127.0.0.1:8000

# API externa independiente, usada por la sección Talent Tracker
NEXT_PUBLIC_API_URL=https://playground.4geeks.com/tracker/api/v1
```

| Variable | Uso |
| --- | --- |
| `HEALTHCORE_API_URL` | Origen de FastAPI que usa el servidor Next.js. Por defecto es `http://127.0.0.1:8000`. El navegador consulta la API mediante `/api/healthcore` en el origen del portal. |
| `NEXT_PUBLIC_API_URL` | URL base de la API externa del Talent Tracker. No la cambies para apuntar a HealthCore; ambas aplicaciones tienen datos y endpoints distintos. La URL indicada es la de desarrollo usada por este proyecto. |

Reinicia `npm run dev` después de modificar `.env.local`, porque Next.js carga estas variables al arrancar.

## Rutas principales de la API

Los esquemas y ejemplos completos están disponibles en `/docs` mientras la API esté activa.

- `POST /users`: registro público; acepta un perfil inicial opcional y asigna el rol `user`.
- `GET /users`: lista usuarios, solo para admin. `GET /users/{id}`: propietario o admin.
- `PUT /users/{id}` y `DELETE /users/{id}`: propietario o admin; solo admin puede cambiar roles o estado de otras cuentas. La eliminación también elimina el perfil asociado.
- `POST /auth/login`, `GET /auth/me`, `POST /auth/forgot-password`, `POST /auth/reset-password` y `POST /auth/change-password`: inicio de sesión, cuenta y recuperación.
- `POST /auth/reset-password/validate` con `{ "token": "..." }`: comprueba si el enlace sigue vigente sin consumirlo; devuelve 400 si ha caducado o ya se utilizó. El restablecimiento vuelve a validar el token al guardar la contraseña.
- `GET`, `POST` y `PUT /profiles/me`: consultar, crear o actualizar el perfil de la cuenta autenticada.
- `/profiles/{user_id}`: operaciones por usuario protegidas; el propietario gestiona su perfil y admin puede gestionar perfiles de cualquier cuenta. Crear un perfil ajeno requiere admin.
- `GET /health`: verificación básica de disponibilidad.
- `POST /api/incidents`: registra una incidencia autenticada con `title`, `description`, `category`, `origin` y `branch`; devuelve el ticket creado con estado `open`. Los errores de campo responden 400. La sede es obligatoria incluso para incidencias internas; usa `central` cuando no corresponda otra sede. No incluyas datos identificativos de pacientes.
- `PATCH /api/incidents/{id}/status` acepta únicamente `{ "status": "<nuevo_estado>" }`. Permite `open` → `in_progress` o `discarded`, y `in_progress` → `resolved` o `discarded`; `resolved` y `discarded` son finales. Las transiciones inválidas responden 400 con el campo `status`, los tickets inexistentes 404 y las válidas actualizan `updated_at` en UTC sin alterar otros campos.

## Inventario de suministros médicos

TinyDB sigue autenticando las cuentas del portal. PostgreSQL almacena los suministros médicos, las entregas y los consumos, y aplica las claves foráneas hacia el suministro. FastAPI usa una sesión SQLModel por petición y crea las tablas de inventario en su ciclo de inicio. El alcance de este hito es el stock por suministro. Cada movimiento registra la clínica (1–12), y cada suministro registra el país (`US` o `UK`). [Briefing oficial de HealthCore](https://github.com/4GeeksAcademy/ai-engineering-syllabus/blob/main/content/contexts/05-backend-development/healthcore-BRIEFING.es.md)

Configura `DATABASE_URL` con la URI PostgreSQL del entorno de desarrollo de Supabase. Para Supabase, el hito utiliza la URI del **Transaction pooler**; conserva los parámetros de conexión indicados por el proveedor. Las rutas de cuentas y la disponibilidad básica de FastAPI siguen operativas cuando esa variable falta. Las peticiones autenticadas de inventario reciben `503` hasta configurar la conexión.

Ejecuta estos comandos desde `services/healthcore-api/` para instalar las dependencias e iniciar la API.

```bash
uv sync --locked
uv run --locked uvicorn app.main:app --reload
```

Abre `http://127.0.0.1:8000/docs`, inicia sesión con una cuenta existente en `POST /auth/login` y usa **Authorize** con el valor de `access_token`. Las seis rutas de inventario requieren el JWT de HealthCore.

| Método y ruta | Resultado |
| --- | --- |
| `GET /inventory/products` | Catálogo de suministros con stock calculado. |
| `POST /inventory/products` | Alta de suministro con stock cero (`201`). |
| `GET /inventory/products/{id}` | Un suministro con su stock actual. |
| `POST /inventory/orders/inbound` | Registro de una entrega de proveedor (`201`). |
| `POST /inventory/orders/outbound` | Registro de un consumo clínico o descarte por caducidad (`201`). |
| `GET /inventory/orders` | Entregas y consumos en orden descendente de fecha, con `type`, `user_uuid` y los datos del suministro. |

El stock se calcula como entregas menos consumos. Al registrar un movimiento, PostgreSQL bloquea el suministro durante la transacción. El servidor comprueba el stock después de adquirir el bloqueo y rechaza con `400` las salidas insuficientes. Los IDs de suministro inexistentes devuelven `404` y los SKU repetidos, `409`. Los schemas de entrada validan las cantidades y rechazan campos como `current_stock` y `user_uuid`. La API deriva el UUID del ID y la fecha de creación de la cuenta autenticada de TinyDB, de modo que conserva la identidad si cambia el correo y distingue una cuenta nueva que reutiliza el mismo ID.

### Ejemplos para Swagger

Usa este cuerpo en `POST /inventory/products` para crear un suministro.

```json
{
  "name": "Guantes de nitrilo para demostración",
  "sku": "HCR-PPE-DEMO",
  "category": "ppe",
  "unit": "box",
  "country": "US"
}
```

Usa en ambos movimientos el `id` devuelto al crear el suministro. Registra la entrega en `POST /inventory/orders/inbound`.

```json
{"supply_id": 1, "quantity": 100, "clinic_id": 1, "vendor_name": "Proveedor de demostración"}
```

Registra el consumo en `POST /inventory/orders/outbound`.

```json
{"supply_id": 1, "quantity": 30, "clinic_id": 1, "consumption_type": "clinical_use"}
```

`GET /inventory/products/1` muestra un stock de 70 para ese suministro. Si intentas un consumo de 80, la API devuelve `400` y el stock sigue en 70.

### Datos semilla y pruebas

Ejecuta el seed desde el módulo backend con el ID de una cuenta activa de TinyDB.

```bash
uv run --locked python -m scripts.seed_inventory --user-id 1
```

El seed incorpora seis suministros, cuatro entregas y tres consumos, incluidos eventos de consumo clínico y caducidad. Repetir el comando conserva los registros existentes y añade solo los datos de demostración faltantes. En un catálogo nuevo, los stocks netos de `HCR-PPE-001`, `HCR-PPE-002` y `HCR-DIAG-002` son 120, 75 y 40. Los otros tres suministros empiezan en cero.

Configura `HEALTHCORE_TEST_DATABASE_URL` con una URI PostgreSQL de pruebas desechable para incluir los casos de integración.

```bash
uv run --locked pytest -q
```

Las pruebas usan TinyDB temporal y crean esquemas PostgreSQL separados para las pruebas de inventario. Si falta la URI de pruebas, se omiten los casos que requieren PostgreSQL.

## Incident Analysis: ejecución local

El briefing suministrado por el usuario define nueve columnas exactas: `incident_id,date,clinic_id,country,category,description,status,patient_id,satisfaction_score`. Se utiliza la tabla de aceptación de **100** filas; la introducción menciona 1.000, pero no corresponde al dataset de aceptación. El archivo de briefing no estaba en este checkout; su contenido fue proporcionado directamente durante la implementación.

El servicio real está en `services/healthcore-api` (no `services/api`). Se reutiliza FastAPI y la autenticación JWT existentes.

### Arquitectura y reglas

`app/schemas/incidents.py` centraliza `IncidentRecord`, `SatisfactionSummary`, `ValidationSummary`, `AnalysisResult`, `AnalysisAPIResponse` y `ExportState`, con Pydantic v2. Valida IDs ASCII de seis dígitos, fecha ISO/calendario, doce clínicas y país compatible, cinco categorías, tres estados, descripción de al menos cinco caracteres y satisfacción entera 1–5 obligatoria en cerrados. Las validaciones cruzadas se ejecutan por campo para recoger errores independientes incluso si otro campo falla.

`app/services/incident_analysis.py` itera CSV UTF-8 (BOM permitido), valida cada fila, detecta duplicados normalizados y suma exclusivamente registros válidos. Una fila inválida se cuenta una vez, pero puede contribuir a varias reglas. Las categorías, estados, países y puntuaciones incluyen los valores con conteo cero. `total_records = valid_records + invalid_records`; promedio y distribución de satisfacción solo usan incidentes válidos CLOSED.

`app/services/incident_reporting.py` comparte el informe de consola y exportación `metric,value,percentage` entre CLI y API. Porcentajes de categoría/estado/país: denominador de registros válidos; satisfacción: cerrados con score. Sin denominador, porcentaje 0; sin scores, promedio null/N/A.

### CLI

Desde la raíz del repositorio:

```bash
uv run --locked --project services/healthcore-api python scripts/analyze.py scripts/incidents-healthcore.csv
uv run --locked --project services/healthcore-api python scripts/analyze.py scripts/incidents-healthcore.csv --no-prompt
uv run --locked --project services/healthcore-api python scripts/analyze.py /ruta/a/archivo.csv --export /ruta/nueva/results.csv
uv run --locked --project services/healthcore-api python scripts/analyze.py scripts/incidents-healthcore.csv --json --no-prompt
```

El dataset versionado tiene una única ubicación canónica: `scripts/incidents-healthcore.csv`. No se confirmó su procedencia sintética: no redistribuir su contenido ni crear copias adicionales en Git.

La CLI acepta cualquier ruta. En una terminal interactiva pregunta `¿Deseas exportar los resultados a CSV? [s / n]`; `s` crea `results.csv`. Sin terminal, con `--no-prompt`, `--json` o `--export`, no bloquea esperando entrada. La exportación no sobrescribe archivos existentes. Código 0: análisis completado, aunque incluya registros inválidos; código 2: error operativo. `--max-bytes` permite ajustar el límite de 25.000.000 bytes para procesamiento local de históricos.

### API

| Método y ruta | Comportamiento |
| --- | --- |
| `POST /api/incidents/analyze` | Bearer JWT + multipart `file`; valida CSV, devuelve todos los agregados y guarda el último resultado de la cuenta. |
| `GET /api/incidents/results/export` | Bearer JWT; descarga `results.csv` del último análisis de esa cuenta, sin volver a enviar el CSV. 404 si no existe. |

Los endpoints provisionales `/incidents/analyze` y `/incidents/export` se retiraron; todos los consumidores del repositorio usan las rutas requeridas. Errores: 400 entrada vacía/encoding/CSV/encabezados, 401 autenticación, 404 sin resultados, 413 tamaño excesivo, 415 extensión no CSV, 422 falta archivo o multipart incorrecto, 500 fallo interno sanitizado. Las filas con errores de negocio retornan 200 con sus conteos.

El repositorio TinyDB guarda únicamente un agregado por cuenta, bajo una clave de ID y fecha de creación; esto impide acceder al resultado de otra cuenta o de una cuenta eliminada cuyo ID se reutilice. No hay selector de usuario en el endpoint de exportación. Cargas fallidas conservan el último resultado exitoso.

### Backoffice

El resumen de operaciones está en `/backoffice`, el directorio de proveedores en `/backoffice/suppliers` y la carga, análisis y exportación de CSV en `/backoffice/incidents`. Estas rutas requieren una sesión del portal privado. FastAPI comprueba el token y procesa las operaciones.

### Pruebas y resultados

Desde la raíz del repositorio:

```bash
uv run --locked --project services/healthcore-api python -m pytest services/healthcore-api/tests -q
uv run --locked --project services/healthcore-api python -m compileall -q services/healthcore-api/app scripts/analyze.py
npm --prefix uis/backoffice test
```

**Resultados históricos de la entrega de análisis:** 59 tests Python y 5 frontend pasaron entonces; también pasó un caso de 100.000 filas sintéticas y la descarga verificada coincidió byte por byte con la exportación CLI. Los agregados de aceptación fueron 100/94/6, categorías 30/20/14/17/13, estados 28/52/14, países 61/33, satisfacción 3/5/12/23/9, 52 casos cerrados puntuados y media 3.58. Estas cifras son un registro histórico, no una ejecución actual.

**Registro histórico de validación del monorepo (2026-10-31; previo a la migración de UI):** 76 pruebas backend pasaron con dos avisos deprecados; las 5 pruebas del Backoffice estático y su chequeo de sintaxis pasaron. El typecheck y build de Next pasaron (18 rutas, con aviso de múltiples lockfiles). Estos resultados no validan la nueva ruta React. Consulta [`memory-bank/progress.md`](../../memory-bank/progress.md) para el estado más reciente y no reportes resultados históricos como una ejecución actual.

### Privacidad y límites

No se imprimen valores de origen, filas, IDs, descripciones ni objetos de error Pydantic. Las pruebas usan sentinelas sintéticos y comprueban API, exportación, consola, almacenamiento y logs. El procesamiento es local; no llama a LLMs. El archivo subido puede usar almacenamiento temporal de Starlette durante multipart; se cierra y descarta al terminar. El límite se comprueba después del parsing multipart y también durante el análisis: no es un límite del tráfico recibido por el servidor.

La detección de duplicados conserva hashes de IDs en memoria O(n); no se promete memoria constante para un millón de filas. TinyDB conserva solo agregados, pero sigue siendo almacenamiento local en un único proceso: no se implementaron TTL ni purga de agregados de cuentas eliminadas. Revisar política de retención, límites de petición y persistencia antes de producción. No hay certificación regulatoria. No se requiere Render ni otro proveedor cloud.

## Estructura y persistencia

- `app/api/routes/`: rutas y adaptación HTTP.
- `app/api/deps.py`: dependencias de autenticación y autorización.
- `app/core/`: seguridad y configuración transversal.
- `app/db/`, `app/repositories/`: inicialización y acceso a TinyDB y PostgreSQL.
- `app/models/`, `app/schemas/`: entidades y contratos de entrada/salida.
- `app/services/`: lógica de negocio.
- `scripts/manage_admin.py`: utilidad interactiva de administración inicial.

TinyDB crea el archivo configurado en `HEALTHCORE_DB_PATH` o, por defecto, `data/healthcore.json`. Conserva ese archivo si necesitas mantener las cuentas locales; no lo incluyas en una distribución pública si contiene datos reales. Las contraseñas se almacenan con bcrypt y nunca se devuelven en respuestas de la API.

Este proyecto es una base de desarrollo y no está aprobado para almacenar datos reales de pacientes. Antes de cualquier uso con información sanitaria, se requiere revisión de seguridad y cumplimiento HIPAA/UK GDPR.

Para cargar el catálogo inicial de proveedores, ejecuta `uv run --locked seed` desde `services/healthcore-api` con la API detenida. Si usas una ruta de TinyDB personalizada, pasa `HEALTHCORE_DB_PATH` al comando.

Supplier directory routes under `/suppliers` require a valid HealthCore bearer token for reads and writes. The private portal sends the signed-in user's token through its same-origin API proxy.
