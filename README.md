# Resume Agent Pro — 100% Serverless Cloudflare Edition

Multi-user RBAC & AI-powered Resume Builder built on **Cloudflare Workers**, **D1** (SQLite), **R2** (CV storage), **Workers AI**, and **Static Assets**.

## Architecture

- **Compute & API**: Cloudflare Workers + Hono (`src/index.ts`, `src/routes/*`)
- **Database**: Cloudflare D1 (`migrations/0001_initial.sql`) with `users`, `profiles`, `resumes`, `audit_logs`
- **Object Storage**: Cloudflare R2 (`CV_BUCKET`) storing user-uploaded PDF/DOCX CVs isolated per `userId`
- **AI Engine**: Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) for CV extraction, JD tailoring, and match scoring, with automatic heuristic fallback
- **Document Processing**: Pure-JS PDF/DOCX parsing (`unpdf`, `fflate`) and binary PDF/DOCX export (`pdf-lib`, `docx`) — zero native binaries
- **Frontend**: Responsive light-theme SPA (`public/index.html`, `public/styles.css`, `public/app.js`)

## Deploy to Cloudflare

1. **Authenticate Wrangler**:
   ```bash
   cd /Users/prashantsinghrathore/resume-agent/cloudflare
   npx wrangler login
   ```

2. **Create D1 Database & R2 Bucket**:
   ```bash
   npx wrangler d1 create resume_agent_db
   npx wrangler r2 bucket create resume-agent-cvs
   ```
   Copy the `database_id` output into `wrangler.toml`.

3. **Apply D1 Migrations**:
   ```bash
   npm run db:migrate:remote
   ```

4. **Set Production JWT Secret**:
   ```bash
   npx wrangler secret put JWT_SECRET
   ```

5. **Deploy**:
   ```bash
   npm run deploy
   ```

## Local Development & Tests

```bash
npm run db:migrate:local
npm run dev
```

Run tests & typecheck:
```bash
npm run typecheck
npm test
```
