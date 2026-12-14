/** Admin sessions, the admin list and the audit log. */
import type { AdminAdminRow, AdminAuditRow, AdminRole } from "@thebingofi/protocol";

import { AdminHttpError } from "./validate.ts";
import type { AdminStore } from "./store.ts";
import { PAGE_SIZE, notFound, conflict, iso, page, type StoreBase } from "./storeShared.ts";

export function accessOps({
  pool,
  clock,
  write,
}: StoreBase): Pick<
  AdminStore,
  | "findSessionWallet"
  | "roleOf"
  | "createSession"
  | "endSession"
  | "listAudit"
  | "listAdmins"
  | "addAdmin"
  | "removeAdmin"
> {
  return {
    async findSessionWallet(tokenHash) {
      const { rows } = await pool.query<{ wallet: string }>(
        `SELECT wallet FROM admin_sessions WHERE token_hash = $1 AND expires_at > $2`,
        [tokenHash, clock()],
      );
      return rows[0]?.wallet ?? null;
    },

    async roleOf(wallet) {
      const { rows } = await pool.query<{ role: AdminRole }>(`SELECT role FROM admins WHERE wallet = $1`, [wallet]);
      return rows[0]?.role ?? null;
    },

    createSession(wallet, role, tokenHash, expiresAt) {
      return write(wallet, "auth.login", wallet, async (client, now) => {
        await client.query(`DELETE FROM admin_sessions WHERE expires_at <= $1`, [now]);
        await client.query(`INSERT INTO admin_sessions (token_hash, wallet, expires_at) VALUES ($1, $2, $3)`, [
          tokenHash,
          wallet,
          expiresAt,
        ]);
        return { result: undefined, detail: { role, expiresAt: iso(expiresAt) } };
      });
    },
    endSession(admin, tokenHash) {
      return write(admin, "auth.logout", admin, async (client) => {
        await client.query(`DELETE FROM admin_sessions WHERE token_hash = $1`, [tokenHash]);
        return { result: null, detail: {} };
      });
    },
    async listAudit(cursor) {
      const { rows } = await pool.query<{
        id: string;
        admin_wallet: string;
        action: string;
        target: string | null;
        detail: Record<string, unknown>;
        created_at: Date;
      }>(
        `SELECT id::text AS id, admin_wallet, action, target, detail, created_at FROM admin_audit
         WHERE ($1::bigint IS NULL OR id < $1::bigint)
         ORDER BY admin_audit.id DESC LIMIT $2`,
        [cursor, PAGE_SIZE + 1],
      );
      const { items, nextCursor } = page(
        rows,
        (row): AdminAuditRow => ({
          id: row.id,
          adminWallet: row.admin_wallet,
          action: row.action,
          target: row.target,
          detail: row.detail,
          createdAt: iso(row.created_at),
        }),
        (row) => row.id,
      );
      return { entries: items, nextCursor };
    },

    async listAdmins(envOwners, envSince) {
      const { rows } = await pool.query<{
        wallet: string;
        role: AdminRole;
        added_by: string | null;
        created_at: Date;
      }>(`SELECT wallet, role, added_by, created_at FROM admins ORDER BY created_at, wallet`);
      const fromTable = new Map(rows.map((row) => [row.wallet, row]));
      const owners: AdminAdminRow[] = [...envOwners].sort().map((wallet) => {
        const row = fromTable.get(wallet);
        return {
          wallet,
          role: "owner",
          addedBy: row?.added_by ?? null,
          createdAt: iso(row?.created_at ?? envSince),
          fromEnv: true,
        };
      });
      const others = rows
        .filter((row) => !envOwners.has(row.wallet))
        .map((row): AdminAdminRow => ({
          wallet: row.wallet,
          role: row.role,
          addedBy: row.added_by,
          createdAt: iso(row.created_at),
          fromEnv: false,
        }));
      return [...owners, ...others];
    },

    addAdmin(admin, wallet, role, envOwners) {
      if (envOwners.has(wallet)) return Promise.reject(conflict("That wallet is an owner from ADMIN_WALLETS"));
      return write(admin, "admin.add", wallet, async (client, now) => {
        const previous = await client.query<{ role: AdminRole }>(
          `SELECT role FROM admins WHERE wallet = $1 FOR UPDATE`,
          [wallet],
        );
        const { rows } = await client.query<{ created_at: Date }>(
          `INSERT INTO admins (wallet, role, added_by, created_at) VALUES ($1, $2, $3, $4)
           ON CONFLICT (wallet) DO UPDATE SET role = EXCLUDED.role, added_by = EXCLUDED.added_by
           RETURNING created_at`,
          [wallet, role, admin, now],
        );
        return {
          result: { wallet, role, addedBy: admin, createdAt: iso(rows[0]!.created_at), fromEnv: false },
          detail: { role, previousRole: previous.rows[0]?.role ?? null },
        };
      });
    },

    removeAdmin(admin, wallet, envOwners) {
      if (envOwners.has(wallet)) {
        return Promise.reject(new AdminHttpError(403, "Owners from ADMIN_WALLETS can't be removed", "FORBIDDEN"));
      }
      return write(admin, "admin.remove", wallet, async (client) => {
        const { rows } = await client.query<{ role: AdminRole }>(
          `DELETE FROM admins WHERE wallet = $1 RETURNING role`,
          [wallet],
        );
        if (!rows[0]) throw notFound("Admin not found");
        // Their open sessions end with the role.
        const sessions = await client.query(`DELETE FROM admin_sessions WHERE wallet = $1`, [wallet]);
        return { result: null, detail: { role: rows[0].role, sessionsEnded: sessions.rowCount ?? 0 } };
      });
    },
  };
}
