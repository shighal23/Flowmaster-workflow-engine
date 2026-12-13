# FlowMaster

FlowMaster is a multi-tenant workflow orchestration backend with workflow validation, retries, saga compensation, dead-letter tracking, and live execution events.

## Requirements

- Node.js 22 or newer
- Docker Desktop

## Local development

From the project root in PowerShell:

```powershell
Copy-Item backend\.env.example backend\.env
```

Set a private, long `JWT_SECRET` in `backend\.env`. Then install dependencies and start MongoDB:

```powershell
npm run install:backend
docker compose up -d mongo
npm run dev
```

The API listens on port `5000`. Check its status at <http://localhost:5000/api/health>.

## Run with Docker Compose

Create `backend\.env` as described above, then run from the project root:

```powershell
docker compose up --build
```

The backend container connects to the MongoDB replica set through Docker Compose. The local development URI in `backend\.env` is for running Node.js directly on the host.

## Tests

```powershell
npm test
```

## Demo data

`npm run seed` clears the configured database collections before inserting demo tenants, users, and workflows. Use it only with a disposable development database. The seed script refuses to run when `NODE_ENV=production` unless explicitly forced.
