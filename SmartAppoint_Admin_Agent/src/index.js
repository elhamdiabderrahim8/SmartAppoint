import dotenv from "dotenv";
dotenv.config({ quiet: true });

import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { connectToSmartAppointMCP } from "./mcpClient.js";
import { createAgentOrchestrator } from "./orchestrator.js";

if (!process.env.GEMINI_API_KEY) {
  console.error("❌ GEMINI_API_KEY manquant dans .env");
  process.exit(1);
}

const rl = readline.createInterface({ input, output });
const mcp = await connectToSmartAppointMCP();

console.log(`✅ Connecté au serveur MCP (${mcp.geminiTools.length} outils détectés).`);
console.log("💬 Tapez votre demande admin (ou 'exit' pour quitter).\n");

const agent = createAgentOrchestrator({
  apiKey: process.env.GEMINI_API_KEY,
  mcp,
  async askHumanConfirm(message) {
    const answer = await rl.question(`\n🛡️ CONFIRMATION REQUISE: ${message}\nConfirmer ? (o/n) : `);
    return ["o", "oui", "y", "yes"].includes(answer.trim().toLowerCase());
  },
});

try {
  while (true) {
    const query = await rl.question("\nAdmin > ");
    if (query.trim().toLowerCase() === "exit") break;
    if (!query.trim()) continue;

    const reply = await agent.runTask(query);
    console.log(`\n🤖 Agent > ${reply}`);
  }
} finally {
  rl.close();
  await mcp.close();
}