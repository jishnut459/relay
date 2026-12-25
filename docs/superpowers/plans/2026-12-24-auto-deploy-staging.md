# Automatic Staging Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Every deployable push to `main` deploys to staging.

**Architecture:** Add a push trigger to the existing workflow and treat absent inputs as Deploy over SSH.

**Tech Stack:** GitHub Actions

**Spec:** `docs/superpowers/specs/2026-12-24-auto-deploy-staging-design.md`

## Global Constraints
- No change to the host script, secrets or GitHub environment.
- Manual deploy, Manual SSH and rollback conditions keep their current results.

## Review Focus
- Push event with no inputs: verify, publish and cutover all run.
- Manual SSH: images publish, cutover is skipped.
- Roll back: verify and publish are skipped, cutover runs `rollback`.
- Failed verify or publish on a push: cutover is skipped.
- Manual run on another branch: no job runs.

### Task 1: Deploy on push

**Files:** `.github/workflows/deploy-staging.yml`, `.github/workflows/verify.yml`,
`docs/staging-deploy.md`, `docs/ci.md`

- [ ] Add `push` on `main` with `paths-ignore` for `docs/**` and `**.md`.
- [ ] Compare inputs against `Roll back` and `Manual SSH`, so absent inputs mean Deploy over SSH.
- [ ] Remove `main` from the Verify push trigger.
- [ ] Document automatic deployment, recovery and rollback behavior.
- [ ] Run actionlint and `scripts/staging-deploy.test.sh`, and check each Review Focus case.
- [ ] Open a draft PR with `Refs #130`.
- [ ] After merge, confirm the push run deploys the merge SHA and staging `/healthz` responds.
