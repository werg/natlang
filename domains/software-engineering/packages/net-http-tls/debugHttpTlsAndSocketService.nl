---
description: Diagnose HTTP/HTTPS, reverse-proxy, TLS certificate/SAN/chain, and TCP socket failures systematically across transport, TLS, and application layers.
args:
  serviceGoal: string
  observedNetworkDiagnostics: string
  configAndCodeExcerpt: string
returns: { failingLayer: string; rootCause: string; concreteFixes: string[]; endToEndCurlOrSocketChecks: string[] }
---
Diagnose the network or TLS issue for `serviceGoal` using `observedNetworkDiagnostics` and `configAndCodeExcerpt`:

1. **Isolate `failingLayer` & `rootCause`:** Separate bind/port/firewall issues (L4), TLS cert/key/SAN/CA/SNI errors, reverse-proxy upstream/header routing errors, and HTTP status/body/serialization bugs (L7).
2. **Concrete fixes (`concreteFixes`):** Specify exact config, certificate generation (always including `subjectAltName` and proper CA signing), or server code fixes.
3. **Verify (`endToEndCurlOrSocketChecks`):** Provide exact `openssl` / `curl -i` / socket client checks covering both happy paths and error status codes.
