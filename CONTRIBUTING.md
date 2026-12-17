# Contributing to HOne Spend

Contributions are welcome from hospitality operators, finance engineers, and developers.

## Local Setup

```bash
cp .env.example .env.local
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

## Pull Request Guidelines

1. Keep `hone-spend-spec/` untouched as the archived baseline specification.
2. Add or update unit tests in `src/lib/spendDomain.test.ts` for any pricing, tax, budget, matching, aging, or SoD logic change.
3. For database schema changes, add a new numbered migration in `database/migrations/` and preserve fail-closed `FORCE ROW LEVEL SECURITY`.
4. Ensure `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` pass before opening a PR.
5. Never commit `.env.local`, `.neon/`, or real vendor/customer credentials.
