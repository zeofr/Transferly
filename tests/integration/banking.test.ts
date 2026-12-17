// Runs the real SQL functions against a real Postgres.
// Needs TEST_DATABASE_URL pointing at a TEST database that has the migration applied.
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("banking database", () => {
  const pool = new pg.Pool({ connectionString: url, max: 6 });
  const alice = randomUUID();
  const bob = randomUUID();
  const users = [alice, bob];

  async function begin(uid: string) {
    const c = await pool.connect();
    await c.query("begin");
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: uid, role: "authenticated" }),
    ]);
    await c.query("set local role authenticated");
    return c;
  }

  async function as<T extends pg.QueryResultRow>(uid: string, sql: string, args: unknown[] = []) {
    const c = await begin(uid);
    try {
      const res = await c.query<T>(sql, args);
      await c.query("commit");
      return res.rows;
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  }

  const open = async (uid: string, amount: string, key = randomUUID(), name: string = key) =>
    (await as<{ id: string }>(uid, "select create_account($1, $2, $3) id", [name, amount, key]))[0].id;

  const numberOf = async (id: string) =>
    (await pool.query("select account_number from accounts where id = $1", [id])).rows[0].account_number as string;
  const balanceOf = async (id: string) =>
    (await pool.query("select balance::text b from accounts where id = $1", [id])).rows[0].b as string;

  const sendSql = "select transfer_funds($1, $2, $3, $4, $5) r";
  const send = async (uid: string, from: string, to: string, amount: string, key = randomUUID(), note: string | null = null) =>
    (await as<{ r: { reference: string; amount: unknown } }>(uid, sendSql, [from, await numberOf(to), amount, note, key]))[0].r;

  beforeAll(async () => {
    for (const id of users) {
      await pool.query(
        "insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)",
        [id, `${id}@example.test`, { full_name: id === alice ? "Alice Rao" : "Bob Sen" }],
      );
    }
  });

  async function wipe() {
    const mine = "(select id from accounts where user_id = any($1))";
    await pool.query(`delete from ledger_entries where account_id in ${mine}`, [users]);
    await pool.query("delete from transfers where initiated_by = any($1)", [users]);
    await pool.query("delete from accounts where user_id = any($1)", [users]);
  }

  afterEach(async () => {
    // Invariant after every test: balance = credits - debits, for every account.
    const bad = await pool.query(
      `select a.id from accounts a
       where a.user_id = any($1) and a.balance <> coalesce((
         select sum(case entry_type when 'CREDIT' then amount else -amount end)
         from ledger_entries where account_id = a.id), 0)`,
      [users],
    );
    expect(bad.rows).toEqual([]);
    await wipe();
  });

  afterAll(async () => {
    await wipe();
    await pool.query("delete from auth.users where id = any($1)", [users]);
    await pool.end();
  });

  describe("accounts", () => {
    it("creates an owned account with a 12 digit number and one opening CREDIT", async () => {
      const id = await open(alice, "1000.50");
      const [acc] = await as<{ account_number: string; holder_name: string; balance: string }>(
        alice, "select * from account_list where id = $1", [id]);
      expect(acc.account_number).toMatch(/^\d{12}$/);
      expect(acc.holder_name).toBe("Alice Rao");
      expect(acc.balance).toBe("1000.50");
      const rows = await as(alice, "select entry_type, amount, reference from history");
      expect(rows).toEqual([{ entry_type: "CREDIT", amount: "1000.50", reference: null }]);
    });

    it("writes no ledger row for a zero opening balance", async () => {
      await open(alice, "0");
      expect(await as(alice, "select id from history")).toEqual([]);
    });

    it.each(["-1", "abc", "NaN", "Infinity", "1.999", "", "10000000.01"])("rejects opening balance %j", async (v) => {
      await expect(open(alice, v)).rejects.toThrow(/INVALID_AMOUNT|AMOUNT_TOO_LARGE/);
    });

    it("returns the same account when a key is replayed, also in parallel", async () => {
      const key = randomUUID();
      const ids = await Promise.all([open(alice, "50", key), open(alice, "50", key), open(alice, "50", key)]);
      expect(new Set(ids).size).toBe(1);
      await expect(open(alice, "51", key)).rejects.toThrow("IDEMPOTENCY_MISMATCH");
    });

    it("caps accounts at 10 per user", async () => {
      for (let i = 0; i < 10; i++) await open(alice, "0");
      await expect(open(alice, "0")).rejects.toThrow("ACCOUNT_LIMIT");
    });

    it("refuses a second account with the same name, ignoring case, for that user only", async () => {
      await open(alice, "0", randomUUID(), "Savings");
      await expect(open(alice, "0", randomUUID(), " savings ")).rejects.toThrow("DUPLICATE_ACCOUNT_NAME");
      await expect(open(bob, "0", randomUUID(), "Savings")).resolves.toBeTruthy();
    });
  });

  describe("transfers", () => {
    it("moves the exact amount and writes one debit and one credit", async () => {
      const from = await open(alice, "1000");
      const to = await open(bob, "0");
      const r = await send(alice, from, to, "250.25");
      expect(r.amount).toBe("250.25");
      expect(await balanceOf(from)).toBe("749.75");
      expect(await balanceOf(to)).toBe("250.25");
      const rows = await pool.query(
        `select e.entry_type, e.amount::text from ledger_entries e
         join transfers t on t.id = e.transfer_id where t.reference = $1 order by 1`, [r.reference]);
      expect(rows.rows).toEqual([
        { entry_type: "CREDIT", amount: "250.25" },
        { entry_type: "DEBIT", amount: "250.25" },
      ]);
    });

    it("rejects more than the balance and changes nothing", async () => {
      const from = await open(alice, "100");
      const to = await open(bob, "0");
      await expect(send(alice, from, to, "100.01")).rejects.toThrow("INSUFFICIENT_FUNDS");
      expect(await balanceOf(from)).toBe("100.00");
      expect(await balanceOf(to)).toBe("0.00");
    });

    it.each(["0", "0.00", "-5", "1.001", "NaN", "1e3"])("rejects amount %j", async (v) => {
      const from = await open(alice, "100");
      const to = await open(bob, "0");
      await expect(send(alice, from, to, v)).rejects.toThrow("INVALID_AMOUNT");
    });

    it("rejects a transfer to the same account", async () => {
      const from = await open(alice, "100");
      await expect(send(alice, from, from, "1")).rejects.toThrow("SAME_ACCOUNT");
    });

    it("rejects an unknown recipient", async () => {
      const from = await open(alice, "100");
      await expect(as(alice, sendSql, [from, "not-a-number", "1", null, randomUUID()])).rejects.toThrow("RECIPIENT_NOT_FOUND");
    });

    it("rejects someone else's account and a random id identically", async () => {
      const bobs = await open(bob, "100");
      const to = await open(alice, "0");
      await expect(send(alice, bobs, to, "1")).rejects.toThrow("SOURCE_NOT_FOUND");
      await expect(send(alice, randomUUID(), to, "1")).rejects.toThrow("SOURCE_NOT_FOUND");
    });

    it("rejects frozen accounts on either side", async () => {
      const from = await open(alice, "100");
      const to = await open(bob, "0");
      await pool.query("update accounts set status = 'frozen' where id = $1", [to]);
      await expect(send(alice, from, to, "1")).rejects.toThrow("RECIPIENT_INACTIVE");
      await pool.query("update accounts set status = 'frozen' where id = $1", [from]);
      await expect(send(alice, from, to, "1")).rejects.toThrow("SOURCE_INACTIVE");
    });

    it("rolls back completely when a step after the debit fails", async () => {
      const from = await open(alice, "100");
      const to = await open(bob, "0");
      // Make the last insert (the ledger rows) fail, inside a transaction we discard.
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query(`create function pg_temp.boom() returns trigger language plpgsql
          as $$ begin raise exception 'BOOM'; end $$`);
        await c.query(`create trigger boom before insert on ledger_entries
          for each row execute function pg_temp.boom()`);
        await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: alice })]);
        await c.query("savepoint s");
        await expect(c.query(sendSql, [from, await numberFrom(c, to), "40", null, randomUUID()])).rejects.toThrow("BOOM");
        await c.query("rollback to savepoint s");
        const b = await c.query("select balance::text b from accounts where id = $1", [from]);
        expect(b.rows[0].b).toBe("100.00");
      } finally {
        await c.query("rollback");
        c.release();
      }
    });
  });

  async function numberFrom(c: pg.PoolClient, id: string) {
    return (await c.query("select account_number from accounts where id = $1", [id])).rows[0].account_number as string;
  }

  describe("idempotency", () => {
    it("returns the original result on retry, even if the balance is now too low", async () => {
      const from = await open(alice, "100");
      const to = await open(bob, "0");
      const key = randomUUID();
      const first = await send(alice, from, to, "100", key);
      const again = await send(alice, from, to, "100", key);
      expect(again.reference).toBe(first.reference);
      expect(await balanceOf(to)).toBe("100.00");
    });

    it("treats a changed amount or note under the same key as a mismatch", async () => {
      const from = await open(alice, "100");
      const to = await open(bob, "0");
      const key = randomUUID();
      await send(alice, from, to, "10", key);
      await expect(send(alice, from, to, "11", key)).rejects.toThrow("IDEMPOTENCY_MISMATCH");
      await expect(send(alice, from, to, "10", key, "rent")).rejects.toThrow("IDEMPOTENCY_MISMATCH");
    });

    it("executes once when the same key is sent in parallel", async () => {
      const from = await open(alice, "1000");
      const to = await open(bob, "0");
      const key = randomUUID();
      const results = await Promise.all(Array.from({ length: 5 }, () => send(alice, from, to, "100", key)));
      expect(new Set(results.map((r) => r.reference)).size).toBe(1);
      expect(await balanceOf(from)).toBe("900.00");
    });
  });

  describe("concurrency", () => {
    it("makes a second transfer wait for the first, then refuses it if it would overdraw", async () => {
      const from = await open(alice, "1000");
      const to = await open(bob, "0");
      const toNumber = await numberOf(to);
      const a = await begin(alice);
      const b = await begin(alice);
      try {
        const bPid = (await b.query("select pg_backend_pid() p")).rows[0].p;
        await a.query(sendSql, [from, toNumber, "700", null, randomUUID()]);
        // A has debited but not committed, so it still holds both row locks.
        const second = b.query(sendSql, [from, toNumber, "700", null, randomUUID()]).then(
          () => "succeeded", (e: Error) => e.message);
        let waiting = false;
        for (let i = 0; i < 50 && !waiting; i++) {
          await new Promise((r) => setTimeout(r, 50));
          waiting = (await pool.query(
            "select 1 from pg_locks where pid = $1 and not granted", [bPid])).rowCount! > 0;
        }
        expect(waiting).toBe(true);
        await a.query("commit");
        expect(await second).toBe("INSUFFICIENT_FUNDS");
      } finally {
        await a.query("rollback");
        await b.query("rollback");
        a.release();
        b.release();
      }
      expect(await balanceOf(from)).toBe("300.00");
      expect(await balanceOf(to)).toBe("700.00");
    });

    it("holds the daily limit when two transfers with different keys overlap", async () => {
      const from = await open(alice, "1000");
      const to = await open(bob, "0");
      const toNumber = await numberOf(to);
      // 199 earlier transfers. Only the count matters here, so they have no ledger rows.
      await pool.query(
        `insert into transfers (reference, idempotency_key, initiated_by, source_account_id,
           destination_account_id, from_account_number, to_account_number, amount)
         select 'TEST-' || gen_random_uuid(), gen_random_uuid(), $1, $2, $3, 'x', 'x', 1
         from generate_series(1, 199)`,
        [alice, from, to]);
      const a = await begin(alice);
      const b = await begin(alice);
      try {
        const bPid = (await b.query("select pg_backend_pid() p")).rows[0].p;
        await a.query(sendSql, [from, toNumber, "1", null, randomUUID()]);
        const second = b.query(sendSql, [from, toNumber, "1", null, randomUUID()]).then(
          () => "succeeded", (e: Error) => e.message);
        let waiting = false;
        for (let i = 0; i < 50 && !waiting; i++) {
          await new Promise((r) => setTimeout(r, 50));
          waiting = (await pool.query(
            "select 1 from pg_locks where pid = $1 and not granted", [bPid])).rowCount! > 0;
        }
        expect(waiting).toBe(true);
        await a.query("commit");
        expect(await second).toBe("TRANSFER_LIMIT");
      } finally {
        await a.query("rollback");
        await b.query("rollback");
        a.release();
        b.release();
      }
    });

    it("completes opposite-direction transfers without deadlocking", async () => {
      const x = await open(alice, "1000");
      const y = await open(bob, "1000");
      await Promise.all(Array.from({ length: 20 }, (_, i) =>
        i % 2 ? send(alice, x, y, "1") : send(bob, y, x, "1")));
      expect(await balanceOf(x)).toBe("1000.00");
      expect(await balanceOf(y)).toBe("1000.00");
    });
  });

  describe("authorization", () => {
    it("shows a user only their own accounts and history", async () => {
      await open(alice, "100");
      await open(bob, "999");
      expect(await as(alice, "select balance from account_list")).toEqual([{ balance: "100.00" }]);
      expect(await as(alice, "select total from account_total")).toEqual([{ total: "100.00" }]);
      expect(await as(alice, "select amount from history")).toEqual([{ amount: "100.00" }]);
    });

    it.each([
      "update accounts set balance = 999999",
      "insert into ledger_entries (account_id, entry_type, amount) values (gen_random_uuid(), 'CREDIT', 1)",
      "delete from transfers",
      "update profiles set full_name = 'x'",
      "select idempotency_key from transfers",
      "select initiated_by from transfers",
      "select idempotency_key from accounts",
    ])("denies: %s", async (sql) => {
      await expect(as(alice, sql)).rejects.toThrow(/permission denied/);
    });

    it("gives anon no access to tables or functions", async () => {
      const c = await pool.connect();
      try {
        for (const sql of ["select id from accounts", "select preview_recipient('123456789012')", "select abandon_transfer(gen_random_uuid())"]) {
          await c.query("begin");
          await c.query("set local role anon");
          await expect(c.query(sql)).rejects.toThrow(/permission denied/);
          await c.query("rollback");
        }
      } finally {
        c.release();
      }
    });

    it("masks the recipient's name", async () => {
      const to = await open(bob, "0");
      const rows = await as(alice, "select preview_recipient($1) n", [await numberOf(to)]);
      expect(rows).toEqual([{ n: "B*** S***" }]);
    });
  });

  describe("recipient lookup limit", () => {
    const preview = async (uid: string, number: string) =>
      (await as<{ n: string | null }>(uid, "select preview_recipient($1) n", [number]))[0].n;

    afterEach(() => pool.query("delete from private.recipient_lookups where user_id = any($1)", [users]));

    it("returns null for an unknown number", async () => {
      expect(await preview(alice, "not-a-number")).toBeNull();
    });

    it("counts wrong guesses and refuses the 61st in an hour, for that user only", async () => {
      await pool.query("insert into private.recipient_lookups values ($1, now(), 59)", [alice]);
      expect(await preview(alice, "not-a-number")).toBeNull();
      await expect(preview(alice, "not-a-number")).rejects.toThrow("LOOKUP_LIMIT");
      expect(await preview(bob, "not-a-number")).toBeNull();
    });

    it("starts counting again after an hour", async () => {
      await pool.query("insert into private.recipient_lookups values ($1, now() - interval '61 minutes', 60)", [alice]);
      expect(await preview(alice, "not-a-number")).toBeNull();
    });

    it("does not reveal whether a number exists through a transfer that cannot be paid", async () => {
      const from = await open(alice, "0");
      const to = await open(bob, "0");
      await expect(send(alice, from, to, "1")).rejects.toThrow("INSUFFICIENT_FUNDS");
      await expect(as(alice, sendSql, [from, "not-a-number", "1", null, randomUUID()])).rejects.toThrow("INSUFFICIENT_FUNDS");
    });
  });

  describe("abandoning a transfer", () => {
    const abandon = async (uid: string, key: string) =>
      (await as<{ r: string | null }>(uid, "select abandon_transfer($1) r", [key]))[0].r;

    afterEach(() => pool.query("delete from private.cancelled_transfer_keys where user_id = any($1)", [users]));

    it("returns the reference if the transfer already happened", async () => {
      const from = await open(alice, "100");
      const to = await open(bob, "0");
      const key = randomUUID();
      const { reference } = await send(alice, from, to, "10", key);
      expect(await abandon(alice, key)).toBe(reference);
    });

    it("blocks a request that arrives after the key was abandoned", async () => {
      const from = await open(alice, "100");
      const to = await open(bob, "0");
      const key = randomUUID();
      expect(await abandon(alice, key)).toBeNull();
      await expect(send(alice, from, to, "10", key)).rejects.toThrow("TRANSFER_CANCELLED");
      expect(await balanceOf(from)).toBe("100.00");
    });

    it("waits for a transfer that is mid-flight and reports it", async () => {
      const from = await open(alice, "100");
      const to = await open(bob, "0");
      const key = randomUUID();
      const toNumber = await numberOf(to);
      const a = await begin(alice);
      try {
        const sent = await a.query(sendSql, [from, toNumber, "10", null, key]);
        const result = abandon(alice, key);
        await new Promise((r) => setTimeout(r, 2000));
        await a.query("commit");
        expect(await result).toBe(sent.rows[0].r.reference);
      } finally {
        await a.query("rollback");
        a.release();
      }
    });

    it("cannot cancel another user's key", async () => {
      const from = await open(alice, "100");
      const to = await open(bob, "0");
      const key = randomUUID();
      expect(await abandon(bob, key)).toBeNull();
      await expect(send(alice, from, to, "10", key)).resolves.toHaveProperty("reference");
    });
  });

  describe("profile email", () => {
    const emailOf = async (id: string) =>
      (await pool.query("select email from profiles where id = $1", [id])).rows[0].email as string;

    it("follows an email change in auth.users", async () => {
      const changed = `${randomUUID()}@example.test`;
      await pool.query("update auth.users set email = $2 where id = $1", [alice, changed]);
      expect(await emailOf(alice)).toBe(changed);
    });

    it("cannot be shared by two profiles", async () => {
      await expect(
        pool.query("update profiles set email = upper($2) where id = $1", [bob, await emailOf(alice)]),
      ).rejects.toThrow(/duplicate key/);
    });
  });

  it("creates a profile even when signup metadata is empty", async () => {
    const id = randomUUID();
    await pool.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, '{}')", [id, `${id}@example.test`]);
    const { rows } = await pool.query("select full_name from profiles where id = $1", [id]);
    await pool.query("delete from auth.users where id = $1", [id]);
    expect(rows).toEqual([{ full_name: "User" }]);
  });
});
