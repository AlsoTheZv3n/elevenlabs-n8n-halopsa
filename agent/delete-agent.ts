import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import "dotenv/config";

const { ELEVENLABS_API_KEY, AGENT_ID } = process.env;

if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is required");
if (!AGENT_ID) throw new Error("AGENT_ID is required");

const elevenlabs = new ElevenLabsClient({ apiKey: ELEVENLABS_API_KEY });

await elevenlabs.conversationalAi.agents.delete(AGENT_ID);
console.log(`Agent ${AGENT_ID} deleted.`);
