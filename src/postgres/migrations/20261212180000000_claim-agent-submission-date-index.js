/* eslint-disable */
// Index for "a wallet's claims, newest first".
//
// The Portal's claim notification poller (and the "my claims" lists) ask
//   claims(filter: { agentAddress: { equalTo: $a } }, orderBy: SUBMISSION_DATE_DESC, first: N)
// which PostGraphile compiles to
//   WHERE "agentAddress" = $1 ORDER BY "submissionDate" DESC, "claimId" ASC LIMIT N
// (the primary key is appended as the tie-breaker). "Claim_agentAddress_idx"
// (20261021130000000_claim-agent-address-index.sql) already finds a wallet's
// claims, but Postgres then has to read all of them and sort them before it
// can return the newest N. That is cheap for most wallets and slow for the few
// with very many claims (hundreds of thousands on mainnet). With this index
// the query is a short range scan that stops after N rows, already in the
// order asked for (no sort step).
//
// Built by the deploy: the indexer runs this migration at startup, after its
// health port is open and before it syncs (src/index.ts), so the build never
// gets the pod killed. Do not build it by hand. Indexing pauses for the
// length of the build (seconds to a minute or two, depending on the size of
// "Claim").
//
// A JavaScript migration because CREATE INDEX CONCURRENTLY must run OUTSIDE a
// transaction; it does not block the API's reads while it builds. Idempotent:
// an INVALID leftover from an interrupted concurrent build is dropped and
// rebuilt; if the index exists it does nothing; on a fresh database it
// completes instantly.

const INDEX = "Claim_agentAddress_submissionDate_idx";

const isInvalid = async (pgm, name) => {
  const rows = await pgm.db.select(
    `SELECT NOT i.indisvalid AS invalid
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indexrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = '${name}'`
  );
  return rows.length > 0 && rows[0].invalid === true;
};

exports.up = async (pgm) => {
  pgm.noTransaction();

  if (await isInvalid(pgm, INDEX)) {
    pgm.sql(`DROP INDEX CONCURRENTLY IF EXISTS "${INDEX}";`);
  }
  pgm.sql(
    `CREATE INDEX CONCURRENTLY IF NOT EXISTS "${INDEX}" ON "Claim" ("agentAddress", "submissionDate" DESC, "claimId");`
  );
};

exports.down = async (pgm) => {
  pgm.noTransaction();
  pgm.sql(`DROP INDEX CONCURRENTLY IF EXISTS "${INDEX}";`);
};
