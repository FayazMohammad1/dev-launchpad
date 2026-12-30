/// <reference types="vite/client" />
export const API_BASE =
  import.meta.env.VITE_API_URL ||
  (location.hostname === '127.0.0.1' ? 'http://127.0.0.1:3000' : 'http://localhost:3000');

export const TEMPLATE_URL = `${API_BASE}/template`;
export const CHAT_URL = `${API_BASE}/chat`;

export default {
  API_BASE,
  TEMPLATE_URL,
  CHAT_URL,
};
