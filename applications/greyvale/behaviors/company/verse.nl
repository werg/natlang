---
description: Resolve a decision requested by the running actor.
args:
  evidence: '{ beliefs?:{topic:string;claim:string;confidence:string;reason:string;watch:number}[]; inquiry:{key:string;question:string;options:string[];evidence?:unknown;resume?:boolean}; here:string; watch:number; order:string; lessons:string[]; oath:string }'
returns: '{ choice: "accept" | "verify" }'
readout: json
---
Keep your superior in sight when duty permits. Wait if the road is unsafe or your oath calls you elsewhere.
