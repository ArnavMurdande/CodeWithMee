# CodeWithMee cloud development

Use the PostgreSQL and Prisma application on `mobile/codewithmee-v5`. Start new work from this branch, not the older MongoDB application on main. Target this branch for review.

Use Node 24 and npm 11. From the repository root, run `bash scripts/cloud-setup.sh` during setup with dependency downloads enabled. For routine development checks run `bash scripts/cloud-check.sh`. The separate release workflow also requires a private quarantine fixture and policy review. Never upload the quarantined file. For API or schema edits include the tooling and server tests. For UI edits include the client tests.

Schema generation and unit checks do not need production credentials. Use disposable test services for integration tests. Keep credentials in environment settings. Do not commit uploads, file storage, real user data, migration exports or generated Prisma output. Do not run migrations against a production database.

Use one feature branch per task. Report checks and any unavailable external services before merging.
