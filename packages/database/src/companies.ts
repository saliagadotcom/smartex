import {
  type Company,
  CompanyNameConflict,
  CompanyNotFound,
  type CreateCompany,
} from "@smartex/domain";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const listCompanies = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql<Company>`SELECT id, name FROM companies ORDER BY name, id`;
});

export const createCompany = Effect.fn("companies.create")(function* ({ name }: CreateCompany) {
  const sql = yield* SqlClient.SqlClient;
  // Index a fixed-size digest so even long display names fit PostgreSQL's unique index.
  const key = name.toLowerCase().replace(/\s+/gu, " ");
  const [row] = yield* sql<Company>`
    INSERT INTO companies (name, name_key) VALUES (${name}, sha256(convert_to(${key}, 'UTF8')))
    ON CONFLICT (name_key) DO NOTHING RETURNING id, name
  `;
  if (!row) return yield* new CompanyNameConflict();
  return row;
});

export const removeCompany = Effect.fn("companies.remove")(function* (id: number) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql`DELETE FROM companies WHERE id = ${id} RETURNING id`;
  if (rows.length === 0) return yield* new CompanyNotFound();
});
