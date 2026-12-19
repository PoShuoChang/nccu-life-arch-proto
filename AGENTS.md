# AGENTS.md

## Code conventions

- JavaScript (ES Modules), not TypeScript. Describe important shapes (modules, segments, ctx) with JSDoc and validate outside input (HTTP bodies, `pack.yaml`) with zod. See ADR-0005.
- `src/core` stays free of `hono` and `vue`; a test enforces it. How the layers fit together: `docs/architecture.md`.
- Name domain concepts with `GLOSSARY.md` terms. In English identifiers 回合 is `round` (`runRound`, `commitRound`); `/api/games/:id/turns` is the one exception, because the spec fixes that route.
- Write tests at the HTTP layer with `makeTestApp()` and `scriptedProvider()` from `tests/helpers.js`; check stored data through the API.

## Agent skills

### Issue tracker

Issues live as local markdown files under `.scratch/<feature>/`, which is gitignored: they exist only on this machine. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
