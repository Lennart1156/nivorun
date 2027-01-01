## Summary

<!-- What does this pull request change and why? One or two sentences. -->

## Changes

<!-- List the important changes. Add screenshots for UI changes. -->

-

## Testing

<!-- Describe the checks you ran and what you saw. Do not claim checks you did not run. -->

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] Browser tests (state which: `test:e2e`, `test:race`, `test:ai`, `test:career`, `test:corridor`, `test:long`, `test:perf`)

## Checklist

- [ ] The change keeps the real physics rules: no hidden AI grip, power or speed, no slowed player.
- [ ] Documentation is accurate: README, CHANGELOG and docs describe only what was built and measured.
- [ ] Version numbers were not changed here (releases bump `package.json`, `src/version.ts`, `CHANGELOG.md` and the tag together).
- [ ] Existing saved data still loads (career, records, ghosts, settings), or a migration is included.
