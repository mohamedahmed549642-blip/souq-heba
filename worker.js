// Cloudflare Workers entrypoint.
// Runs the existing Express app (server/index.js) on the Workers runtime via
// nodejs_compat + httpServerHandler (see wrangler.toml).
// Official pattern: https://developers.cloudflare.com/workers/tutorials/deploy-an-express-app/
import { env } from "cloudflare:workers";
import { httpServerHandler } from "cloudflare:node";

// Virtual routing port — must match the port used by app.listen() inside the
// Express app (server/index.js reads process.env.PORT). On Workers this never
// opens a real socket; the port is only a routing key for httpServerHandler.
const WORKER_PORT = 3000;

// Expose Worker bindings (vars from wrangler.toml + secrets set via
// `wrangler secret put`) to the Node-style code BEFORE the app loads —
// server/supabase.js reads process.env at module scope.
process.env.CF_WORKER = "1";
process.env.PORT = String(WORKER_PORT);
if (env.SUPABASE_URL) process.env.SUPABASE_URL = env.SUPABASE_URL;
if (env.SUPABASE_SERVICE_ROLE_KEY) process.env.SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;
if (env.TELEGRAM_BOT_TOKEN) process.env.TELEGRAM_BOT_TOKEN = env.TELEGRAM_BOT_TOKEN;
if (env.TELEGRAM_CHAT_ID) process.env.TELEGRAM_CHAT_ID = env.TELEGRAM_CHAT_ID;

// Dynamic import so the env vars above are set before module evaluation.
// server/index.js calls app.listen(3000) itself (workerd intercepts it).
await import("./server/index.js");

// Route incoming Worker requests to the Express server on the virtual port.
const api = httpServerHandler({ port: WORKER_PORT });
const { db } = await import('./server/db.js');
const { productPage } = await import('./server/productPage.js');

export default {
  fetch(request, bindings, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/product/') && ['GET', 'HEAD'].includes(request.method)) {
      return productPage(url, bindings.ASSETS, id => db.getProductById(id));
    }
    return api.fetch(request, bindings, ctx);
  }
};
