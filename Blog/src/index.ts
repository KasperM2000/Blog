import { buildApp } from "./app.ts";
import { PostgresPostStore } from "./post-store.ts";
import { Pool } from "pg";

const port = Number(process.env.PORT ?? "3000");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required. Set it in the Blog/.env file.");
}

const pool = new Pool({ connectionString: databaseUrl });
const app = await buildApp(new PostgresPostStore(pool));
await pool.query("SELECT 1");
await app.listen({
  port,
  host: process.env.HOST ?? "127.0.0.1",
});