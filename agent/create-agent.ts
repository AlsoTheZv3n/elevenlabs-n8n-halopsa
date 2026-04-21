import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const {
  ELEVENLABS_API_KEY,
  N8N_WEBHOOK_URL,
  AGENT_LANG = "de",
  AGENT_VOICE_ID,
  AGENT_TTS_MODEL_ID = "eleven_turbo_v2_5",
  AGENT_LLM_MODEL = "gemini-2.0-flash-001",
} = process.env;

if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is required");
if (!N8N_WEBHOOK_URL) throw new Error("N8N_WEBHOOK_URL is required");

const lang = AGENT_LANG === "ch" ? "ch" : "de";
const promptPath = resolve(`system-prompt.${lang}.md`);
const systemPrompt = await readFile(promptPath, "utf8");

const elevenlabs = new ElevenLabsClient({ apiKey: ELEVENLABS_API_KEY });

const firstMessage =
  lang === "ch"
    ? "Grüezi, mis Name isch Halo, de KI-Assistent vom Support. Wie chan ich Ihne hälfe?"
    : "Guten Tag, mein Name ist Halo, der KI-Assistent vom Support. Wie kann ich Ihnen helfen?";

const agent = await elevenlabs.conversationalAi.agents.create({
  name: `First Level Support Agent (${lang.toUpperCase()})`,
  conversationConfig: {
    agent: {
      language: "de",
      firstMessage,
      prompt: {
        prompt: systemPrompt,
        llm: AGENT_LLM_MODEL,
        temperature: 0.3,
      },
    },
    tts: {
      modelId: AGENT_TTS_MODEL_ID,
      ...(AGENT_VOICE_ID ? { voiceId: AGENT_VOICE_ID } : {}),
    },
  },
  platformSettings: {
    dataCollection: {},
  },
});

console.log("Agent created:");
console.log(`  agent_id: ${agent.agentId}`);
console.log();
console.log("Next step: configure the post-call webhook in the ElevenLabs");
console.log("dashboard (Conversational AI → Settings → Webhooks) and point");
console.log(`it at ${N8N_WEBHOOK_URL}.`);
console.log("Use the same HMAC secret as ELEVENLABS_WEBHOOK_SECRET in n8n.");
console.log();
console.log("Pin the agent for future updates by setting AGENT_ID in .env:");
console.log(`  AGENT_ID=${agent.agentId}`);
