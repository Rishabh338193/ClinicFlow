# ClinicFlow project instructions

## Start here

Read PROGRESS.md first, then inspect Git status and only the files and docs needed for the current task. Preserve existing work, including uncommitted Phase B changes. Work autonomously through the requested milestone, verify it and stop. Do not start the next phase without a request.

## Project and safety

- Educational prototype. Use synthetic data only. Never expose secrets, cookies, credentials, environment values or patient data in output, logs, source, fixtures or Git. Keep server secrets out of Vite.
- Maintain INR 0 additional expenditure. Use free and open-source resources. No paid APIs or services, remote Git pushes or database resets. No Neon demo seeding without explicit approval. Never perform destructive operations without approval.
- Preserve working functionality and backend security. Express 5 and Prisma 7 on PostgreSQL enforce roles, active clinic membership, patient ownership, appointment transitions and the GiST overlap constraint. Preserve Asia/Kolkata scheduling rules. Check docs/API_DOCUMENTATION.md and actual controllers, validation and middleware before changing integrations.
- The React TypeScript client uses Vite, Tailwind and React Router. Use the shared client/src/api.ts for protected requests. Send credentials, let the browser manage HTTP-only cookies, and read the latest cf_csrf_token for X-CSRF-Token on writes. Keep refresh single-flight with bounded retries. Never store JWTs in browser storage. Registration creates patients only. Client navigation cannot authorize server operations.
- Use separate terminals for npm run dev in server/ and client/ with installed dependencies. Use npm ci in each if setup is needed. Node 26.15.1 was used for verification. The client at http://localhost:5173 proxies /api to localhost:5001. Production hosting needs same-origin /api forwarding and SPA history fallback.
- From client/ run npm test and npm run build (includes npm run typecheck). From server/ run npm test for backend regression checks. Integration tests require configured PostgreSQL access and create and clean up temporary fixtures. Use npm test -- tests/unit for focused offline server tests. Run npm audit in each package when dependencies change.

## Token-efficient development mode

- Execute directly. Group related operations and automate repetitive debugging. Avoid repeated full scans and repeated completed work. Use targeted searches and concise terminal output. Skip unnecessary inspection of node_modules, generated files, datasets, model weights and build artifacts.
- Modify only necessary files. Reuse existing components, functions and dependencies. Avoid unrelated refactors, overengineering, unnecessary web searches, screenshots and subagents.
- Run focused tests during development and full relevant checks at milestone completion. Never trade correctness, security or required testing for token savings.
- Diagnose root causes before retrying. Use scripts, redacted logs and checkpoints for long tasks instead of continuous polling. Stop and report genuine blockers after reasonable recovery attempts.
- Keep routine updates minimal. Avoid restating requirements, lengthy plans for simple tasks and entire source files in chat. Explain essential concepts in concise Hinglish. Keep final summaries around 200 words or less unless extra detail is necessary.
- Update PROGRESS.md with completed work, actual verification results, blockers and next task. Distinguish live checks from mocked tests.
