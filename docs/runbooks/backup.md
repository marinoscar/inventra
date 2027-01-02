# Database backup and restore

What protects the household's records, how to restore them, and what was proven.

## Schedule

Administration, Database backup: on, daily at 02:00 UTC, keep 14 (set 2027-01-02). Archives are written to the configured object storage in `pg_dump` custom format, with a SHA-256 checksum. The schedule is checked every 10 minutes, so a run can start up to 10 minutes after its time. A software update with "Back up the database first" on also takes one.

A failed run sends the administrators the notification "Database backup failed".

## Keep the encryption key

`SECRETS_ENCRYPTION_KEY` (in the server's deployment environment file) encrypts the stored credentials (storage, AI, email). **It is not in the backup.** Keep a copy in a password manager, apart from the backups. Without it the app refuses to start on a restored database that holds credentials.

## What is not in the backup

Photos and documents in object storage are not copied. The backup holds their records only. Protect the bucket separately (for example, bucket versioning).

## Restore into a separate database (safe, for a drill)

Never restore over the live database while testing.

1. Administration, Database backup: download a completed backup. Treat the file as the household's data: keep it private and delete it after.
2. Use PostgreSQL tools of the server's major version or newer (17 today; a 16 `pg_restore` refuses the file).
3. Create an ordinary role and an empty database, then restore:

```bash
psql -U postgres -c "create role app login password '<password>'" -c "create database inventra_restore owner app"
pg_restore --exit-on-error --no-owner --no-privileges -h <host> -U app -d inventra_restore backup.dump
```

4. Compare row counts per table with the archive's contents (`pg_restore -f - --data-only backup.dump`).
5. Start a separate copy of the app on that database with the same `SECRETS_ENCRYPTION_KEY`, and sign in.

## Restore the live server

Administration, Database backup, Restore on a run. The app restores into a scratch database, verifies it, then **replaces the live database** and restarts; the old one is kept for a while so it can be rolled back. Use it only to recover.

## Drill of 2027-01-02

| Check | Result |
|---|---|
| Scheduled backup ran by itself | Yes, 14:30 UTC (time set to 14:25 for the drill), 392 KB, checksum verified |
| Restore into a separate PostgreSQL 17 database | `pg_restore` exit 0 in 0.6 s |
| Row counts | 79 tables, 965 rows, all equal to the archive's contents |
| Row-level security | 38 tables with it forced, 38 policies |
| Migrations | 66, schema up to date |
| App on the restored copy | Refused to start with no key. With a throwaway key: `health/ready` 200 |
| Failed backup notifies | Yes, forced on a local copy |
| Update with backup first | Succeeded on every release from 0.6.0 to 0.7.5 |
| **Sign-in on the restored copy with the real key** | **Not done.** It needs the real key and the owner's account (step 5) |

The restore time is for a small database; download time is extra and it grows with the data.
