/**
 * A chat transport that answers each request with the Codex CLI (`codex exec`) and the user's own Codex sign-in.
 * The CLI keeps its credentials fresh itself, so nothing here copies or refreshes a token. Each request runs as one
 * ephemeral, read-only, tool-less session in an empty directory; the reply text is returned as a chat completion.
 * A request that offers tools asks the model for the runtime's eval call as raw JSON. Use it with
 * `chatCompletionModelTurn(codexCliTransport({ model }))`.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChatTransport } from './chat-completion.js';

export type CodexCliOptions = {
  /** The Codex model id, as `codex exec -m` takes it. */
  model: string;
  /** Reasoning effort (`model_reasoning_effort`); default low. */
  effort?: 'minimal' | 'low' | 'medium' | 'high';
  /** The executable (default `codex`). */
  command?: string;
  /** The environment the CLI sees (default: PATH, HOME and CODEX_HOME of this process). */
  env?: Record<string, string>;
};

type Message = { role?: string; content?: unknown };
type Body = { messages?: Message[]; tools?: unknown[] };

export function codexCliTransport(options: CodexCliOptions): ChatTransport {
  if (!options || typeof options.model !== 'string' || !options.model.trim())
    throw new TypeError('codexCliTransport needs { model }, a model id the Codex CLI accepts');
  const command = options.command ?? 'codex';
  const env = options.env ?? Object.fromEntries(['PATH', 'HOME', 'CODEX_HOME']
    .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]!]));
  return async (raw, signal) => {
    const body = raw as Body;
    const prompt = (body.tools?.length
      ? 'Act as the Natlang model. Write a complete experiment as one self-contained eval with all local variables declared ' +
        'in it. The host executes your tool calls and supplies results on the next turn. Respond with raw JSON ' +
        '{"calls":[["eval",{"code":"..."}]]} using the appropriate listed tools and arguments. Tools: ' + JSON.stringify(body.tools) + '\n'
      : 'Execute this Natlang JSON readout. Use only the supplied messages. Reply with raw JSON.\n') + JSON.stringify(body.messages ?? []);
    const cwd = await mkdtemp(join(tmpdir(), 'natlang-codex-'));
    try {
      const content = await new Promise<string>((resolve, reject) => {
        const child = spawn(command, ['exec', '--ignore-user-config', '--disable', 'shell_tool', '--ephemeral', '--skip-git-repo-check',
          '--sandbox', 'read-only', '-m', options.model, '-c', `model_reasoning_effort="${options.effort ?? 'low'}"`, '-'],
        { cwd, env, ...(signal ? { signal } : {}) });
        let out = '', err = '';
        child.stdout.on('data', data => { out += data; });
        child.stderr.on('data', data => { err = (err + data).slice(-2000); });
        child.on('error', reject);
        child.stdin.on('error', () => {});
        child.on('close', code => {
          if (code || !out.trim()) {
            const detail = err.split('\n').filter(line => /error/i.test(line)).slice(-2).join(' ').slice(0, 400);
            reject(Object.assign(new Error(`codex-cli-failed: the Codex CLI gave no answer (exit ${code}). Check \`codex login\` ` +
              `and access to ${options.model}.${detail ? ' ' + detail : ''}`), { code: 'codex-cli-failed' }));
          } else resolve(out.trim());
        });
        child.stdin.end(prompt);
      });
      return { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }] };
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  };
}
