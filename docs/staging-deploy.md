# Pull-only staging deployment

Staging is released only on request. Merging to main does not deploy. Run
**Deploy staging** on main from the Actions tab, or from a terminal:

```sh
gh workflow run deploy-staging.yml --ref main -f action=Deploy
```

The run releases the latest commit on main, including everything merged since the
last deployment. Use `-f action="Roll back"` to roll back.

Deploy runs Verify and tests the Linux amd64
images through the HTTPS stack, including an encrypted backup and disposable
restore, before publishing them to private GHCR packages. The run summary records
frontend image sizes. The staging artifact is named with the full commit SHA and
lists the backend, frontend and migrator digests in that order.

## Configure the host and GitHub

1. Follow [live infrastructure](live-infrastructure.md#prepare-without-credentials)
   to initialize a fresh host once, or keep its existing deploy/.env.live and
   deploy/state. Preserve the project name, DNS name, volumes and keys. The host
   needs Linux amd64, Docker Compose 2.24.4+, Node 22, Bash, flock and curl.
2. Use a dedicated staging account with Docker access and access to the checkout
   and state. Give it a read-only Git deploy key and a separate GHCR credential
   with read:packages and read access to the three private packages. Log in to
   GHCR as that account using --password-stdin. Give the workflow repository
   write access to the packages and confirm each package is private.
3. Check out the reviewed staging script at a fixed path. Keep the checkout under
   operator control. Add the dedicated CI public key to authorized_keys with
   this prefix, adjusting the checkout path.

   ```text
   restrict,command="/bin/bash /srv/whatsapp-saas/scripts/staging-deploy.sh --ssh" ssh-ed25519 AAAA... staging-actions
   ```

4. Create a GitHub environment named staging restricted to main. Set
   STAGING_SSH_KEY as an environment secret. Set STAGING_SSH_TARGET to the SSH
   destination and STAGING_KNOWN_HOSTS to the exact host-key entry verified
   through the VPS console. If the repository plan lacks branch restrictions
   for private environments, use **Manual SSH** and leave the key unconfigured.

## Deploy and roll back

One deployment runs at a time. A newer waiting run replaces an older waiting run,
including a waiting rollback, so check that a rollback actually ran. Each cutover
briefly takes staging offline. A failed cutover blocks later deployments until it
is recovered. After a rollback, revert the bad commit before the next deployment,
because each deployment releases the latest main.

For a manual run, choose **Deploy** and **GitHub Actions SSH** for cutover by the
workflow. With **Manual
SSH**, download the digest artifact and run the same host command over an
authenticated operator SSH session. Substitute the full SHA in both places.

```sh
ssh operator@staging.example.com \
  'bash /srv/whatsapp-saas/scripts/staging-deploy.sh deploy FULL_SHA' \
  < FULL_SHA.digests
```

Compose validates and pulls the digest-pinned images before stopping services.
The script then takes an encrypted backup, applies the packaged migrations, and
starts the candidate. It records success after HTTPS, API health, the frontend
and a fresh worker pass. The logs report the SHA, Docker disk usage and cutover
time. Retained releases and pending cutovers are tracked under
deploy/state/staging. Cleanup removes tracked older application digests only.
The existing backup and restore-drill commands still use the same project.

Choose **Roll back** in Actions or pass rollback to the host script. Rollback
requires the previous successful release and the current database to have the
same clean migration version and schema fingerprint. After a failed cutover it targets the last
successful release and checks the pre-cutover version. The initial build-based
installation has no retained image release until the first successful cutover.
After a failed pull, rerun the failed cutover job or reuse its original digest
artifact. The host locks the digests recorded for a release SHA.

A failed pull leaves the existing app serving. After a cutover failure, preserve
the backup identified in the deployment log. If rollback is rejected, keep
services stopped and follow the [disaster restore and queue review](live-infrastructure.md#backups-and-restore-drills).
Restore into a separate database. Validate the data and credential decryption,
reconcile pending and ambiguous sends, then promote under operator control.
The host checkout provides `node scripts/live.mjs restore-recovery ARCHIVE.dump.enc`
to authenticate and restore the archive into a new `restore_recovery_*` database.
It prints the database name for validation and leaves the application database
in place. Coordinate promotion with the deployment lock at
`deploy/state/staging/lock` while the app is stopped.
Once the pre-cutover schema has been restored, rerun rollback to recover the
last successful release. Preserve the original database and keys until recovery
is verified.

## Acceptance

Keep [#130](https://github.com/jishnut459/whatsapp-saas/issues/130) open until the
staging handoff records the SHA, disk usage, cutover time, public HTTPS, API
health, owner signup and login, workspace creation, incomplete Meta readiness
without credentials, and the disposable restore drill.
