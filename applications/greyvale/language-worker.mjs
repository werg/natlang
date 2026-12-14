import { parentPort } from 'node:worker_threads'
import { compileVirtualProjectProduct, formatDiagnostics } from '@natlang/node'

parentPort.on('message', ({ key, source }) => {
  try {
    const file = 'edition' + key + '/judge.nl'
    const files = { [file]: source, 'main.ts': "import judge from './" + file + "'; export default judge;" }
    const product = compileVirtualProjectProduct(
      { files },
      {
        programId: 'greyvale-' + key,
        target: 'node',
        runtimeSpecifiers: ['@natlang/node'],
        declarations: false,
        adaptation: false,
      },
    )
    if (!product.build.ok) throw Error(formatDiagnostics(product.build.diagnostics))
    parentPort.postMessage({ key, product })
  } catch (error) {
    parentPort.postMessage({ key, error: error.message })
  }
})
