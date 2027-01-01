---
description: Diagnose HTTP, TLS, DNS, socket, or local service failures layer by layer and plan the minimal reproducible verification probe.
args:
  symptom: string
  serviceConfig: string
  observedLogsOrProbe: string
returns: { failureLayer: "dns" | "tcp_socket" | "tls" | "http_protocol" | "application" | "proxy_env"; rootCause: string; fixSteps: string[]; probeCommand: string }
---
Diagnose the network or HTTP/TLS failure in `symptom`, `serviceConfig`, and `observedLogsOrProbe`:

1. **Isolate `failureLayer`:** Separate DNS resolution, TCP bind/listen/port conflict (`127.0.0.1` vs `0.0.0.0`, connection refused, timeout), TLS handshake/certificate chain/SAN/CA verification, HTTP framing/headers/status/redirects, application handler errors, and proxy environment variables (`HTTP_PROXY`, `NO_PROXY`).
2. **Identify `rootCause` and `fixSteps`:** State the exact configuration, certificate, routing, header, or timeout defect and the minimal clean fix.
3. **Provide `probeCommand`:** Give a bounded, deterministic verification command (e.g. `curl -fsS --max-time 5 ...` or `openssl s_client` / Python `urllib`/`ssl` check) that confirms end-to-end recovery cleanly.
