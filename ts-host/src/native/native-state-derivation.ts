/** Immutable optimized-state payload/origin verifier. Numeric optimizer
 * execution is reverified by the Python consumer under its bound Torch CPU
 * runtime; this codec does not claim to implement Torch's Adam arithmetic. */
import {nativeCanonicalJson,type NativeStateArtifact,type NativeTensorArtifact,type NeuraleseStore,type NativeStateTensor} from './neuralese-store.js';
import {validateNativeStateDerivation} from './native-derivative-contract.js';
function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  if (a === b) return true;
  let i = 0;
  const len = a.length;
  if (((a.byteOffset | b.byteOffset) & 3) === 0) {
    const words = len >>> 2;
    const ua = new Uint32Array(a.buffer, a.byteOffset, words);
    const ub = new Uint32Array(b.buffer, b.byteOffset, words);
    for (let w = 0; w < words; w++) if (ua[w] !== ub[w]) return false;
    i = words << 2;
  }
  for (; i < len; i++) if (a[i] !== b[i]) return false;
  return true;
}
const equalTensor=(a:NativeStateTensor|undefined,b:NativeStateTensor|undefined)=>!!a&&!!b&&a.dtype===b.dtype&&
  JSON.stringify(a.shape)===JSON.stringify(b.shape)&&equalBytes(a.data,b.data);
export async function verifyNativeStateDerivation(store:Pick<NeuraleseStore,'getNativeState'|'getNativeTensorArtifact'>,
    artifact:Omit<NativeStateArtifact,'id'>,seen=new Set<string>(),verifyAncestors=true):Promise<void>{
  const value=artifact.metadata.derivation;
  validateNativeStateDerivation(value);if(!value)return;
  if(seen.has(value.parent_state_id))throw new RangeError('native derivation ancestry is cyclic');
  const nested=new Set(seen);nested.add(value.parent_state_id);
  const parent=await store.getNativeState?.(value.parent_state_id);
  if(!parent)throw new RangeError('optimized native state needs its exact archived parent');
  if(verifyAncestors)await verifyNativeStateDerivation(store,parent,nested,true);
  const gradient=await store.getNativeTensorArtifact?.(value.gradient_id),update=await store.getNativeTensorArtifact?.(value.update_artifact_id);
  const prior=value.optimizer_state_parent_id===null?undefined:await store.getNativeTensorArtifact?.(value.optimizer_state_parent_id);
  const program=value.program_id===null?undefined:await store.getNativeTensorArtifact?.(value.program_id);
  verifyNativeStateDerivationRecords(artifact,parent,gradient,update,prior,program);
}

/** Pure payload/provenance check, reused by synchronous portable-file decoding. */
export function verifyNativeStateDerivationRecords(artifact:Omit<NativeStateArtifact,'id'>,parent:NativeStateArtifact,
    gradient:NativeTensorArtifact|undefined,update:NativeTensorArtifact|undefined,prior?:NativeTensorArtifact,program?:NativeTensorArtifact):void {
  const value=artifact.metadata.derivation;
  validateNativeStateDerivation(value);if(!value)return;
  if(parent.id!==value.parent_state_id)throw new RangeError('optimized native state parent binding changed');
  const origin=parent.metadata.derivation?.origin_state_ids??[parent.id];
  if(nativeCanonicalJson(origin)!==nativeCanonicalJson(value.origin_state_ids))throw new RangeError('optimized native state changed its original producer provenance');
  // the parent's producer kind does not carry over: optimized values are no longer its tokens' forward
  const {derivation:_,producer_kind:___,...before}=parent.metadata,
    {derivation:__,...after}=artifact.metadata;
  if(nativeCanonicalJson(before)!==nativeCanonicalJson(after))throw new RangeError('optimized native state changed text, native basis or adapter provenance');
  const expectedBase=parent.metadata.adapter_binding?.base_native_identity??{
    checkpoint_sha256:parent.metadata.checkpoint_sha256,architecture:parent.metadata.architecture,
    tokenizer_fingerprint:parent.metadata.tokenizer_fingerprint,embedding_weight_sha256:parent.metadata.embedding_weight_sha256};
  if(!gradient||!update||gradient.metadata.kind!=='state-gradient'||gradient.metadata.source_artifact_id!==parent.id||
    update.metadata.kind!=='parameter-update'||update.metadata.source_artifact_id!==gradient.id||
    nativeCanonicalJson(gradient.metadata.native_identity)!==nativeCanonicalJson(expectedBase)||
    nativeCanonicalJson(update.metadata.native_identity)!==nativeCanonicalJson(gradient.metadata.native_identity)||
    nativeCanonicalJson(Object.keys(gradient.tensors).sort())!==nativeCanonicalJson(value.updated_tensor_names)||
    nativeCanonicalJson(Object.keys(update.tensors).sort())!==nativeCanonicalJson(value.updated_tensor_names)||
    (gradient.metadata.provenance.derivative_program_id??null)!==value.program_id||
    nativeCanonicalJson(update.metadata.provenance)!==nativeCanonicalJson({schema:value.schema,parent_state_id:parent.id,
      optimizer:value.optimizer,step:value.step,optimizer_state_parent_id:value.optimizer_state_parent_id,derivative_program_id:value.program_id,arithmetic:value.arithmetic}))
    throw new RangeError('optimized native state update, gradient, optimizer or program binding differs');
  if(nativeCanonicalJson(Object.keys(parent.tensors).sort())!==nativeCanonicalJson(Object.keys(artifact.tensors).sort())||
    Object.entries(parent.tensors).some(([name,tensor])=>!equalTensor(artifact.tensors[name],value.updated_tensor_names.includes(name)?update.tensors[name]:tensor)))
    throw new RangeError('optimized native state changed an unselected tensor or differs from its numeric update');
  if(value.optimizer_state_parent_id===null){if(value.step!==1)throw new RangeError('new native state history must begin at step one');}
  else{
    if(!prior||prior.metadata.kind!=='optimizer-state'||prior.metadata.source_artifact_id!==parent.id||
      nativeCanonicalJson(prior.metadata.native_identity)!==nativeCanonicalJson(gradient.metadata.native_identity)||
      prior.metadata.provenance.scope!==value.schema||prior.metadata.provenance.optimizer!==value.optimizer.name||prior.metadata.provenance.step!==value.step-1)
      throw new RangeError('optimized native state lacks its exact previous optimizer history');
  }
  if(value.program_id!==null&&program?.metadata.kind!=='derivative-program')
    throw new RangeError('optimized native state lacks its executable derivative program');
}
