# Automatic staging deployment

## Intent
Staging is deployed by hand after almost every merge. Deploy it automatically
whenever `main` changes, using the existing tested deployment path.

## Goals
- A push to `main`, including a PR merge, runs **Deploy staging** and cuts over by SSH.
- A failed test or image check blocks the cutover and leaves the old version serving.
- Manual deploy, Manual SSH delivery and rollback keep working.

## Non-goals
- No change to the host script, images, migrations or GitHub environment.
- No automatic rollback and no zero-downtime cutover.
- No branch protection change. Requiring pull requests is a separate step.

## Approaches
1. **Push trigger on the existing workflow (chosen).** Reuses verification, serialization
   and the restricted SSH command.
2. **Start after Verify finishes (`workflow_run`).** Needs separate commit tracking for
   the same result.
3. **Host polls for images.** Adds a service and bypasses the restricted SSH command.

## Behavior
- A push has no workflow inputs, so it means Deploy with GitHub Actions SSH.
- A push that changes only `docs/**` or Markdown files does not deploy.
- One deployment runs at a time. A newer waiting run replaces an older waiting run,
  including a waiting rollback.
- Verify no longer runs separately on `main`, because the deployment calls it. Pull
  requests still run every Verify job.

## Risks
- Each deployment has about 40 seconds of downtime.
- A failed cutover stops staging and blocks later deployments until recovery.
- The next deploying merge after a rollback redeploys `main`, so revert the bad commit first.
- Staging is planned to become production. Revisit automatic deployment before the
  first customer.
