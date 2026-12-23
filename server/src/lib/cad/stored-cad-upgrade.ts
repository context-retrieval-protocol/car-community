import type pg from "pg";
import { upgradeCad } from "./cad-upgrade.js";

/**
 * Converts every stored CAD still in the earlier form (published versions and drafts) to CAR schema 0.10, in one
 * transaction, as part of npm run migrate. Rows already converted are left alone, so running it again changes nothing.
 * A published version keeps its number and history: only the form of its CAD changes, not what it declares.
 */
export async function upgradeStoredCads(client: pg.Client): Promise<{ versions: number; drafts: number }> {
  const counts = { versions: 0, drafts: 0 };
  await client.query("BEGIN");
  try {
    for (const [table, key] of [["authority_versions", "versions"], ["drafts", "drafts"]] as const) {
      const rows = await client.query<{ id: string; cad: Record<string, unknown> }>(
        `SELECT id, cad FROM ${table} WHERE jsonb_typeof(cad) = 'object' AND cad ? 'authorityId' AND NOT cad ? 'capabilities' FOR UPDATE`,
      );
      for (const row of rows.rows) {
        await client.query(`UPDATE ${table} SET cad = $2::jsonb WHERE id = $1`, [row.id, JSON.stringify(upgradeCad(row.cad))]);
        counts[key] += 1;
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  return counts;
}
