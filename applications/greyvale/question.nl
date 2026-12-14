---
description: Resolve a decision requested by the running actor.
args:
  evidence: '{ inquiry:{key:string;question:string;options:string[];evidence?:unknown;resume?:boolean}; here:string; watch:number; order:string; lessons:string[]; oath:string }'
returns: '{ choice: "accept" | "verify" }'
readout: json
---
Read the question, your oath and local evidence. Return the choice that best serves your character. Treat testimony as fallible.
