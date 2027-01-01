# HTTP, TLS & Network Service Playbook

Compose `diagnoseNetworkService.nl` and `debugHttpTlsAndSocketService.nl` for HTTP/HTTPS servers, reverse proxies, TLS certificates, REST APIs, and TCP/UDP socket debugging.

## First-Principles Networking & TLS Craft

1. **Layered Isolation (L3/L4 -> TLS -> L7 HTTP):**
   - **Port & Binding:** Verify the server is listening on the right interface and port (`ss -tlnp`), distinguishing `127.0.0.1` loopback vs `0.0.0.0` all-interfaces and IPv4 vs IPv6 (`::1`).
   - **TLS Handshake & Cert Chain:** Inspect certificates explicitly with `openssl x509 -in cert.pem -noout -subject -issuer -dates -ext subjectAltName` and verify chains with `openssl verify -CAfile ca.pem cert.pem` + `openssl s_client -connect host:port -servername host`. Remember modern clients require **SAN (`subjectAltName`)** entries (CN alone fails!), matching private key modulus, and valid `NotBefore`/`NotAfter` dates.
   - **HTTP Protocol Details:** Check exact status codes, `Content-Type` / `Content-Length` / `Transfer-Encoding`, redirect handling (`curl -iL`), header casing (HTTP headers are case-insensitive), JSON encoding, CORS/auth headers, and clean keep-alive/connection shutdown.
2. **Process & Socket Hygiene:**
   - Enable `SO_REUSEADDR` on local test servers, never hardcode ports that conflict with existing listeners unless explicitly required by the spec, and verify end-to-end with `curl -fsS` (with `--cacert` for custom CAs) and real error-path requests (400/401/404/405).
