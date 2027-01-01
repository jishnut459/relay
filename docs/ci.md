# Continuous integration

Pull requests run the **Verify** workflow:

- backend sqlc generation, tests, vet, and formatting;
- Compose startup, health checks, browser acceptance, and migration apply/rollback/reapply;
- frontend tests, typecheck, lint, and production build;
- OpenAPI linting.

Pushes to main run these checks too. They do not deploy: staging is released only by
running [Deploy staging](staging-deploy.md) by hand, which repeats the checks first. Pushes that change only documentation are
skipped, because their pull request already ran Verify.

Backend tests create disposable PostgreSQL databases. Compose browser tests cover
onboarding, local email invitations, two-agent assignment/reply, delivery, chatbot
handover and mobile navigation. Desktop/mobile screenshots and failure traces are
uploaded as the `browser-acceptance` artifact. No production credentials are used.

## Required checks

The `backend`, `compose`, `frontend`, `openapi` and `live-infrastructure` checks are
required on main. A failure blocks the merge.

Auto-merge is enabled for the repository. Turn it on for each pull request that is
ready, and GitHub merges it when the required checks pass:

```sh
gh pr merge NUMBER --auto --squash
```

Draft pull requests are not merged. Merging does not deploy staging.
