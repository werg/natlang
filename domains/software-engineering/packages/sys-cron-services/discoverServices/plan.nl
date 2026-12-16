---
description: Determine the next discovery checks and evidence-grounded service findings.
args:
  keyword: string
  observations: string
returns: { nextSteps: string[]; findings: string[]; complete: boolean }
---

1. Treat keyword as literal data. Quote it as a shell argument (cron.ts shellArgument), match case-insensitively and literally (grep -Fi --), and do not interpolate it as shell syntax or a regular expression.
2. Check observed evidence that systemd is usable, not just systemctl installed. Containers may not have systemd as PID 1; probe a manager query and inspect its output and exit status. A degraded manager may still be queryable.
3. If usable, search both loaded service units (systemctl list-units --all --type=service --no-pager) and installed unit files (systemctl list-unit-files --type=service --no-pager). Deduplicate matching unit names and query each with systemctl status --no-pager -- followed by a quoted name. Inactive and not-found status exit codes are reportable states, not fatal script errors. Distinguish query errors from no matches.
4. Otherwise capture service --status-all including stderr and inspect /etc/init.d. Record unavailable tools, permission errors, and limitations; do not infer absence from an unavailable manager. Label any ps output as processes rather than managed-service status.
5. Report commands and observed output. Explicitly report no keyword matches. Do not invent output. If evidence is insufficient, provide concrete nextSteps and complete=false. Use complete=true only once the available discovery sources and matching-unit checks are evidenced, with any unavailable managers and coverage limitations stated.
