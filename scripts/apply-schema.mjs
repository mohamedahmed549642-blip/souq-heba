// Apply supabase/schema.sql to the linked project via the Management API
// SQL endpoint (same one the dashboard SQL Editor uses).
// Usage: node scripts/apply-schema.mjs
// Requires: SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF env vars.

const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
const REF = process.env.SUPABASE_PROJECT_REF;

if (!TOKEN || !REF) {
  console.error('Set SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF first.');
  process.exit(1);
}

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'schema.sql'), 'utf-8');

async function runQuery(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ query })
  });
  const body = await res.text();
  return { status: res.status, body };
}

// 1. Connectivity test (endpoint returns 200 or 201 on success)
const test = await runQuery('select 1 as ok;');
if (test.status !== 200 && test.status !== 201) {
  console.error('❌ Connectivity test failed:', test.status, test.body.slice(0, 500));
  process.exit(1);
}
console.log('✅ Management API SQL endpoint reachable');

// 2. Apply the schema. Split on statement boundaries so a single failing
// statement (e.g. a policy that already exists) doesn't abort the rest.
const statements = sql
  .split(';')
  .map(s => s.trim())
  .filter(s => s.length > 0 && !/^--.*$/m.test(s.replace(/\n/g, '').trim()) || s.length > 10);

let ok = 0, skipped = 0, failed = 0;
for (const stmt of statements) {
  // Skip pure comment fragments
  const code = stmt.replace(/--[^\n]*/g, '').trim();
  if (!code) continue;
  const res = await runQuery(stmt + ';');
  if (res.status === 200 || res.status === 201) {
    ok++;
    console.log(`✅ ${code.slice(0, 70).replace(/\n/g, ' ')}...`);
  } else if (res.body.includes('already exists') || res.body.includes('duplicate key')) {
    skipped++;
    console.log(`⏭️  already exists: ${code.slice(0, 60).replace(/\n/g, ' ')}...`);
  } else {
    failed++;
    console.error(`❌ ${code.slice(0, 60).replace(/\n/g, ' ')}...\n   ${res.body.slice(0, 300)}`);
  }
}

console.log(`\n=== schema applied: ${ok} ok, ${skipped} skipped (already existed), ${failed} failed ===`);
process.exit(failed > 0 ? 1 : 0);
