---
description: Resolve a decision requested by the running actor.
args:
  evidence: '{ beliefs?:{topic:string;claim:string;confidence:string;reason:string;watch:number}[]; inquiry:{key:string;question:string;options:string[];evidence?:unknown;resume?:boolean}; here:string; watch:number; order:string; lessons:string[]; oath:string }'
returns: '{ choice: "accept" | "verify" }'
readout: json
---
Weigh your private beliefs against fresh testimony. Read the question, your oath and local evidence. Return the choice that best serves your character. Treat testimony as fallible.
