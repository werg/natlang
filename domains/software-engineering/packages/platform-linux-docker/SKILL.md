# Linux, Container & Daemon Runtime Playbook

Compose `auditEnvironmentAndPermissions.nl`, `recoverArtifactExecution.nl`, and `diagnoseContainerAndDaemonState.nl` for Linux containers, Dockerfiles, services, file permissions, and runtime environment tasks.

## First-Principles Linux & Container Engineering

1. **Inspect Exact Runtime Context First:**
   - Check user/UID (`id`), working directory (`pwd`), environment variables (`env`), mounted volumes (`df -h`, `mount`), file ownership/modes (`stat`), and running processes (`ps aux`).
   - Remember containers often have minimal tooling (no `systemd` PID 1, no network access, specific non-root UID, custom `PATH`/`WORKDIR`).
2. **Dockerfile & Artifact Hygiene:**
   - Verify base image architecture/packages, `WORKDIR`, `COPY` paths & permissions, `ENTRYPOINT` vs `CMD` exec-form JSON arrays (avoiding shell PID-1 signal swallowing!), `ENV`/`ARG` scoping, and non-interactive apt/pip installs without leftover caches.
   - Ensure produced executables/scripts have `+x` mode, LF endings, valid interpreter shebangs, and correct absolute/relative paths expected by the verifier.
3. **Daemon & Service Persistence:**
   - When a task requires starting or fixing a daemon, confirm it actually stays running (`ps`, `ss -tlnp`, health probe), writes expected logs/PID files, and survives clean client requests without crashing.
