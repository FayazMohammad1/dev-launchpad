import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { GoogleGenAI, createUserContent } from "@google/genai";

import { BASE_PROMPT, getSystemPrompt, guidance } from "./prompts.js";
import { basePrompt as nodeBasePrompt } from "./defaults/node.js";
import { basePrompt as reactBasePrompt } from "./defaults/react.js";
import { basePrompt as fullstackBasePrompt } from "./defaults/fullstack.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json({ limit: "5mb" }));

if (!process.env.GEMINI_API_KEY) {
  throw new Error("GEMINI_API_KEY is missing in .env file");
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const templates = { react: reactBasePrompt, node: nodeBasePrompt, fullstack: fullstackBasePrompt };
const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";

function projectType(value: unknown): keyof typeof templates | undefined {
  if (typeof value !== "string") return;
  const type = value.trim().toLowerCase().replace(/['"`]/g, "");
  if (type === "react" || type === "node" || type === "fullstack") return type;
}

app.post("/template", async (req, res) => {
  const prompt = req.body?.prompt;
  if (typeof prompt !== "string" || !prompt.trim()) {
    return res.status(400).json({ error: "Describe the project first." });
  }
  try {
    let type = projectType(req.body.projectType);
    if (!type) {
      const result = await ai.models.generateContent({
        model,
        contents: createUserContent(prompt),
        config: {
          systemInstruction: "Return one word. node for backend-only, server or REST API requests. fullstack for UI plus server, authentication, database or persistent shared data. react for frontend, static sites or client-only apps.",
          ...(model === "gemini-2.5-flash" ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        },
      });
      type = projectType(result.text);
    }
    if (!type) return res.status(422).json({ error: "Please select a project type." });
    const starter = templates[type];
    return res.json({
      projectType: type,
      prompts: [
        ...(type === "node" ? [] : [BASE_PROMPT]),
        guidance[type] + "\nThese starter files are already mounted. Return only changed and new files.\n" + starter,
      ],
      uiPrompts: [starter],
    });
  } catch (err) {
    console.error("Error in /template:", err);
    return res.status(500).json({ error: "Template generation failed" });
  }
});

app.post("/chat", async (req, res) => {
  const raw = req.body?.messages;
  if (!Array.isArray(raw) || !raw.length || raw.some(item =>
    !item || (item.role && !["user", "model"].includes(item.role)) ||
    !(typeof item.content === "string" || typeof item.text === "string" ||
      (Array.isArray(item.parts) && item.parts.every((part: { text?: unknown }) => typeof part?.text === "string")))
  )) return res.status(400).json({ error: "Provide valid chat messages." });
  const messages = raw.map(toGeminiMessage);
  const modifications = req.body.modifications as
    | { files?: Record<string, string>; deleted?: string[] }
    | undefined;

  if (modifications && (Object.keys(modifications.files || {}).length > 0 || (modifications.deleted || []).length > 0)) {
    const latestUserMessage = [...messages].reverse().find((message: any) => message.role === "user");
    if (latestUserMessage) {
      latestUserMessage.parts.push({
        text:
          "\n\n<bolt_file_modifications>\n" +
          JSON.stringify({
            files: modifications.files || {},
            deleted: modifications.deleted || [],
          }, null, 2) +
          "\n</bolt_file_modifications>",
      });
    }
  }

  try {
    const response = await ai.models.generateContent({
      model,
      contents: messages,
      config: {
        systemInstruction: getSystemPrompt(projectType(req.body.projectType)),
        ...(model === "gemini-2.5-flash" ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
      },
    });

    if (!response.text || response.candidates?.[0]?.finishReason === "MAX_TOKENS") {
      return res.status(502).json({ error: "Incomplete generation. Try a smaller request." });
    }
    res.json({ response: response.text });
  } catch (err) {
    console.error("Error in /chat:", err);
    res.status(500).json({ error: "Chat request failed" });
  }
});

const serverPort = Number(process.env.PORT || 3000);

/* ---------------------------------------------------------
   SERVER START
--------------------------------------------------------- */
app.listen(serverPort, () => {
  console.log("Server running on port", serverPort);
});

function toGeminiMessage(input: any) {
  if (input.parts) {
    return {
      role: input.role,
      parts: input.parts.map((p: any) => ({ text: p.text ?? "" }))
    };
  }

  if (input.content) {
    return {
      role: input.role,
      parts: [{ text: input.content }]
    };
  }

  if (typeof input.text === "string") {
    return {
      role: input.role || "user",
      parts: [{ text: input.text }]
    };
  }

  return {
    role: "user",
    parts: [{ text: "" }]
  };
}
