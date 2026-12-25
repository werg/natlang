import {validateCoefficientRuntime} from '../model/native-coefficient-policy.js';
import { guidanceRun } from '../native/training-guidance.js';

/**
 * Collection-specific OpenAI-compatible wire settings. No messages, tools or credentials. `x_natlang_guidance` is the one
 * run-level control that is not a wire setting: the collector hands it to the agent (`wireControls` leaves it out).
 */
export function chatRequestControls(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('chat request controls must be an object');
  const controls = value as Record<string, unknown>;
  const allowed = ['max_tokens', 'top_p', 'top_k', 'min_p', 'chat_template_kwargs', 'repetition_penalty', 'reasoning_effort',
    'x_natlang_adapters', 'x_natlang_position_memory', 'x_natlang_rl_capture', 'x_natlang_rl_top_k', 'x_natlang_guidance', 'x_natlang_native_protocol_recovery', 'guidance',
    'x_natlang_native_coefficient_policy', 'x_natlang_omit_seed', 'x_natlang_host_call_fields',
    'x_natlang_history_reasoning', 'x_natlang_include_thoughts'];
  if (Object.keys(controls).some(key => !allowed.includes(key))) throw new Error('unsupported chat request control');
  if (controls.x_natlang_rl_capture !== undefined && typeof controls.x_natlang_rl_capture !== 'boolean')
    throw new Error('x_natlang_rl_capture must be boolean');
  // Score-centered RL (serve/http.py): the native sampler's top-k log-probs per sampled position, inside the capture.
  // Captured rollouts record top-k by default on the native server; 0 opts out.
  if (controls.x_natlang_rl_top_k !== undefined && (!Number.isSafeInteger(controls.x_natlang_rl_top_k) ||
      Number(controls.x_natlang_rl_top_k) < 0 || Number(controls.x_natlang_rl_top_k) > 4096 || controls.x_natlang_rl_capture !== true))
    throw new Error('x_natlang_rl_top_k must be an integer in [0, 4096] alongside x_natlang_rl_capture: true');
  // JOLT+ (and memetic) training guidance: the world's custody-checked facts (rl/jolt.py guidance_controls). The agent
  // writes each call's guidance in-run (native/training-guidance.ts); the engine records it in the RL capture.
  if (controls.x_natlang_guidance !== undefined) {
    guidanceRun(controls.x_natlang_guidance);
    if (controls.x_natlang_rl_capture !== true)
      throw new Error('guidance-run-invalid: x_natlang_guidance is recorded training guidance; set x_natlang_rl_capture: true');
  }
  if (controls.x_natlang_native_protocol_recovery !== undefined && typeof controls.x_natlang_native_protocol_recovery !== 'boolean')
    throw new Error('x_natlang_native_protocol_recovery must be boolean');
  if (controls.x_natlang_omit_seed !== undefined && controls.x_natlang_omit_seed !== true)
    throw new Error('x_natlang_omit_seed may only be true');
  if (controls.x_natlang_host_call_fields !== undefined && (!controls.x_natlang_host_call_fields ||
      typeof controls.x_natlang_host_call_fields !== 'object' || Array.isArray(controls.x_natlang_host_call_fields)))
    throw new Error('x_natlang_host_call_fields must be an object of tool-call fields');
  if (controls.x_natlang_include_thoughts !== undefined && controls.x_natlang_include_thoughts !== true)
    throw new Error('x_natlang_include_thoughts may only be true');
  if (controls.x_natlang_history_reasoning !== undefined &&
      !['both', 'reasoning', 'reasoning_content', 'none'].includes(String(controls.x_natlang_history_reasoning)))
    throw new Error('x_natlang_history_reasoning must be both, reasoning, reasoning_content or none');
  if (controls.guidance !== undefined && controls.guidance !== false)
    throw new Error('collection guidance control may only disable guidance');
  if (controls.max_tokens !== undefined && (!Number.isSafeInteger(controls.max_tokens) || Number(controls.max_tokens) < 1))
    throw new Error('max_tokens must be a positive integer');
  if (controls.reasoning_effort !== undefined && (typeof controls.reasoning_effort !== 'string' ||
      !['none', 'minimal', 'low', 'medium', 'high'].includes(controls.reasoning_effort)))
    throw new Error('reasoning_effort must be none, minimal, low, medium or high');
  if (controls.x_natlang_position_memory !== undefined && typeof controls.x_natlang_position_memory !== 'boolean')
    throw new Error('x_natlang_position_memory must be boolean');
  // S7 RL rollouts sample an adapter policy held by the Neuralese server: [{id, scale}] (serve/http.py),
  // optionally carrying a Shared-Basis LoRA core file path (`shared_basis_cores`).
  if (controls.x_natlang_adapters !== undefined && (!Array.isArray(controls.x_natlang_adapters) ||
      !controls.x_natlang_adapters.every(item => item && typeof item === 'object' && !Array.isArray(item) &&
        typeof (item as { id?: unknown }).id === 'string' && Number.isFinite((item as { scale?: unknown }).scale) &&
        ((item as { shared_basis_cores?: unknown }).shared_basis_cores === undefined ||
          (typeof (item as { shared_basis_cores?: unknown }).shared_basis_cores === 'string' &&
            ((item as { shared_basis_cores: string }).shared_basis_cores).length > 0)) &&
        Object.keys(item).every(key => key === 'id' || key === 'scale' || key === 'shared_basis_cores'))))
    throw new Error('x_natlang_adapters must be a list of {id, scale} adapter references');
  if(controls.x_natlang_native_coefficient_policy!==undefined)validateCoefficientRuntime(controls.x_natlang_native_coefficient_policy);
  const serialized = JSON.stringify(controls);
  if (/"(?:apiKey|api_key|authorization|headers|messages|tools|endpoint)"\s*:/i.test(serialized)) throw new Error('credentials and conversation content are forbidden in chat controls');
  return JSON.parse(serialized);
}

/** The controls that go on the wire: everything but the run-level `x_natlang_guidance`. */
export function wireControls(controls: Record<string, unknown>): Record<string, unknown> {
  const { x_natlang_guidance: _guidance, ...wire } = controls;
  return wire;
}
