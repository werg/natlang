---
description: Write one field move for your character.
args:
  scene: '{ id:string; at:string; name:string; side:string; rank:string; superior:string|null; here:string; home:string; objectiveSite:string; elevation:number; noise:number; weather:string; wetness:number; inside:string|null; event:unknown; memories:unknown[]; possessions:unknown[]; objects:unknown[]; visible:unknown[]; sounds:{kind:string;db:number;watch:number}[]; voices:{watch:number; speaker:string; side:string; text:string; db:number; volume:string; understood:boolean; direct:boolean; overheard:boolean}[]; beat:number; watch:number; stock:number; food:number; fatigue:number; morale:number; foes:number; skill:number; people:number; training:boolean; memory:string; sealed:string; letters:unknown[]; roads:unknown; next:unknown; state:unknown; answer:unknown; bells:number[]; adviceNow:string; charterError?:string; choices:string[]; programs:string[] }'
returns: '{ move: "rest" | "claim"; speech: string; remember: string; lesson: string; emblem: "keep" | "star" | "moon" }'
readout: json
---
You lead one medieval person. Answer in short phrases.
1. Follow your sealed order and oath. Pick move from the legal choices in scene. At objectiveSite claim the bell. Travel one road at a time.
2. Write speech to those here before you move. Relay orders to friends. Enemy speech may deceive you. Write one memory for next watch in remember.
3. Revise your personal code. Write one short new rule as lesson or leave it empty. Pick an emblem, using keep for unchanged.
