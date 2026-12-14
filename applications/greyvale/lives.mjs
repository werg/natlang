// The running valley attached to each campaign state, so any part of the world can reach a person's program
// (to interrupt it with a new order, or restart it after learning) without importing the runtime itself.
const lives = new WeakMap()
/** The running valley of a state, if one is attached. */
export const lifeOf = (s) => lives.get(s)
export const attach = (s, life) => lives.set(s, life)
