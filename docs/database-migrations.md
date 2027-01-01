# Database migrations

Schema changes are versioned as paired files in `backend/db/migrations/`. Every migration must have an `.up.sql` and a matching `.down.sql` file with the same numeric prefix.

## Local workflow

Start PostgreSQL:

```sh
docker compose up -d postgres
```

Apply all pending migrations:

```sh
make migrate-up
```

Roll back the newest migration:

```sh
make migrate-down
```

The migration command uses the Compose `migrate` tools profile and the same database credentials as the local stack. Re-run `make migrate-up` after a rollback to restore the schema.

## sqlc

SQL queries live in `backend/db/queries/` and must scope tenant-owned rows by `workspace_id`. Regenerate the pgx/v5 query package after changing migrations or queries:

```sh
make sqlc-generate
```

CI runs `sqlc generate`, compiles the Go backend, and applies, rolls back, and reapplies the migrations against the Compose PostgreSQL service.

## Inbound attachments (000005)

Migration 000005 adds private source metadata and public attachment state/failure
columns to messages. It is additive and existing messages receive empty state.
Application queries never expose the private source JSON. Media bytes remain in the
existing workspace-owned media table with its 5 MiB database constraint.

Stop API and all workers before rolling this migration back. The down migration
removes source/state information, but preserves messages and downloaded media bytes.
Drain pending `support_media` River jobs first; an older binary cannot run this job
kind. Reapply before restarting a binary that expects these columns. Rollback loses
metadata needed to retry old pending attachments; reapplying does not recreate it.
Back up the database before rollback and use a disposable database for verification.

## Template values (000006)

Migration 000006 adds `messages.template_values`, an ordered JSON array, defaulting
to empty for existing messages. The rendered message text and selected template
name/language remain in the existing columns. Workers verify current approval and
rendered content before sending. Stop API/workers and drain queued template sends
before rollback; dropping the values column loses pending-send parameters. Existing
rendered message history is retained. Reapplying cannot recover dropped parameters.

## Send recovery (000007)

Migration 000007 records send intent time/original phone and extends delivery-event
deduplication to `(provider_id,state,phone_id)`. Existing message history is unchanged.
Stop all writers and resolve or preserve sending/uncertain outcomes before rollback;
an older worker cannot safely recover the new intent state. The down migration is
transactional. Reverting to the old delivery-event key may fail if the same provider
ID/state exists for multiple phones. That failure preserves data; do not delete
tenant delivery evidence to force rollback. Prefer forward repair or a separately
reviewed restore after preserving current records and external-send evidence.

## Quick replies (000008)

Migration 000008 adds `quick_replies` with workspace-scoped unique names, text,
optional media, insertion counts and timestamps. A composite foreign key prevents
cross-workspace attachment references. No environment changes or new services are
required. Apply before starting the updated API. Stop API/workers and back up the
database before `migrate down 1`; rollback drops the saved library and insertion
counts, while preserving attachments, sent messages and their rendered contents.
Reapplying creates an empty library; restore a backup to recover saved responses.

Migration 000124 adds `messages.template_extra`, the header and button values of a
queued template send. Stop API and all workers before rolling it back. The down
migration marks queued and retrying sends that carry these values as failed.

## Short numbers (000126)

Migration 000126 adds `workspaces.number`, a random six-digit number, and
`conversations.number`, which counts from 1 within each workspace. Web addresses use
them: `/w/482913/inbox/57`. UUIDs remain the keys everywhere else. Existing rows are
numbered by the migration, chats in the order of their first message. Database
defaults and a trigger number new rows, so the previous API version keeps working
after the migration. Roll the API back before `migrate down 1`: the new version reads
these columns. Reapplying gives workspaces other numbers, so short links shared
before the rollback stop working.

## Payment alerts (000128)

Migration 000128 adds `payment_alerts`, one row for each workspace that Meta has
refused for a payment problem, and `delivery_events.error_code`. Roll the API and
workers back before `migrate down 1`: the new version reads both. The rollback
forgets open alerts and failure codes. Messages keep their state.

## Template layout (000129)

Migration 000129 adds `messages.template_layout`, the heading, text, footer and buttons
of a sent template. The inbox draws them as WhatsApp does. Templates sent before the
migration have no layout and stay plain text. Roll the API back before
`migrate down 1`: the new version reads this column. The rollback drops the layouts;
the full text of every message stays in `body`.

## Customer message details (000130)

Migration 000130 adds `messages.details` (a file name, a shared place or contacts) and
`messages.reply_to` (Meta's ID of the message that a customer answered), and lets
`media` hold any file up to 16 MiB. Messages received before it have neither. Files are
stored in PostgreSQL, so watch the free disk space and the size of backups.

Roll the API and workers back before `migrate down 1`: the new version reads both
columns. The rollback drops them and limits new files to 5 MiB again (16 MiB for MP4).
Stored files are kept.
