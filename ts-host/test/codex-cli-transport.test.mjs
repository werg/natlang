import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codexCliTransport, chatCompletionModelTurn, createNatlangRuntime, loadVirtualNatlang } from '../dist/index.js';

test('the Codex CLI transport runs one ephemeral read-only exec per request and returns its reply', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'codex-fake-'));
  const log = join(dir, 'args.txt');
  const fake = join(dir, 'codex');
  writeFileSync(fake, `#!/bin/sh\necho "$@" > ${log}\ncat > ${log}.stdin\necho '{"line":"Well met, Pella."}'\n`);
  chmodSync(fake, 0o755);
  const transport = codexCliTransport({ model: 'gpt-test', command: fake, env: { PATH: process.env.PATH } });
  const fn = loadVirtualNatlang({ 'g.nl': '---\nargs: { name: string }\nreturns: "{ line: string }"\nreadout: json\n---\nGreet name.\n' }, 'g.nl');
  const runtime = createNatlangRuntime({ model: { driver: chatCompletionModelTurn(transport) }, calls: false });
  assert.deepEqual(await runtime.run(() => fn('Pella')), { line: 'Well met, Pella.' });
  const args = readFileSync(log, 'utf8');
  for (const flag of ['exec', '--ephemeral', '--sandbox read-only', '--disable shell_tool', '-m gpt-test', 'model_reasoning_effort="low"'])
    assert.ok(args.includes(flag), flag);
  assert.match(readFileSync(log + '.stdin', 'utf8'), /Pella/);
  const failing = join(dir, 'broken');
  writeFileSync(failing, '#!/bin/sh\necho "error: not signed in" >&2\nexit 2\n');
  chmodSync(failing, 0o755);
  await assert.rejects(codexCliTransport({ model: 'gpt-test', command: failing })({ messages: [] }), /codex-cli-failed.*codex login.*not signed in/);
  assert.throws(() => codexCliTransport({}), /needs \{ model \}/);
});
