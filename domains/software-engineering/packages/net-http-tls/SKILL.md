# Networking, HTTP & TLS Playbook

1. Always bind local test servers to `127.0.0.1` (and use an ephemeral port `0` when tests allow) so containers never conflict on reserved ports or fail IPv6 loopback binds.
2. Distinguish pre-connect errors (`ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT` before socket `connect`) from post-connect mid-stream errors (`ECONNRESET`, premature EOF) when classifying retries or idempotency.
3. For TLS/OpenSSL tasks, verify certificate chain, SANs, key/cert modulus match, and expiry directly with `openssl x509 -noout -text` and `openssl verify -CAfile`.
4. Test live endpoints deterministically with `curl -fsS --max-time 5 -i` and always clean up background server PIDs on exit via `trap`.
