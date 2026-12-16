import { PrismaClient } from "@prisma/client";

let _client: PrismaClient | null = null;
let _ingest: PrismaClient | null = null;

/**
 * Returns a client that can insert into scan_results, or null when
 * SCANNER_INGEST_DATABASE_URL is not configured. Its login has INSERT only; it
 * is used for results posted by scanner clusters (src/lib/scan-ingest.ts).
 */
export function getScannerIngestDb(): PrismaClient | null {
  if (!process.env.SCANNER_INGEST_DATABASE_URL) return null;
  if (!_ingest) {
    _ingest = new PrismaClient({
      datasources: { db: { url: process.env.SCANNER_INGEST_DATABASE_URL } },
      log: ["error"],
    });
  }
  return _ingest;
}

/**
 * Returns a Prisma client for the scanner TimescaleDB, or null if
 * SCANNER_DATABASE_URL is not configured.
 */
export function getScannerDb(): PrismaClient | null {
  if (!process.env.SCANNER_DATABASE_URL) return null;
  if (!_client) {
    _client = new PrismaClient({
      datasources: { db: { url: process.env.SCANNER_DATABASE_URL } },
      log: ["error"],
    });
  }
  return _client;
}
