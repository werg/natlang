# Cron and Linux service discovery

Use cron.ts exports directly in eval: pythonCronWrapper(bashrcPath, scriptPath), everySixHours(command), oddField(field, command), cronPath(path), shellArgument(value). These render text, not execution evidence. Paths must be absolute; command text is trusted caller-supplied shell syntax. Percent-bearing cron commands need an explicit escaping policy or a wrapper path.

Cron does not source .bashrc. Source the supplied readable file in the same Bash shell before exec python3; do not execute that config or mkdir its pathname. Interactive guards may skip exports: verify the needed environment under cron-like conditions. Direct crontab PATH assignments must be complete literals, not $PATH expansions.

Create requested parents and outputs using documented file APIs. Write the wrapper, use bash -n, chmod +x (TypeScript mode 0o755), then execute and inspect the generated report. Read back the crontab output: exactly five time fields followed by the command, minute 0 and hour */6 (or 0,6,12,18), not hour 6 or a seconds field. Write one entry line to the requested file. Syntax/readback alone do not prove execution.

Use discoverServices.nl and its discoverServices/plan.nl step for evidence-grounded service discovery. Query loaded and installed systemd services only after probing manager usability; otherwise inspect SysV sources. Keep unavailable managers and negative matches explicit, and never label process listings as managed-service status.
