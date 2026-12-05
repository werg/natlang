/** Exact public tool-schema projection shared by HTTP, Pi and browser hosts, with no transport dependencies. */
type Json = Record<string, unknown>;

/** Tool schemas as the model sees them: the runtime's private annotations (`x-natlang…`, `x-optional`) removed. */
export function publicSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(publicSchema);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !key.startsWith('x-natlang') && key !== 'x-optional')
    .map(([key, item]) => [key, publicSchema(item)]));
  return value;
}

/** Tool definitions checked and reduced to what the model sees. */
export function modelTools(rawTools: unknown[]): Array<{ type: 'function'; function: { name: string } & Json }> {
  return rawTools.map((raw, index) => {
    const tool = raw as { type?: unknown; function?: { name?: unknown } };
    if (tool?.type !== 'function' || typeof tool.function?.name !== 'string') throw new TypeError(`model tool ${index} is invalid`);
    return publicSchema(tool) as { type: 'function'; function: { name: string } & Json };
  });
}

