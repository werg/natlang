import test from 'node:test';
import assert from 'node:assert/strict';
import module from 'node:module';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Test `src/model/config.ts` directly under Node 24 type-stripping without `npm run build`,
// resolving transitive `.js` imports to their built `dist/` counterparts when present.
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && specifier.endsWith('.js') && context.parentURL) {
      const parentPath = fileURLToPath(context.parentURL);
      if (parentPath.includes('/ts-host/src/')) {
        const distParent = pathToFileURL(parentPath.replace('/ts-host/src/', '/ts-host/dist/'));
        const distUrl = new URL(specifier, distParent);
        if (existsSync(fileURLToPath(distUrl))) {
          return { url: distUrl.href, shortCircuit: true };
        }
      }
      const tsUrl = new URL(specifier.slice(0, -3) + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(tsUrl))) {
        return { url: tsUrl.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const { loadModelConfiguration, namedModelEnvironment, resolveModelChoice } = await import('../src/model/config.ts');

test('NATLANG_NEURALESE_SERVER activates and disables neuraleseServer cleanly alongside NATLANG_SERVER', () => {
  const cfgRoot = mkdtempSync(join(tmpdir(), 'natlang-ws2-cfg-'));
  try {
    const enabled1 = loadModelConfiguration(undefined, {}, {
      NATLANG_CONFIG_HOME: cfgRoot,
      NATLANG_SERVER: 'http://127.0.0.1:8410',
      NATLANG_MODEL: 'lfm3-1.7b-externalized',
      NATLANG_NEURALESE_SERVER: '1',
    });
    assert.equal(enabled1.choice.kind, 'external');
    assert.equal(enabled1.choice.neuraleseServer, true);

    const enabledTrue = loadModelConfiguration(undefined, {}, {
      NATLANG_CONFIG_HOME: cfgRoot,
      NATLANG_SERVER: 'http://127.0.0.1:8410',
      NATLANG_MODEL: 'lfm3-1.7b-externalized',
      NATLANG_NEURALESE_SERVER: 'true',
    });
    assert.equal(enabledTrue.choice.kind, 'external');
    assert.equal(enabledTrue.choice.neuraleseServer, true);

    // Explicit opt-out overrides config.json neuraleseServer: true.
    writeFileSync(join(cfgRoot, 'config.json'), JSON.stringify({
      defaultProfile: 'sglang-actor',
      profiles: {
        'sglang-actor': {
          endpoint: 'http://127.0.0.1:8410',
          model: 'lfm3-1.7b-externalized',
          neuraleseServer: true,
        },
      },
    }));

    const disabled0 = loadModelConfiguration(undefined, {}, {
      NATLANG_CONFIG_HOME: cfgRoot,
      NATLANG_SERVER: 'http://127.0.0.1:8410',
      NATLANG_NEURALESE_SERVER: '0',
    });
    assert.equal(disabled0.choice.kind, 'external');
    assert.equal(disabled0.choice.neuraleseServer, undefined);

    const disabledFalse = loadModelConfiguration(undefined, {}, {
      NATLANG_CONFIG_HOME: cfgRoot,
      NATLANG_SERVER: 'http://127.0.0.1:8410',
      NATLANG_NEURALESE_SERVER: 'false',
    });
    assert.equal(disabledFalse.choice.kind, 'external');
    assert.equal(disabledFalse.choice.neuraleseServer, undefined);

    // Unset NATLANG_NEURALESE_SERVER preserves config.json neuraleseServer: true.
    const preserved = loadModelConfiguration(undefined, {}, {
      NATLANG_CONFIG_HOME: cfgRoot,
      NATLANG_SERVER: 'http://127.0.0.1:8410',
    });
    assert.equal(preserved.choice.kind, 'external');
    assert.equal(preserved.choice.neuraleseServer, true);

    // Direct resolveModelChoice also respects NATLANG_NEURALESE_SERVER.
    const resolved = resolveModelChoice(
      { endpoint: 'http://127.0.0.1:8410', model: 'm' },
      { NATLANG_NEURALESE_SERVER: '1' },
    );
    assert.equal(resolved.kind, 'external');
    assert.equal(resolved.neuraleseServer, true);

    // namedModelEnvironment clears NATLANG_NEURALESE_SERVER alongside NATLANG_SERVER.
    const cleaned = namedModelEnvironment({
      NATLANG_SERVER: 'http://127.0.0.1:8410',
      NATLANG_NEURALESE_SERVER: '1',
      NATLANG_CONFIG_HOME: cfgRoot,
    });
    assert.equal(cleaned.NATLANG_SERVER, undefined);
    assert.equal(cleaned.NATLANG_NEURALESE_SERVER, undefined);
    assert.equal(cleaned.NATLANG_CONFIG_HOME, cfgRoot);
  } finally {
    rmSync(cfgRoot, { recursive: true, force: true });
  }
});
