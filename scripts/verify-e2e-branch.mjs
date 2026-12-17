// Runs scripts/verify-spend-e2e.mjs against a throwaway Neon branch, so the test data never lands in the demo database.
//
//   npm run verify:e2e                 (project id from NEON_PROJECT_ID, --project-id, or the .neon file)
//   npm run verify:e2e -- --keep       (keep the branch afterwards, for debugging)
//
// Steps: branch from the default branch (data copied) -> pull that branch's Neon env into .env.e2e ->
// deploy the function to the branch -> run the suite with that env -> delete the branch.
// The default branch's .env.local is never read or written.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import dotenv from 'dotenv';

const ENV_FILE = '.env.e2e';
const args = process.argv.slice(2);
const keep = args.includes('--keep');
const projectId = argValue('--project-id') || process.env.NEON_PROJECT_ID || projectIdFromNeonFile();
if (!projectId) {
  console.error('No project id. Pass --project-id, set NEON_PROJECT_ID, or run inside a folder with a .neon file.');
  process.exit(1);
}

const branch = `e2e-${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}`;
let created = false;

try {
  console.log(`[branch] creating ${branch} from the default branch`);
  neon(['branches', 'create', '--project-id', projectId, '--name', branch, '--no-secrets']);
  created = true;

  console.log('[env] pulling the branch env into', ENV_FILE);
  neon(['env', 'pull', '--project-id', projectId, '--branch', branch, '--file', ENV_FILE]);
  const env = dotenv.parse(readFileSync(ENV_FILE));
  for (const key of ['NEON_BRANCH_ID', 'NEON_FUNCTION_HOST_SUFFIX', 'DATABASE_URL']) {
    if (!env[key]) fail(`${key} missing from ${ENV_FILE}`);
  }

  console.log('[deploy] deploying the function to the branch (takes a few minutes)');
  neon(['deploy', '--project-id', projectId, '--branch', branch, '--env', ENV_FILE, '--yes', '--no-env-pull']);

  const api = `https://${env.NEON_BRANCH_ID}-spendapi${env.NEON_FUNCTION_HOST_SUFFIX}`;
  await waitForHealth(api);

  console.log('[e2e] running the suite against', branch);
  const code = await run('node', ['scripts/verify-spend-e2e.mjs'], { ...process.env, ...env, E2E_BRANCH_RUN: '1' });
  process.exitCode = code;
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  rmSync(ENV_FILE, { force: true });
  if (created && !keep) {
    console.log(`[branch] deleting ${branch}`);
    const res = neon(['branches', 'delete', branch, '--project-id', projectId], { allowFail: true });
    if (res.status !== 0) console.error(`Could not delete ${branch}. Delete it by hand: neon branches delete ${branch} --project-id ${projectId}`);
  } else if (created) {
    console.log(`[branch] kept ${branch}`);
  }
}

function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function projectIdFromNeonFile() {
  try {
    return existsSync('.neon') ? JSON.parse(readFileSync('.neon', 'utf8')).projectId : undefined;
  } catch {
    return undefined;
  }
}

// ponytail: shell:true only on Windows, where the neon CLI is a .cmd shim. All arguments are fixed strings or the generated branch name.
function neon(cmdArgs, { allowFail = false } = {}) {
  const res = spawnSync('neon', cmdArgs, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (res.status !== 0 && !allowFail) fail(`neon ${cmdArgs.slice(0, 2).join(' ')} failed (exit ${res.status})`);
  return res;
}

function run(cmd, cmdArgs, env) {
  return new Promise((resolve) => spawn(cmd, cmdArgs, { stdio: 'inherit', env }).on('close', (code) => resolve(code ?? 1)));
}

async function waitForHealth(api) {
  for (let i = 0; i < 24; i++) {
    try {
      if ((await fetch(`${api}/api/v1/health`)).ok) return;
    } catch {
      // function still starting
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  fail(`Function at ${api} did not become healthy within 2 minutes`);
}

function fail(message) {
  throw new Error(message);
}
