'use strict';

const { PROVIDERS, getProvider } = require('./deployProviders.js');

const HOSTS = {
  vercel: ['vercel.app'],
  netlify: ['netlify.app'],
  cloudflare: ['pages.dev', 'workers.dev', 'r2.dev', 'r2.cloudflarestorage.com'],
  render: ['onrender.com', 'render.com'],
  railway: ['railway.app', 'rlwy.net'],
  fly: ['fly.dev'],
  heroku: ['herokuapp.com'],
  hostinger: ['hostingersite.com', 'hstgr.io', 'hstgr.cloud'],
  firebase: ['web.app', 'firebaseapp.com', 'firebaseio.com'],
  gcloud: ['run.app', 'appspot.com', 'storage.googleapis.com'],
  aws: ['amplifyapp.com', 'amazonaws.com', 'cloudfront.net', 'awsapprunner.com'],
  azure: ['azurewebsites.net', 'azurestaticapps.net', 'database.azure.com', 'blob.core.windows.net'],
  digitalocean: ['ondigitalocean.app', 'ondigitalocean.com', 'digitaloceanspaces.com'],
  github: ['github.io'],
  gitlab: ['gitlab.io'],
  koyeb: ['koyeb.app'],
  northflank: ['code.run'],
  zeabur: ['zeabur.app'],
  sevalla: ['sevalla.app'],
  deno: ['deno.dev'],
  replit: ['replit.app', 'repl.co'],
  pythonanywhere: ['pythonanywhere.com'],
  back4app: ['back4app.io'],
  clever: ['cleverapps.io', 'clever-cloud.com'],
  upsun: ['upsun.app', 'platformsh.site'],
  kinsta: ['kinsta.cloud'],
  supabase: ['supabase.co', 'supabase.com'],
  neon: ['neon.tech'],
  aiven: ['aivencloud.com'],
  'mongodb-atlas': ['mongodb.net'],
  upstash: ['upstash.io'],
  'redis-cloud': ['redislabs.com', 'redis-cloud.com', 'redns.redis-cloud.com'],
  planetscale: ['psdb.cloud'],
  turso: ['turso.io'],
  tidb: ['tidbcloud.com'],
  cockroach: ['cockroachlabs.cloud'],
  appwrite: ['appwrite.network', 'appwrite.io'],
  nhost: ['nhost.run'],
  convex: ['convex.cloud', 'convex.site'],
  cloudinary: ['cloudinary.com'],
  imagekit: ['imagekit.io'],
  uploadthing: ['utfs.io', 'ufs.sh'],
  uploadcare: ['ucarecdn.com'],
  bunny: ['b-cdn.net'],
  backblaze: ['backblazeb2.com'],
  imgix: ['imgix.net'],
};

const HEADERS = [
  ['vercel', (h) => h.has('x-vercel-id') || /vercel/i.test(h.get('server') || '')],
  ['netlify', (h) => h.has('x-nf-request-id') || /netlify/i.test(h.get('server') || '')],
  ['render', (h) => h.has('x-render-origin-server') || h.has('rndr-id')],
  ['railway', (h) => h.has('x-railway-request-id') || /railway/i.test(h.get('server') || '')],
  ['fly', (h) => h.has('fly-request-id')],
  ['hostinger', (h) => /hostinger/i.test(h.get('platform') || '') || /hcdn/i.test(h.get('server') || '')],
  ['heroku', (h) => /heroku/i.test(h.get('via') || '')],
  ['aws', (h) => h.has('x-amz-cf-id') || h.has('x-amzn-requestid')],
  ['github', (h) => h.has('x-github-request-id')],
  ['cloudflare', (h) => h.has('cf-ray')],
];

const SHARED_ROOTS = new Set(['google.com']);

function matches(host, domain) {
  return host === domain || host.endsWith('.' + domain);
}

function found(id, how) {
  const provider = getProvider(id);
  return provider ? { id, name: provider.name, how } : null;
}

function detectProvider(hostname, headers) {
  const host = String(hostname || '').toLowerCase();
  for (const id of Object.keys(HOSTS)) {
    if (HOSTS[id].some((domain) => matches(host, domain))) return found(id, 'domain');
  }
  if (headers) {
    for (const [id, test] of HEADERS) {
      if (test(headers)) return found(id, 'response headers');
    }
  }
  for (const provider of PROVIDERS) {
    if (provider.id === 'custom') continue;
    const domain = new URL(provider.url).hostname.split('.').slice(-2).join('.');
    if (!SHARED_ROOTS.has(domain) && matches(host, domain)) return found(provider.id, 'provider domain');
  }
  return null;
}

module.exports = { detectProvider };