import { checkResponse } from './errors';
import { TEMPLATE_URL } from './config';
import { parseBoltArtifact } from './boltParser';

export type Template = { projectType: string; prompts: string[]; uiPrompts: string[] };

export async function loadTemplate(prompt: string, projectType: string, signal: AbortSignal) {
  const res = await fetch(TEMPLATE_URL, {
    method: 'POST',
    credentials: 'include',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, projectType }),
  });
  await checkResponse(res);
  const template: Template = await res.json();
  if (!template?.prompts?.length || !Array.isArray(template?.uiPrompts) || !template.uiPrompts.length) {
    throw new Error('The project template was missing. Select a project type and retry.');
  }
  const files = Object.assign({}, ...template.uiPrompts.map(parseBoltArtifact));
  if (!files['package.json']) throw new Error('Incomplete starter. Please retry.');
  return { template, files };
}
