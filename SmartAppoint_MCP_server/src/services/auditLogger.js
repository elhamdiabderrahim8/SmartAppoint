import { appendFile } from "node:fs/promises";
import path from "node:path";

const DEFAULT_LOG_PATH = path.resolve(process.cwd(), "audit.log");

export async function logAdminAction(entry, logPath = DEFAULT_LOG_PATH) {
  const record = {
    timestamp: new Date().toISOString(),
    ...entry,
  };
  await appendFile(logPath, JSON.stringify(record) + "\n", "utf8");
  return record;
}