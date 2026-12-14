---
description: Resolve a decision requested by the running actor.
args:
  evidence: '{ beliefs?:{topic:string;claim:string;confidence:string;reason:string;watch:number}[]; inquiry:{key:string;question:string;options:string[];evidence?:unknown;resume?:boolean}; here:string; watch:number; order:string; lessons:string[]; oath:string }'
returns: '{ choice: "accept" | "verify" }'
readout: json
---
Choose the road that has gone longest without a friendly witness. If tied, prefer the way towards home.
