import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

function cleanSchemaForGemini(schema) {
  if (!schema || typeof schema !== "object") return schema;
  const cleaned = {};
  for (const [key, value] of Object.entries(schema)) {
    if (["$schema", "additionalProperties", "default"].includes(key)) continue;
    if (key === "properties" && value && typeof value === "object") {
      cleaned.properties = {};
      for (const [pKey, pVal] of Object.entries(value)) {
        cleaned.properties[pKey] = cleanSchemaForGemini(pVal);
      }
    } else if (key === "items") {
      cleaned.items = cleanSchemaForGemini(value);
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export async function connectToSmartAppointMCP() {
  const serverDir = path.resolve(process.cwd(), "../SmartAppoint_MCP_server");
  const transport = new StdioClientTransport({
    command: "node",
    args: ["src/index.js"],
    cwd: serverDir, // ضروري ليجد الخادم ملف .env الخاص به
  });

  const client = new Client({
    name: "smartappoint-admin-agent",
    version: "1.0.0",
  });

  await client.connect(transport);
  const { tools } = await client.listTools();

  const geminiTools = tools.map((t) => ({
    name: t.name,
    description: t.description || "",
    parameters: cleanSchemaForGemini(t.inputSchema),
  }));

  return {
    geminiTools,
    async callTool(name, args) {
      try {
        const res = await client.callTool({ name, arguments: args || {} });
        const rawText = res.content?.[0]?.text || "{}";
        try {
          return JSON.parse(rawText);
        } catch {
          return { rawText };
        }
      } catch (err) {
        // Error-as-Observation: لا نكسر الحلقة أبداً بل نرجع الخطأ للوكيل ليصححه
        return {
          success: false,
          errorCode: "MCP_TOOL_EXCEPTION",
          retryable: true,
          hint: err.message,
        };
      }
    },
    async close() {
      await client.close();
    },
  };
}