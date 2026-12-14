import { handleApi } from '../server/api.js';

// Vercel serverless function: same handler as the local server, key stays server-side.
export default async function handler(req, res) {
  await handleApi(req, res);
}
