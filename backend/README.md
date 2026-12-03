## Security / Dependency Audit

`npm audit` reports 20 high-severity findings, but they collapse to a **single
chain**: an outdated `brace-expansion` (DoS via unbounded expansion length)
pulled in transitively through `glob` → `minimatch` → Jest's internals
(`@jest/core`, `@jest/transform`, `jest-runtime`, etc.).

**Why this is low risk:**
- `jest` is a `devDependency` — it only runs locally via `npm test`. It is
  never bundled, deployed, or reachable by anyone hitting the live API.
- The vulnerable path has no code path into the Express server, the auth
  flow, the wallet service, or the provably-fair RNG.

**Why it isn't "fixed" via `npm audit fix --force`:**
- The suggested force-fix downgrades `jest` to `25.0.0` — a multi-major-version
  regression that would very likely break the existing test suite and
  reintroduce work rather than remove risk.

**Resolution applied:** pinned the vulnerable sub-dependency directly via
npm's `overrides` field, without touching Jest's version:

```json
{
  "overrides": {
    "brace-expansion": "^2.0.2"
  }
}
```

After adding this to `package.json`, run `npm install` again and re-check with
`npm audit` — this forces every nested copy of `brace-expansion` (including
the ones under Jest) to resolve to the patched version.

## MongoDB Replica Set (Required for Transactions)

Teen Patti wraps coin movements, table updates, and round records in MongoDB
transactions. MongoDB Atlas clusters run as replica sets by default, while a
local standalone `mongod` does not support transactions and will fail with a
clear error.

To run locally with a single-node replica set:

1. Start `mongod` with a replica set name:
   ```bash
   mongod --replSet rs0 --port 27017 --dbpath <your-data-dir>
   ```
2. Initiate the replica set once via `mongosh`:
   ```js
   rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] })
   ```
3. Point `MONGO_URI` in `.env` at the replica set, e.g.:
   `mongodb://127.0.0.1:27017/mine-game?replicaSet=rs0`

Backend tests use `mongodb-memory-server` (`MongoMemoryReplSet`) so `npm test`
needs no external MongoDB instance.