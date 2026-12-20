---
description: Diagnose a local HTTP, TCP socket, or TLS service failure and design a minimal verified fix.
args:
  taskPrompt: string
  observedOutput: string
returns: "{ layer: 'tcp' | 'tls' | 'http' | 'application'; rootCause: string; verificationProbes: string[] }"
---
Inspect `taskPrompt` and `observedOutput`:

1. Classify whether the fault sits at TCP bind/connect, TLS handshake/certificate validation, HTTP protocol framing/headers, or application handler logic.
2. Identify the exact mismatch (port/host bind, SAN/CA trust, content-length/chunking, socket lifecycle, or timeout).
3. Return deterministic local `verificationProbes` (`curl`, `openssl`, or loopback client checks) that confirm the fix without hanging.
