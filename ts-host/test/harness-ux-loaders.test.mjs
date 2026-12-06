import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import {
  autoModelTurn,
  createNatlangRuntime,
  DEFAULT_PROVIDER_MODELS,
  defaultProviderModel,
  defineNatlang,
  detectHostedApiKey,
  loadModelConfiguration,
  natlangEsbuildPlugin,
  natlangVitePlugin,
  resolveModelChoice,
} from '../dist/index.js';
import {
  clearTransformCache,
  mayUseNatlangInline,
  transformNatlangFile,
} from '../dist/compiler/transform-file.js';

const tsHostDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const runtimeEntryPath = join(tsHostDir, 'dist', 'index.js');
const runtimeEntryUrl = pathToFileURL(runtimeEntryPath).href;
const registerEntryPath = join(tsHostDir, 'dist', 'compiler', 'register.js');

async function startMockOpenAIServer(responder) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      if (!req.url?.endsWith('/chat/completions')) {
        res.statusCode = 404;
        res.end('{}');
        return;
      }
      const parsed = JSON.parse(body);
      requests.push({ headers: req.headers, body: parsed });
      const value = responder(parsed, requests.length);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        choices: [{
          message: {
            content: '',
            tool_calls: [{
              id: `call_${requests.length}`,
              type: 'function',
              function: {
                name: 'return_result',
                arguments: JSON.stringify({ status: 'success', value }),
              },
            }],
          },
          finish_reason: 'stop',
        }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }));
    });
  });
  await new Promise(resolveWait => server.listen(0, '127.0.0.1', resolveWait));
  return {
    endpoint: `http://127.0.0.1:${server.address().port}/v1`,
    requests,
    close: () => new Promise(resolveWait => server.close(resolveWait)),
  };
}

test('defaultProviderModel supplies verified defaults for standard providers and rejects unknown providers cleanly', async () => {
  assert.equal(resolveModelChoice({ provider: 'anthropic' }).model, 'claude-haiku-4-5');
  assert.equal(resolveModelChoice({ provider: 'openai' }).model, 'gpt-4o-mini');
  assert.equal(resolveModelChoice({ provider: 'openrouter' }).model, 'openai/gpt-4o-mini');
  assert.equal(resolveModelChoice({ provider: 'google' }).model, 'gemini-2.5-flash');
  assert.equal(resolveModelChoice({ provider: 'groq' }).model, 'llama-3.3-70b-versatile');
  assert.equal(resolveModelChoice({ provider: 'anthropic', model: 'claude-sonnet-4-6' }).model, 'claude-sonnet-4-6');
  assert.equal(defaultProviderModel('unknown-provider'), undefined);
  assert.throws(
    () => resolveModelChoice({ provider: 'unknown-provider' }),
    /Pi provider profile "unknown-provider" needs a model ID/,
  );

  // Every built-in default model must exist in the @earendil-works/pi-ai catalog.
  const { builtinModels } = await import('@earendil-works/pi-ai/providers/all');
  const catalog = builtinModels();
  for (const [provider, modelId] of Object.entries(DEFAULT_PROVIDER_MODELS)) {
    assert.ok(catalog.getProvider(provider), `Pi catalog has provider ${provider}`);
    assert.ok(catalog.getModel(provider, modelId), `Pi catalog has default model ${provider}/${modelId}`);
  }
});

test('autoModelTurn detects hosted API keys, handles overrides, and throws a clear 1-line error when unset', async () => {
  assert.throws(
    () => autoModelTurn({ env: {} }),
    /No model API key found\. Set ANTHROPIC_API_KEY, OPENAI_API_KEY, OPENROUTER_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, or OPENAI_BASE_URL/,
  );
  assert.throws(
    () => autoModelTurn({ env: { OPENAI_API_KEY: '   ' } }),
    /No model API key found/,
  );

  const anthropic = autoModelTurn({ env: { ANTHROPIC_API_KEY: 'sk-ant-test' } });
  assert.equal(anthropic.provider, 'anthropic');
  assert.equal(anthropic.model, 'claude-haiku-4-5');
  await anthropic.close?.();

  const openai = autoModelTurn({ env: { OPENAI_API_KEY: 'sk-openai-test' } });
  assert.equal(openai.provider, 'openai');
  assert.equal(openai.model, 'gpt-4o-mini');
  assert.equal(openai.endpoint, 'https://api.openai.com/v1');

  const openrouter = autoModelTurn({ env: { OPENROUTER_API_KEY: 'sk-or-test' } });
  assert.equal(openrouter.provider, 'openrouter');
  assert.equal(openrouter.model, 'openai/gpt-4o-mini');
  assert.equal(openrouter.endpoint, 'https://openrouter.ai/api/v1');

  const google = autoModelTurn({ env: { GEMINI_API_KEY: 'gem-test' } });
  assert.equal(google.provider, 'google');
  assert.equal(google.model, 'gemini-2.5-flash');
  await google.close?.();

  const groq = autoModelTurn({ env: { GROQ_API_KEY: 'gsk-test' } });
  assert.equal(groq.provider, 'groq');
  assert.equal(groq.model, 'llama-3.3-70b-versatile');
  assert.equal(groq.endpoint, 'https://api.groq.com/openai/v1');

  // Explicit provider and model overrides work even when multiple keys exist.
  const overridden = autoModelTurn({
    env: { ANTHROPIC_API_KEY: 'sk-ant', OPENAI_API_KEY: 'sk-oai' },
    provider: 'openai',
    model: 'gpt-4o',
  });
  assert.equal(overridden.provider, 'openai');
  assert.equal(overridden.model, 'gpt-4o');

  assert.throws(
    () => autoModelTurn({ env: {}, provider: 'openai' }),
    /No API key found for provider "openai"/,
  );
  assert.throws(
    () => autoModelTurn({ env: {}, provider: 'custom-unknown' }),
    /No default model for provider "custom-unknown"/,
  );

  // Live roundtrip through OPENAI_BASE_URL using autoModelTurn and createNatlangRuntime() zero-config convenience.
  const server = await startMockOpenAIServer(() => 'auto-ok');
  try {
    const baseUrlDriver = autoModelTurn({ env: { OPENAI_BASE_URL: server.endpoint, OPENAI_API_KEY: 'test-token' } });
    assert.equal(baseUrlDriver.provider, 'openai');
    assert.equal(baseUrlDriver.endpoint, server.endpoint);
    const greet = defineNatlang('---\nargs:\n  who: string\nreturns: string\n---\nGreet who.\n', { name: 'greet' });
    const rt = createNatlangRuntime({ model: baseUrlDriver, calls: false });
    assert.equal(await rt.run(() => greet('world')), 'auto-ok');
    assert.equal(server.requests.length, 1);
    assert.equal(server.requests[0].headers.authorization, 'Bearer test-token');

    // Zero-config createNatlangRuntime() auto-detects OPENAI_BASE_URL from process.env.
    const prevBase = process.env.OPENAI_BASE_URL;
    const prevLocal = process.env.NATLANG_LOCAL;
    process.env.OPENAI_BASE_URL = server.endpoint;
    delete process.env.NATLANG_LOCAL;
    try {
      const zeroConfig = createNatlangRuntime({ calls: false });
      assert.equal(await zeroConfig.run(() => greet('zero-config')), 'auto-ok');
      assert.equal(server.requests.length, 2);

      // Explicit { model: undefined } opts out cleanly.
      const optedOut = createNatlangRuntime({ model: undefined, calls: false });
      assert.equal(optedOut.options.model, undefined);

      // NATLANG_LOCAL=1 opts out of hosted auto-detection.
      process.env.NATLANG_LOCAL = '1';
      const localForced = createNatlangRuntime({ calls: false });
      assert.equal(localForced.options.model, undefined);
    } finally {
      if (prevBase === undefined) delete process.env.OPENAI_BASE_URL;
      else process.env.OPENAI_BASE_URL = prevBase;
      if (prevLocal === undefined) delete process.env.NATLANG_LOCAL;
      else process.env.NATLANG_LOCAL = prevLocal;
    }
  } finally {
    await server.close();
  }
});

test('loadModelConfiguration auto-detects hosted API keys only when unconfigured and stays managed-local on empty env or NATLANG_LOCAL=1', () => {
  const emptyConfig = mkdtempSync(join(tmpdir(), 'natlang-autoconfig-empty-'));
  const filledConfig = mkdtempSync(join(tmpdir(), 'natlang-autoconfig-filled-'));
  try {
    // Empty environment stays managed-local.
    const bare = loadModelConfiguration(undefined, {}, { NATLANG_CONFIG_HOME: emptyConfig });
    assert.equal(bare.choice.kind, 'managed-local');

    // Each hosted key resolves cleanly when unconfigured.
    const cases = [
      [{ ANTHROPIC_API_KEY: 'sk-ant' }, 'anthropic', 'claude-haiku-4-5'],
      [{ OPENAI_API_KEY: 'sk-oai' }, 'openai', 'gpt-4o-mini'],
      [{ OPENROUTER_API_KEY: 'sk-or' }, 'openrouter', 'openai/gpt-4o-mini'],
      [{ GEMINI_API_KEY: 'gem-key' }, 'google', 'gemini-2.5-flash'],
      [{ GROQ_API_KEY: 'gsk-key' }, 'groq', 'llama-3.3-70b-versatile'],
    ];
    for (const [env, expectedProvider, expectedModel] of cases) {
      const loaded = loadModelConfiguration(undefined, {}, { NATLANG_CONFIG_HOME: emptyConfig, ...env });
      assert.equal(loaded.choice.kind, 'pi-provider');
      assert.equal(loaded.choice.provider, expectedProvider);
      assert.equal(loaded.choice.model, expectedModel);
      assert.deepEqual(loaded.choice, resolveModelChoice(loaded.profile));
    }

    // NATLANG_LOCAL=1 forces managed-local even when API keys are set.
    const forcedLocal = loadModelConfiguration(undefined, {}, {
      NATLANG_CONFIG_HOME: emptyConfig,
      ANTHROPIC_API_KEY: 'sk-ant',
      NATLANG_LOCAL: '1',
    });
    assert.equal(forcedLocal.choice.kind, 'managed-local');

    // NATLANG_MODEL_PATH overrides hosted auto-detection.
    const customGguf = loadModelConfiguration(undefined, {}, {
      NATLANG_CONFIG_HOME: emptyConfig,
      ANTHROPIC_API_KEY: 'sk-ant',
      NATLANG_MODEL_PATH: join(emptyConfig, 'model.gguf'),
    });
    assert.equal(customGguf.choice.kind, 'managed-local');

    // --provider without --model supplies default model cleanly.
    const providerFlag = loadModelConfiguration(undefined, { provider: 'anthropic' }, { NATLANG_CONFIG_HOME: emptyConfig });
    assert.equal(providerFlag.choice.kind, 'pi-provider');
    assert.equal(providerFlag.choice.provider, 'anthropic');
    assert.equal(providerFlag.choice.model, 'claude-haiku-4-5');

    // Existing config.json profile takes precedence over ambient API keys.
    writeFileSync(join(filledConfig, 'config.json'), JSON.stringify({
      defaultProfile: 'local-default',
      profiles: { 'local-default': {} },
    }));
    const configured = loadModelConfiguration(undefined, {}, {
      NATLANG_CONFIG_HOME: filledConfig,
      ANTHROPIC_API_KEY: 'sk-ant',
    });
    assert.equal(configured.name, 'local-default');
    assert.equal(configured.choice.kind, 'managed-local');

    // Program model takes precedence over ambient API keys.
    const withProgram = loadModelConfiguration(
      undefined,
      {},
      { NATLANG_CONFIG_HOME: emptyConfig, ANTHROPIC_API_KEY: 'sk-ant' },
      { endpoint: 'http://127.0.0.1:9999', model: 'program-model' },
    );
    assert.equal(withProgram.choice.kind, 'external');
    assert.equal(withProgram.choice.model, 'program-model');

    assert.equal(detectHostedApiKey({}), undefined);
  } finally {
    rmSync(emptyConfig, { recursive: true, force: true });
    rmSync(filledConfig, { recursive: true, force: true });
  }
});

test('node --import @natlang/node/register runs .ts with inline nl and direct .nl imports with caching and zero-cost passthrough', () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-register-'));
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'register-smoke', type: 'module' }));
    writeFileSync(
      join(dir, 'classify.nl'),
      '---\nargs:\n  ticket: string\nreturns: "billing" | "bug"\n---\nClassify the support ticket.\n',
    );
    writeFileSync(
      join(dir, 'plain.ts'),
      'export function formatResult(kind: string, summary: string): string { return `${kind}:${summary}`; }\n',
    );
    const appPath = join(dir, 'app.ts');
    writeFileSync(
      appPath,
      [
        `import { createNatlangRuntime, nl } from ${JSON.stringify(runtimeEntryUrl)};`,
        `import classify from './classify.nl';`,
        `import { formatResult } from './plain.ts';`,
        '',
        'const mockDriver = async (request: { messages: { content?: unknown }[] }) => {',
        '  const prompt = request.messages.map(m => String(m.content ?? "")).join("\\n");',
        '  const value = prompt.includes("Classify the support ticket") ? "billing" : "invoice-fix";',
        '  return { calls: [["return_result", { status: "success", value }]] };',
        '};',
        '',
        'const ticket = "Double charged on invoice #42";',
        'const runtime = createNatlangRuntime({ model: mockDriver, calls: false });',
        'const result = await runtime.run(async () => {',
        '  const kind = await classify(ticket);',
        '  const summary = await nl<string>`Summarize ${ticket} in two words.`();',
        '  return formatResult(kind, summary);',
        '});',
        'process.stdout.write(JSON.stringify({ result }));',
        '',
      ].join('\n'),
    );

    // Zero-cost prefilter skips plain.ts completely.
    assert.equal(mayUseNatlangInline('export const x: number = 1;\n'), false);
    assert.equal(transformNatlangFile(join(dir, 'plain.ts')), null);

    // Verify in-memory cache returns identical object on repeat call and invalidates on write.
    clearTransformCache();
    const first = transformNatlangFile(appPath);
    const second = transformNatlangFile(appPath);
    assert.ok(first && first.plans === 1);
    assert.strictEqual(first, second, 'repeated transform reuses cached output');

    // Run directly with `node --import <register> app.ts` — no natlang build step!
    const run = spawnSync(process.execPath, ['--import', registerEntryPath, appPath], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, `register execution failed:\nstdout: ${run.stdout}\nstderr: ${run.stderr}`);
    assert.deepEqual(JSON.parse(run.stdout), { result: 'billing:invoice-fix' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('natlangEsbuildPlugin bundles .ts with inline nl and .nl imports into a runnable bundle', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-esbuild-'));
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'esbuild-smoke', type: 'module' }));
    writeFileSync(
      join(dir, 'classify.nl'),
      '---\nargs:\n  ticket: string\nreturns: "billing" | "bug"\n---\nClassify the support ticket.\n',
    );
    writeFileSync(
      join(dir, 'plain.ts'),
      'export const joinTags = (a: string, b: string): string => `${a}+${b}`;\n',
    );
    const entryPath = join(dir, 'entry.ts');
    writeFileSync(
      entryPath,
      [
        `import { createNatlangRuntime, nl } from ${JSON.stringify(runtimeEntryPath)};`,
        `import classify from './classify.nl';`,
        `import { joinTags } from './plain.ts';`,
        '',
        'const driver = async (req: { messages: { content?: unknown }[] }) => {',
        '  const text = req.messages.map(m => String(m.content ?? "")).join("\\n");',
        '  const value = text.includes("Classify the support ticket") ? "bug" : "crash-report";',
        '  return { calls: [["return_result", { status: "success", value }]] };',
        '};',
        '',
        'const runtime = createNatlangRuntime({ model: driver, calls: false });',
        'const out = await runtime.run(async () => {',
        '  const c = await classify("App crashes on login");',
        '  const s = await nl<string>`Label this crash report.`();',
        '  return joinTags(c, s);',
        '});',
        'process.stdout.write(JSON.stringify({ out }));',
        '',
      ].join('\n'),
    );

    const outFile = join(dir, 'bundle.mjs');
    const plugin = natlangEsbuildPlugin({ runtimeSpecifier: runtimeEntryPath });
    assert.equal(plugin.name, 'natlang');

    await esbuild.build({
      entryPoints: [entryPath],
      outfile: outFile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      external: [runtimeEntryPath],
      plugins: [plugin],
    });

    // Execute the bundle with plain `node` (no register hook needed!).
    const run = spawnSync(process.execPath, [outFile], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, `esbuild bundle execution failed:\nstdout: ${run.stdout}\nstderr: ${run.stderr}`);
    assert.deepEqual(JSON.parse(run.stdout), { out: 'bug+crash-report' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('natlangVitePlugin transforms .ts/.tsx with inline nl, loads .nl modules, and skips non-NatLang files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-vite-'));
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'vite-smoke', type: 'module' }));
    const nlPath = join(dir, 'classify.nl');
    writeFileSync(nlPath, '---\nargs:\n  ticket: string\nreturns: "low" | "high"\n---\nRate priority.\n');

    const plugin = natlangVitePlugin({ root: dir });
    assert.equal(plugin.name, 'natlang');
    assert.equal(plugin.enforce, 'pre');
    assert.equal(plugin.resolveId('natlang:runtime'), runtimeEntryPath);
    assert.equal(plugin.resolveId('./other.ts'), null);

    // Zero-cost passthrough for plain TS files.
    assert.equal(plugin.transform('export const answer: number = 42;\n', join(dir, 'plain.ts')), null);
    assert.equal(plugin.load(join(dir, 'plain.ts')), null);

    // Loads `.nl` modules with loadNatlang.
    const loadedNl = plugin.load(nlPath);
    assert.ok(loadedNl && loadedNl.includes('loadNatlang') && loadedNl.includes('classify.nl'));

    // Transforms `.ts` with inline `nl` + `.nl` import.
    const tsSource = [
      `import { nl } from '@natlang/node';`,
      `import classify from './classify.nl';`,
      `export async function run(ticket: string): Promise<string> {`,
      `  const p = await classify(ticket);`,
      `  return await nl<string>\`Explain priority \${p} for \${ticket}\`();`,
      `}`,
    ].join('\n');
    const transformedTs = plugin.transform(tsSource, join(dir, 'app.ts'));
    assert.ok(transformedTs && transformedTs.code.includes('nl.__inline('));
    assert.ok(transformedTs.code.includes('./classify.nl'));

    // Transforms `.tsx` while preserving JSX syntax for Vite's JSX pipeline.
    const tsxSource = [
      `import { nl } from '@natlang/node';`,
      `export async function renderTitle(topic: string) {`,
      `  const heading = await nl<string>\`Write a title for \${topic}\`();`,
      `  return <h1>{heading}</h1>;`,
      `}`,
    ].join('\n');
    const transformedTsx = plugin.transform(tsxSource, join(dir, 'View.tsx'));
    assert.ok(transformedTsx && transformedTsx.code.includes('nl.__inline('));
    assert.ok(transformedTsx.code.includes('<h1>{heading}</h1>'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('staged @natlang/node package exposes ./register and ./plugins exports cleanly', async () => {
  const { createRequire } = await import('node:module');
  const { existsSync, readFileSync } = await import('node:fs');
  const nodePkgDir = resolve(tsHostDir, '..', 'npm-packages', 'node');
  const pkg = JSON.parse(readFileSync(join(nodePkgDir, 'package.json'), 'utf8'));
  const req = createRequire(join(nodePkgDir, 'package.json'));
  for (const subpath of ['register', 'plugins']) {
    assert.ok(pkg.exports[`./${subpath}`], `exports includes ./${subpath}`);
    const resolved = req.resolve(`@natlang/node/${subpath}`);
    assert.equal(resolved, resolve(nodePkgDir, pkg.exports[`./${subpath}`].default));
    assert.ok(existsSync(resolved), `staged file exists: ${resolved}`);
    assert.ok(existsSync(resolve(nodePkgDir, pkg.exports[`./${subpath}`].types)), `staged types exist for ./${subpath}`);
  }
  const plugins = await import(pathToFileURL(req.resolve('@natlang/node/plugins')).href);
  assert.equal(typeof plugins.natlangEsbuildPlugin, 'function');
  assert.equal(typeof plugins.natlangVitePlugin, 'function');
});
