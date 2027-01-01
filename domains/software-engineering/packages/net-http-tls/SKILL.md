# HTTP, TLS & Network Service Playbook

Use `diagnoseNetworkService.nl` to isolate network and service issues cleanly by layer:

1. **Walk the stack bottom-up:** Verify listening port/bind address (`ss`/`lsof`), TCP reachability, TLS cert/SAN/CA chain, HTTP status/headers/content-type, and application payload in order.
2. **Always bound network probes:** Pass explicit timeouts (`--max-time 5`) and fail on HTTP errors (`-f`) so probes never hang or silently pass on 4xx/5xx responses.
3. **Verify both positive and error paths:** Confirm healthy responses, expected status codes, headers, and graceful shutdown/cleanup of any temporary local test server.
