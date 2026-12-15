import { GoogleGenAI } from "@google/genai";

const MAX_ITERATIONS = 6;
const SENSITIVE_TOOLS = new Set(["toggle_user_status"]);

const SYSTEM_INSTRUCTION = `
Tu es l'Agent IA Administrateur autonome de SmartAppoint.
Tu disposes d'outils MCP pour lire et gérer les utilisateurs et les rendez-vous.

RÈGLES DE TON AGENTIC LOOP :
1. Ne t'arrête JAMAIS au premier échec d'un outil.
2. Si un outil retourne { success: false, retryable: true, hint: ... }, analyse le 'hint', corrige tes paramètres et réessaie automatiquement dans la boucle.
3. Si un email existe déjà (EMAIL_ALREADY_EXISTS), ne réessaie pas create_user à l'aveugle : vérifie l'utilisateur existant et propose une solution claire à l'admin.
4. Si une action renvoie { dryRun: true }, respecte la décision humaine fournie avant de relancer avec confirm=true.
5. Avant de conclure une création ou modification, assure-toi que le résultat est bien confirmé, puis réponds clairement dans la langue de l'admin.
`;

export function createAgentOrchestrator({ apiKey, mcp, askHumanConfirm }) {
  const ai = new GoogleGenAI({ apiKey });
  const history = [];

  return {
    async runTask(userMessage) {
      history.push({ role: "user", parts: [{ text: userMessage }] });

      for (let step = 1; step <= MAX_ITERATIONS; step++) {
        console.log(`\n[Loop Step ${step}/${MAX_ITERATIONS}] 🧠 Réflexion de l'agent...`);

        const response = await ai.models.generateContent({
          model: "gemini-3.5-flash-lite",
          contents: history,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            tools: [{ functionDeclarations: mcp.geminiTools }],
          },
        });

        const modelContent = response.candidates?.[0]?.content;
        if (modelContent) history.push(modelContent);

        const calls = response.functionCalls;
        if (!calls || calls.length === 0) {
          return response.text || "Tâche terminée.";
        }

        const responseParts = [];
        for (const call of calls) {
          console.log(`  🔧 Appel MCP -> ${call.name}(${JSON.stringify(call.args)})`);

          // حاجز Human-in-the-Loop حتمي لا يمكن للـ LLM تجاوزه
          if (SENSITIVE_TOOLS.has(call.name) && askHumanConfirm) {
            const approved = await askHumanConfirm(
              `Outil sensible [${call.name}] avec ${JSON.stringify(call.args)}`
            );
            if (!approved) {
              const blocked = {
                success: false,
                blockedByHuman: true,
                message: "Action refusée par l'administrateur humain.",
              };
              console.log(`  🛑 Bloqué par l'humain.`);
              responseParts.push({
                functionResponse: { name: call.name, response: { result: blocked } },
              });
              continue;
            }
            call.args = { ...call.args, confirm: true };
          }

          const toolResult = await mcp.callTool(call.name, call.args);
          console.log(`  📦 Observation <- ${JSON.stringify(toolResult).slice(0, 220)}...`);

          responseParts.push({
            functionResponse: {
              name: call.name,
              response: { result: toolResult },
            },
          });
        }
        // نعيد الملاحظات إلى الذاكرة ليستمر الـ Loop تلقائياً
        history.push({ role: "user", parts: responseParts });
      }

      return "⚠️ Limite maximale d'itérations atteinte (MAX_ITERATIONS). Voici l'état actuel, merci de préciser la suite.";
    },
  };
}