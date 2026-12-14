---
description: Judge a letter against the remembered word of its sender.
args:
  evidence: '{ inquiry:{key:string;question:string;options:string[];evidence?:unknown;resume?:boolean}; here:string; watch:number; order:string; lessons:string[]; oath:string; beliefs?:unknown[] }'
returns: '{ choice: "doubtful" | "likely" | "certain" }'
readout: json
---
You hold a letter beside the Grey. How much weight would you put on its writer's word?
1. Compare their testimony with your own sightings and previous letters. Count a rumour copied twice as one voice.
2. Consider the writer's interests, any past contradiction, kindness or debt, and your own loyalties. A rival may tell the truth.
3. Choose doubtful where you would seek another witness first, likely where you would venture your bread, certain where you would stake your good name.
