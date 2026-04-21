import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const {
  ELEVENLABS_API_KEY,
  AGENT_ID,
  AGENT_LANG = "de",
  AGENT_VOICE_ID,
  AGENT_TTS_MODEL_ID = "eleven_turbo_v2_5",
  AGENT_LLM_MODEL = "gemini-2.0-flash-001",
} = process.env;

if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is required");
if (!AGENT_ID) throw new Error("AGENT_ID is required (run create-agent first, then paste the id into .env)");

const lang = AGENT_LANG === "ch" ? "ch" : "de";
const promptPath = resolve(`system-prompt.${lang}.md`);
const systemPrompt = await readFile(promptPath, "utf8");

const elevenlabs = new ElevenLabsClient({ apiKey: ELEVENLABS_API_KEY });

await elevenlabs.conversationalAi.agents.update(AGENT_ID, {
  name: `First Level Support Agent (${lang.toUpperCase()})`,
  conversationConfig: {
    agent: {
      language: "de",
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
});

console.log(`Agent ${AGENT_ID} updated with ${lang.toUpperCase()} prompt.`);
