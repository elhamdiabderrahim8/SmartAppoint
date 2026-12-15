import dotenv from "dotenv";
dotenv.config({ quiet: true });

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createSmartAppointClient } from "./services/smartAppointClient.js";
import { logAdminAction } from "./services/auditLogger.js";
import { createToolHandlers, toolSchemas } from "./tools/handlers.js";

const client = createSmartAppointClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);
const handlers = createToolHandlers(client, logAdminAction);

const server = new McpServer({
  name: "smartappoint-admin-mcp",
  version: "1.0.0",
});

function formatResult(data) {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

server.tool(
  "list_users",
  "Lister les utilisateurs SmartAppoint avec filtres (sans exposer les données sensibles).",
  toolSchemas.list_users,
  async (args) => formatResult(await handlers.listUsers(args))
);

server.tool(
  "get_appointments_summary",
  "Obtenir les statistiques agrégées des rendez-vous (statuts, taux d'annulation, risque no-show).",
  toolSchemas.get_appointments_summary,
  async (args) => formatResult(await handlers.getAppointmentsSummary(args))
);

server.tool(
  "update_appointment_status",
  "Mettre à jour le statut d'un rendez-vous avec journalisation d'audit.",
  toolSchemas.update_appointment_status,
  async (args) => formatResult(await handlers.updateAppointmentStatus(args))
);

server.tool(
  "toggle_user_status",
  "Activer ou suspendre un compte utilisateur (nécessite confirm=true et une raison).",
  toolSchemas.toggle_user_status,
  async (args) => formatResult(await handlers.toggleUserStatus(args))
);
server.tool(
  "create_user",
  "Créer un nouvel utilisateur SmartAppoint (client, professional ou admin) avec gestion d'erreurs structurée.",
  toolSchemas.create_user,
  async (args) => formatResult(await handlers.createUser(args))
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("SmartAppoint Admin MCP Server running on stdio (JSON-RPC 2.0)");