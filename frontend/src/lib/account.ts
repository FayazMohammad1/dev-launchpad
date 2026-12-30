import { API_BASE } from './config';
import { checkResponse } from './errors';
import type { Message, Mode } from './chat';
import type { Template } from './template';

export type User = {
  id: string;
  email: string;
  googleLinked?: boolean;
  verified?: boolean;
  displayName?: string;
  avatar?: string;
  hasPassword?: boolean;
};
export type Project = {
  prompt: string;
  image?: string;
  title: string;
  files: Record<string, string>;
  history: Message[];
  template?: Template;
  projectType: string;
  thumbnails?: boolean;
  publishedUrl?: string;
};
export type Entry = { revision: number; snapshot: Project; initialMode?: Mode };
export type Recent = {
  id: string;
  title: string;
  kind: string;
  modified: number;
  favorite: number;
  hasThumbnail: boolean;
  opened: number;
};

export async function api<T>(path: string, body?: unknown, owner?: string): Promise<T> {
  const response = await fetch(API_BASE + path, {
    method: body === undefined ? 'GET' : /^\/projects\/[^/]+$/.test(path) ? 'PUT' : 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(owner ? { 'X-Liftoff-User': owner } : {}) },
    body: JSON.stringify(body),
  });
  await checkResponse(response);
  return response.json();
}
