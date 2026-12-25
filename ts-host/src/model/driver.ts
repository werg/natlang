import type { DecisionRequest, ModelTurnOptions, ModelTurnRequest } from '../protocol/model.js';
import type { ModelDriver } from '../runtime/runtime.js';
import type { ManagedModelSession } from './local-server.js';

/** A model session's turns, decisions and context window as a runtime model driver. */
export function sessionDriver(session: ManagedModelSession): ModelDriver {
  const driver: ModelDriver = Object.assign((request: ModelTurnRequest, signal?: AbortSignal, options?: ModelTurnOptions) => session.turn(request, signal, options),
    { ...(session.scoresReplies === false ? {} : { decide: (request: DecisionRequest, signal?: AbortSignal) => session.decide(request, signal) }),
      contextWindow: () => session.contextWindow(),
      ...(session.guidance ? { guidance: true as const } : {}),
      ...(session.continuesReplies ? { continuesReplies: true as const } : {}),
      ...(session.decisionOpening ? { decisionOpening: session.decisionOpening } : {}),
      ...(session.neuralese ? { neuralese: true as const, neuraleseRuntime: () => session.neuraleseRuntime!() } : {}) });
  // Live getter so multimodal capability discovered via `/v1/neuralese/info` on `prepare()` or `NATLANG_INLINE_IMAGES=0` reflects immediately.
  Object.defineProperty(driver, 'images', {
    get: () => session.images === true,
    enumerable: true,
    configurable: true,
  });
  return driver;
}
