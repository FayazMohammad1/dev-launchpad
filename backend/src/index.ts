import 'dotenv/config';
import { accounts } from './accounts.js';
import { formatPlan, InvalidPlan, planConfig, PlanStream } from './plan.js';
import express from 'express';
import cors from 'cors';

import { GoogleGenAI, createUserContent } from '@google/genai';

import { BASE_PROMPT, getSystemPrompt, guidance } from './prompts.js';
import { basePrompt as nodeBasePrompt } from './defaults/node.js';
import { basePrompt as reactBasePrompt } from './defaults/react.js';
import { basePrompt as fullstackBasePrompt } from './defaults/fullstack.js';

const app = express();
const origins = (process.env.FRONTEND_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((origin) => origin.trim());
app.use(cors({ origin: origins, credentials: true }));
app.use((req, res, next) => {
  if (req.headers.origin && !origins.includes(req.headers.origin))
    return res.status(403).json({ error: 'Unrecognized frontend origin.' });
  if (req.method !== 'GET' && !req.is('application/json'))
    return res.status(415).json({ error: 'Expected JSON.' });
  next();
});
app.use('/projects', express.json({ limit: '12mb' }));
app.use(express.json({ limit: '5mb' }));
app.use(accounts);

if (!process.env.GEMINI_API_KEY) {
  throw new Error('GEMINI_API_KEY is missing in .env file');
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const templates = { react: reactBasePrompt, node: nodeBasePrompt, fullstack: fullstackBasePrompt };
const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

function projectType(value: unknown): keyof typeof templates | undefined {
  if (typeof value !== 'string') return;
  const type = value.trim().toLowerCase().replace(/['"`]/g, '');
  if (type === 'react' || type === 'node' || type === 'fullstack') return type;
}

function generationError(err: unknown) {
  const status = Number((err as { status?: number })?.status);
  if (status === 429) return 'Generation limit reached. Wait a minute or check your Gemini quota.';
  if (status === 401 || status === 403)
    return 'Gemini access was denied. Check the backend API key and permissions.';
  if (status === 503) return 'Gemini is busy. Try again in a moment.';
  if (status === 404) return 'The configured Gemini model is unavailable. Check GEMINI_MODEL.';
  return 'Generation failed. Retry or break the request into smaller changes.';
}

app.post('/template', async (req, res) => {
  const prompt = req.body?.prompt;
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'Describe the project first.' });
  }
  try {
    let type = projectType(req.body.projectType);
    if (!type) {
      const result = await ai.models.generateContent({
        model,
        contents: createUserContent(prompt),
        config: {
          systemInstruction:
            'Return one word. node for backend-only, server or REST API requests. fullstack for UI plus server, authentication, database or persistent shared data. react for frontend, static sites or client-only apps.',
          ...(model === 'gemini-2.5-flash' ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        },
      });
      type = projectType(result.text);
    }
    if (!type) return res.status(422).json({ error: 'Please select a project type.' });
    const starter = templates[type];
    return res.json({
      projectType: type,
      prompts: [
        ...(type === 'node' ? [] : [BASE_PROMPT]),
        guidance[type] +
          '\nThese starter files are already mounted. Return only changed and new files.\n' +
          starter,
      ],
      uiPrompts: [starter],
    });
  } catch (err) {
    console.error('Error in /template:', err);
    return res.status(500).json({ error: generationError(err) });
  }
});

app.post('/chat', async (req, res) => {
  const mode = req.body?.mode;
  if (!['plan', 'ask', 'build'].includes(mode))
    return res.status(400).json({ error: 'Choose Plan, Ask or Build.' });
  const raw = req.body?.messages;
  if (
    !Array.isArray(raw) ||
    !raw.length ||
    raw.some(
      (item) =>
        !item ||
        (item.role && !['user', 'model'].includes(item.role)) ||
        !(
          typeof item.content === 'string' ||
          typeof item.text === 'string' ||
          (Array.isArray(item.parts) &&
            item.parts.every((part: { text?: unknown }) => typeof part?.text === 'string'))
        ),
    )
  )
    return res.status(400).json({ error: 'Provide valid chat messages.' });
  const messages = raw.map(toGeminiMessage);
  if (
    mode !== 'build' &&
    messages.some((message) =>
      message.parts.some((part: { text: string }) =>
        /<bolt(?:Artifact|Action|_file_modifications)\b/i.test(part.text),
      ),
    )
  )
    return res.status(400).json({ error: 'Remove project files from the discussion and retry.' });
  const modifications = req.body.modifications as
    | { files?: Record<string, string>; deleted?: string[] }
    | undefined;

  if (
    mode === 'build' &&
    modifications &&
    (Object.keys(modifications.files || {}).length > 0 || (modifications.deleted || []).length > 0)
  ) {
    const latestUserMessage = [...messages].reverse().find((message: any) => message.role === 'user');
    if (latestUserMessage) {
      latestUserMessage.parts.push({
        text:
          '\n\n<bolt_file_modifications>\n' +
          JSON.stringify(
            {
              files: modifications.files || {},
              deleted: modifications.deleted || [],
            },
            null,
            2,
          ) +
          '\n</bolt_file_modifications>',
      });
    }
  }

  try {
    const request = {
      model,
      contents: messages,
      config: {
        ...(mode === 'plan'
          ? planConfig
          : mode === 'ask'
            ? { stopSequences: ['<boltArtifact', '<boltAction'] }
            : {}),
        systemInstruction: getSystemPrompt(projectType(req.body.projectType), mode),
        ...(model === 'gemini-2.5-flash' ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
      },
    };

    if (req.body.stream === true) {
      const controller = new AbortController();
      res.once('close', () => controller.abort());
      const stream = await ai.models.generateContentStream({
        ...request,
        config: { ...request.config, abortSignal: controller.signal },
      });
      res.set({ 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
      res.type('application/x-ndjson');
      res.flushHeaders();
      const plan = mode === 'plan' ? new PlanStream() : undefined;
      let received = false;
      for await (const chunk of stream) {
        if (res.destroyed) return;
        const reason = chunk.candidates?.[0]?.finishReason;
        if (reason && reason !== 'STOP') throw new Error('Incomplete generation');
        if (chunk.text) {
          received = true;
          const text = plan ? plan.append(chunk.text) : chunk.text;
          if (text) res.write(JSON.stringify({ text }) + '\n');
        }
      }
      if (!received && plan)
        return res.end(JSON.stringify({ error: 'Gemini returned an empty plan. Please retry.' }) + '\n');
      if (!received) throw new Error('No response');
      if (plan) res.write(JSON.stringify({ text: plan.finish() }) + '\n');
      return res.end(JSON.stringify({ done: true }) + '\n');
    }
    const response = await ai.models.generateContent(request);
    if (!response.text || response.candidates?.[0]?.finishReason === 'MAX_TOKENS') {
      return res.status(502).json({ error: 'Incomplete generation. Try a smaller request.' });
    }
    res.json({ response: mode === 'plan' ? formatPlan(response.text) : response.text });
  } catch (err) {
    if (res.destroyed) return;
    if (err instanceof InvalidPlan) {
      const error = 'Gemini returned an invalid plan. Please retry.';
      if (res.headersSent) return res.end(JSON.stringify({ error }) + '\n');
      return res.status(502).json({ error });
    }
    console.error('Error in /chat:', err);
    if (res.headersSent)
      return res.end(JSON.stringify({ error: 'Generation interrupted. Try a smaller request.' }) + '\n');
    res.status(500).json({ error: generationError(err) });
  }
});

const handleBodyError: express.ErrorRequestHandler = (error, _req, res, next) => {
  if (error.type === 'entity.too.large')
    return res.status(413).json({ error: 'The conversation is too large. Try a smaller request.' });
  if (error.type === 'entity.parse.failed')
    return res.status(400).json({ error: 'Invalid request format. Please retry.' });
  return next(error);
};
app.use(handleBodyError);

const serverPort = Number(process.env.PORT || 3000);

/* ---------------------------------------------------------
   SERVER START
--------------------------------------------------------- */
app.listen(serverPort, () => {
  console.log('Server running on port', serverPort);
});

function toGeminiMessage(input: any) {
  if (input.parts) {
    return {
      role: input.role,
      parts: input.parts.map((p: any) => ({ text: p.text ?? '' })),
    };
  }

  if (input.content) {
    return {
      role: input.role,
      parts: [{ text: input.content }],
    };
  }

  if (typeof input.text === 'string') {
    return {
      role: input.role || 'user',
      parts: [{ text: input.text }],
    };
  }

  return {
    role: 'user',
    parts: [{ text: '' }],
  };
}
