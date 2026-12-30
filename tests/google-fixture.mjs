// Stub only the Google network calls. The app creates the authorization URL,
// validates the browser and state, and persists links and sessions as usual.
import { OAuth2Client } from '../backend/node_modules/google-auth-library/build/src/index.js';
import assert from 'node:assert/strict';
OAuth2Client.prototype.getToken = async ({ code, codeVerifier }) => {
  assert.ok(codeVerifier.length >= 43);
  return { tokens: { id_token: code } };
};
OAuth2Client.prototype.verifyIdToken = async ({ idToken, audience }) => {
  assert.equal(audience, 'test-client');
  return {
    getPayload: () => ({
      sub: idToken,
      email: idToken === 'existing' ? 'dev@example.test' : 'new@example.test',
      email_verified: idToken !== 'unverified',
    }),
  };
};
