/** Fresh realm per target case. The evaluator capability is never installed here. */
import { parentPort, workerData } from 'node:worker_threads';
import { enterEpisodeCallStore } from '../runtime/episode-call-store.js';
import * as runtime from '../platform/node.js';
import * as targetRuntime from './target-runtime.js';
import ts from 'typescript';
import { Folder,APPLY_TO_FOLDER } from '../native/scoped-fs.js';
import { loadVirtualNatlang } from '../runtime/virtual-project.js';
import { compileVirtualProject } from '../platform/node.js';
import { remoteDriver, type DriverCall } from '../runtime/driver.js';
// A worker started inside a collector episode records to that episode's store (runtime/episode-call-store.ts).
enterEpisodeCallStore(workerData.episodeCallStore);
class FixtureError extends Error {}
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
let sequence = 0;
parentPort!.on('message', message => {
  const request = pending.get(message.id);
  if (request) { pending.delete(message.id); message.error ? request.reject(new Error(message.error)) : request.resolve(message.value); }
});
try {
  const build = compileVirtualProject({ files: workerData.files }, targetRuntime, { programId: workerData.contract.programId, constrained: true, target: 'node', emit: !workerData.contract.entry.endsWith('.nl') });
  if (!build.ok) throw new Error('target build failed');
  const target = workerData.contract.entry.endsWith('.nl') ? loadVirtualNatlang(workerData.files, workerData.contract.entry) : build.require(workerData.contract.entry)[workerData.contract.exportName];
  const serviceDeclarations=Object.fromEntries(Object.entries(workerData.services??{}).map(([name,source])=>[name,ts.transpileDeclaration(source as string,{fileName:name+'.ts',compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText]));
  const services = Object.fromEntries(Object.entries(workerData.services ?? {}).map(([name, source]) => {
    const serviceBuild = compileVirtualProject({ files: { 'service.ts': source as string } }, runtime, { constrained: true, target: 'node' });
    if (!serviceBuild.ok) throw new FixtureError('fixture service failed compilation: '+name+'\n'+serviceBuild.diagnostics.filter(row=>row.severity==='error').map(row=>row.message).join('\n'));
    return [name, serviceBuild.require('service.ts')];
  }));
  if (typeof target !== 'function') throw new Error('target entry is not callable');
  const request = (role: 'executor' | 'decision', call: DriverCall) => new Promise<unknown>((resolve, reject) => {
    const id = sequence++; pending.set(id, { resolve, reject }); parentPort!.postMessage({ type: 'request', id, role, call });
  });
  const decision = workerData.decisionModel;
  const decisionModel = decision && (() => {
    const {scoresReplies, continuesReplies, images, ...settings} = decision;
    return {...settings, driver: Object.assign(remoteDriver(call => request('decision', call), scoresReplies, continuesReplies), images ? {images: true as const} : {})};
  })();
  const task = runtime.createNatlangRuntime({ model: {driver: remoteDriver(call => request('executor', call), workerData.decisions === true, workerData.continuesReplies === true)}, decisionModel, trace:trace=>parentPort!.postMessage({type:'trace',callId:trace.callId,events:trace.events.filter(event=>event.kind==='action'||event.kind==='model_request'||event.kind==='skill_use')}), services, serviceDeclarations, network: false, codeEdits: 'deny', seed: { mode: 'derived', root: workerData.seed }, limits: workerData.limits });
  const folder=workerData.folder?Folder.fromFiles(workerData.folder):undefined;
  const value = await task.run(() => folder ? (typeof (target as unknown as Record<PropertyKey,unknown>)[APPLY_TO_FOLDER]==='function'?folder.apply(target, ...workerData.args):target(folder,...workerData.args)) : target(...workerData.args));
  parentPort!.postMessage({ type: 'result', value: JSON.parse(JSON.stringify(value)),...(folder?{files:Object.fromEntries(folder.filePaths().map(path=>[path,new TextDecoder().decode(folder.readBytesSync(path))]))}:{}) });
} catch (error) {
  parentPort!.postMessage({ type: 'result', failureKind:error instanceof FixtureError?'fixture':'target', error: error instanceof Error ? error.message : String(error) });
}
parentPort!.close();
