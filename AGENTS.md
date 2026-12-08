<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

---

## MediSphere Permanent Version Control & Automatic GitHub Workflow Rules

These rules govern every completed development phase in the MediSphere repository.

### Mandatory Post-Phase Release Gate (15-Step Sequence)

After every successfully completed development step:

1. Complete the implementation.
2. Run relevant unit tests (`npm.cmd run test:unit`).
3. Run integration tests where applicable (`npm.cmd run test:integration` / `npm.cmd test`).
4. Run strict TypeScript validation (`npm.cmd run typecheck`).
5. Run ESLint (`npm.cmd run lint`).
6. Run dependency security checks (`npm.cmd audit` and `npm.cmd audit --omit=dev`).
7. Run the production build (`npm.cmd run build`) and browser bundle secret check (`npm.cmd run security:bundle`).
8. Update development progress documentation (`docs/DEVELOPMENT_PROGRESS.md` and relevant architecture/security docs).
9. Inspect Git changes (`git status`, `git diff`).
10. Perform local secret and privacy scanning (`npm.cmd run security:scan` and `npm.cmd run security:scan:staged`).
11. Stage only approved project files (never stage unrelated user changes or ignored/sensitive files).
12. Create a meaningful Conventional Commit message.
13. Automatically push to the verified **private** GitHub repository (`origin main` or reviewed feature branch; never `--force` push).
14. Verify that the local commit exists on the intended remote branch (`git ls-remote` / `git status -sb`).
15. Report the commit hash and push status.

### Strict Prohibitions

- **Never push** broken, incomplete, or unverified implementation phases.
- **Never bypass** failed tests, lint/typecheck failures, security audits, or secret-scanning checks.
- **Never ask the owner** to manually commit or push after every verified step — run the release gate, commit, push to the configured private `origin` remote, and report the commit hash and push status automatically.
- **Never create another GitHub repository** — use the owner's configured private repository (`origin`).
- **If authentication expires or a push fails**, stop and report the actual blocker clearly without bypassing security or force-pushing.
- **Never commit** `.env`, `.env.local`, `.env.prisma`, `.env.test.local`, database credentials, API keys, GitHub/OAuth tokens, payment credentials, private keys/certificates, database dumps, local logs, real patient information, or medical documents containing personal information.
- **Never change** repository visibility from `PRIVATE` to `PUBLIC` or add a public license without explicit owner approval.
- **Never enable** Clinical AI (`CLINICAL_AI_ENABLED`), live medical services (`LIVE_MEDICAL_SERVICES_ENABLED`), or live payments (`LIVE_PAYMENTS_ENABLED`) without formal safety, clinical, merchant, and test sign-off.
- **Never deploy** to production automatically without explicit owner authorization.
- **Never modify** unrelated projects, unrelated databases, or global Windows security settings (keep using `npm.cmd` / `npx.cmd` on Windows PowerShell).

### Conventional Commit & Branching Standard

Use clear Conventional Commit messages:
- `feat(database): complete secure PostgreSQL foundation`
- `feat(auth): implement secure authentication system`
- `feat(authz): implement role and tenant authorization`
- `feat(subscriptions): implement three-category SaaS billing`
- `feat(patients): implement patient and family management`
- `feat(doctors): implement doctor verification and discovery`
- `fix(security): remediate dependency vulnerability`
- `test(database): verify tenant isolation`

For high-risk schema, auth, billing, or clinical changes, use feature branches and reviewed pull requests when appropriate.

### Active STEP 05 RBAC, ReBAC & Multi-Tenant Invariants

- Enforce permissions strictly through `src/platform/authz/` (`PLATFORM_ROLE_PERMISSIONS`, `ORGANIZATION_ROLE_PERMISSIONS`, `requirePlatformPermission`, `requireOrganizationPermission`, `withVerifiedOrganizationTransaction`) — never trust client headers, bodies, or cookies as authorization claims.
- Keep `Session.activeOrganizationId` as a workspace selection revalidated against live PostgreSQL membership & organization status on every request.
- Preserve PostgreSQL `ENABLE` + `FORCE ROW LEVEL SECURITY` (`NOBYPASSRLS` runtime roles), append-only audit/verification triggers, and complete separation between commercial subscription plans and verification/clinical privileges.
