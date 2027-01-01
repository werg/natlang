# Linux & Container Sandbox Playbook

Compose `recoverArtifactExecution.nl` and `auditEnvironmentAndPermissions.nl` whenever an artifact fails to run, cannot locate files, or behaves differently across shells/containers:

1. **Ground paths in the live workspace:** Verify `pwd`, directory contents, symlinks, and mount points before assuming `/app` or `/workspace` paths. Create output parent directories explicitly before writing deliverables.
2. **Check binary, shebang, CRLF, and permissions:** Confirm the target executable exists on `PATH`, has execute permissions (`chmod +x`), uses LF line endings (no `\r` in shebangs), and loads its required shared libraries or environment variables.
3. **Inspect real exit codes and stderr:** Never infer success from silent output. Capture exit code, stdout, and stderr; verify output files exist, are non-empty, and match the requested schema or permissions.
4. **Stay strictly within workspace boundaries:** Never modify system files or unrelated fixtures unless explicitly instructed, and remove any temporary files you create.
