# Republic of Tiny Machines

**Historical design.** Cloudlift supersedes this game. See the [current design](../applications/tiny-machines/DECOMPOSITION.md).

**Proposed game and implementation specification · 14 December 2026**

*Teach a machine to say “after you.” Come back and see what it built.*

A little brass robot and a porcelain one meet halfway across a wooden ruler. There is room for one. The brass one backs up. So does the porcelain one. They try again. Somewhere behind them, a pea rolls off a cart.

You hold down the talk key and say something to one of them.

**What could you teach just one machine that would still work when a hundred strangers use this bridge?**

That is one way into the game. The larger question is what happens when the things you teach become part of a culture you no longer control.

---

**Reading guide** · [Play the opening](#2-first-playable-story--the-right-of-way) · [Speak machine](#3-robotic-natural-language-is-the-main-instrument) · [Open a citizen's program](#6-each-citizen-is-a-natlang-codebase) · [Build the simulation](#10-simulation-and-natlang-architecture) · [Test inheritance](#the-inheritance-experiment) · [Grow a world](#13-a-republic-without-a-script) · [Automate playtests](#14-an-automated-playtest-studio) · [Measure engagement](#15-find-out-whether-people-care) · [Refine the game](#16-turn-playtests-into-better-builds) · [Plan the first release](#17-build-order-and-acceptance-gates)

## 0. Review and revisions — 14 December 2026

**Redirection, later on 14 December 2026.** The owner replaced the teaching game with a terrarium. The table is
seen from above and built by the player. Each machine is an event-driven program that can think at any point,
remember and rewrite itself. The player gives no rules; the game explains its mechanics. The side view, lessons,
conventions and taught controllers below are superseded; the design is in
[the decomposition](../applications/tiny-machines/DECOMPOSITION.md).

The fiction, the refusal of solution flags, private perspectives, the service ledger and the inheritance experiment
are right and stay. The review found six problems. Where this section and a later one disagree, this section wins;
the passages it overrides are corrected in place.

**1. Gate A carried the whole engine.** Constrained 3D rigid bodies at 120 Hz, voice, demonstration capture and gesture
streams are not needed to test the game's central claim: a convention taught in words survives being passed to a
stranger. The crossing is a contention problem on a one-dimensional road. Gate A is therefore a **side view of the
bench at axle height**: bodies move along surfaces (the ruler, the banks, the cup ramp) with exact kinematics at a fixed
30 Hz step. Water is counted in drops: a drop is a tracked parcel, and a cup holds a whole number of drops. A tilt
past the limit spills the top drop where it lands. 3D, general rigid bodies and fluid flow move to Gate B or later.
They are adopted when a playtest shows that a missing degree of freedom blocks a solution people try. Text plus
pointing is the Gate A instrument; voice is a later input service.

**2. One citizen, two kinds of code, no replayed turns.** §6.1 promised independent state loops. §6.2 also said each
durable await "closes a turn" and resumes on a new snapshot. That is the snapshot-and-replay design whose replays lost
answers in Greyvale. The revision:

- A **controller** is the citizen's own fast code: a pure method, run at every control sample, from the body's
  current senses and its private memory to one motor command. It runs in the shared routines sandbox: QuickJS, no
  host access, a step bound, a seeded random stream and a game clock. A controller that meets something it cannot
  classify returns a safe command (brake, hold the tray level) together with a question. It never waits on a model
  inside a control tick.
- A **mind** is the citizen as an actor on the host. It has a mailbox (heard sounds, words addressed to it, its
  controllers' questions, timers) and handles one message at a time. A handler really awaits its natlang functions,
  while the controllers keep the body safe in the meantime. A mind changes the world only by installing a controller
  edition, emitting a signal or speaking. Each of these is a message to the world.
- The **world** is the one authority. At each physics step it applies the commands it received, checks them against
  bodies, custody and the road, and records an event for each accepted or refused effect. A stale command (aimed at a
  revision the body has left) is refused with its reason; it is not silently re-targeted.
- **Recovery** is the only replay. Saving stores the world, each mind's mailbox and memory, each installed controller
  edition, and the answers of completed model calls. A mind that was mid-thought re-runs that handler with its recorded
  answers. A model answer is bound to its request and edition. An answer that arrives after its question is obsolete
  becomes a memory, not an action.

**3. The §6.2 example mixed the two.** `approach()` awaited motion inside control code. In the revision the crossing
policy is a controller, `(sense, memory) => command`. The judgment page is called by the mind when the controller asks.
The example in §6.2 is corrected accordingly.

**4. Too many functions at once.** Gate A needs six natlang functions, each one job a small model can finish:

| Function | Readout | Job |
| --- | --- | --- |
| `mind/heed.nl` | decision among the mind's open options | what to do with the next message: think, ask, teach, try, ignore |
| `lesson/understand.nl` | typed result | words, pointing and the listener's view → a lesson in the listener's own terms, or one clarifying question |
| `workshop/author.nl` | typed result (TypeScript source) | lesson, body manual and the installed controller → a new controller edition; it must type-check against the body contract and pass rehearsal on invented crossings before installation |
| `signal/interpret.nl` | decision among the sender's possible meanings, plus "unknown" | a recognized pulse pattern, who sent it and the private conventions → its meaning to this listener |
| `lesson/teach.nl` | typed result | the teacher's lesson, controller and the pupil's body → what to pass on: words, a demonstration, a copy of the method or nothing |
| `talk/say.nl` | text | the speaker's evidence, intent, obligations and idiom → one short line in its voice |

The other §10 folders (invent, translate, negotiate, review, deliberate) arrive with the gates that need them.

**5. Signals need an exact physical layer.** A Gate A emission is a sequence of pulses: a click, a whistle or a lamp
flash, each with a duration. Sound reaches a listener after a delay set by distance, and is lost below a threshold that
rises with the noise at the listener (a running cart, a lathe). Light needs a line of sight. Each listener's
recognizer turns arriving pulses into a pattern (short and long pulses separated by gaps). That pattern, never the
emitter's intent, is what reaches the mind. The Listening Glass shows the four strips from these exact records.

**6. Thinking time is part of the fiction, measured honestly.** On the reference machine a small local model answers a
scored judgment in 1–3 s on its GPU. A controller's safe default holds the body during that time. The citizen shows its
**winding key** turning, the spec's visible winding cycle, from the moment of the question to the answer. A slow model
therefore shows up as more waiting at the ruler, not as a frozen world. As §10 says, live play requires a working
natlang harness. Only the mechanical test lanes run without one, and they are labelled as such.

**Measurement (§12, §14–§16)** stays the direction. Gate A builds only what its exit needs: a run manifest, an event
journal that reproduces a run from its recorded model answers, and the service and transfer ledgers. The playtest
studio follows Gate A, built on the same journal.

## 1. The game in one evening

A real-time, single-player adventure and engineering sandbox set on a watchmaker's immense workbench. You inhabit a small, repairable machine called the **First Hand**. You have a voice, a swivelling lamp, two interchangeable tools and one vote. You can physically build the first version of almost anything. For the town to flourish, somebody else must be able to understand it, operate it, mend it and improve it while you are away.

In the suggested first history, the watchmaker has gone. A pea plant climbs the window. Its flowers are closing. When the last seedpod opens, the little machines intend to send a travelling workshop across the gap to the next bench, where they can raise a garden of their own.

You decide what sort of republic gets there. A guild of patient artisans might make one exquisite travelling box. A noisy federation of little workshops might lay a road and carry the whole town across. A gardener might train a vine over the gap and teach the next generation to travel on it.

**One ambition is an act of independence.** You stay on the old bench. Across the gap, machines you helped raise must establish a working settlement, diagnose an unfamiliar fault and bring the first seedling up without a fresh instruction from you. You can intervene to rescue them. They can try the independence trial again.

### What the player does

| In a few seconds | In a few minutes | Over an evening | Across generations |
| --- | --- | --- | --- |
| Drive, point, listen, grip, signal, catch a rolling part | Teach a routine, make a tool, inspect a misunderstanding, test a design | Organize a supply chain, negotiate access, open another district | See inventions combine, customs diverge and apprentices become inventors |

The pleasure is in deciding **where one small intervention would make the most difference**. Sometimes that is a sentence. Sometimes it is moving a screw three millimetres. Sometimes it is apologizing to the machine whose work you threw away.

### Design commitments

- Every consequential invention has a body, a program or both. Its operation remains visible at play speed.
- A machine can do something the designers never named. A new job is a program somebody made and a responsibility somebody accepted.
- The player can solve a local problem by hand. Repeated handholding has an opportunity cost elsewhere in the world.
- The first successful contraption should be funny. The hundredth should be a little moving.
- The player can enjoy the whole game without reading source. Every working invention can also be opened down to the actual Natlang and TypeScript that made it work.

## 2. First playable story — The Right of Way

The ruler rests across a drawer crack. A drop of condensation forms above the garden every few seconds. A small cart carries a catch cup toward the soil. An empty carrier is coming the other way. Both have a collision reflex, neither has met another traveller on a narrow road.

### First minute

| Beat | What we see | What the player can do |
| --- | --- | --- |
| Wake | A fingertip-sized lamp comes on beneath a thimble. Beyond it, the two robots back up in perfect synchrony. | Drive out. The camera lowers from the workbench to axle height. |
| Notice | The cup tilts. A bead of water trembles at its rim. One robot says “I can stop. I don't know when to start.” | Point to the cup, select a listener, speak or type. Lift the cup yourself if you prefer. |
| Teach | Hold the ruler in view and say “Let full carts through first.” | The listener turns its lens toward the cup. It may ask “How can I tell from this side?” |
| Show | The player puts a scrap of red silk on the cart, demonstrates the way to reverse, or fits a little weighing tongue to the approach. | Name the sign, guide a wheel through the movement or offer another solution. |
| Release | Let go. The machine acts from its own view. | Watch the first crossing, interrupt a mistake or ask “What are you waiting for?” |

These are authored starting conditions and possible responses. The simulation owns the crossing. A stalled negotiation, a dropped cup and a successful improvised bypass are all valid openings. Only show lines a machine actually uttered. A recorded trailer must identify its take.

### The second crossing is the hook

One wet wheel leaves a mark on the wood. A stranger approaches from under a ledger, carrying an empty red spool. It was never taught what the silk means.

The player sees whether the lesson survives. The original pupils may teach the stranger, ask for a different signal, appoint a keeper, build a passing bay or simply eat the delay. The stranger has its own interests and may refuse the arrangement.

Offer **Try the crossing again** at the nearby test bench. The player can run the same little scene with one condition changed. Keep real campaign history intact. A player who leaves with the bridge still awkward should have other things to do.

### Four legitimate approaches

1. **Etiquette.** Let the machine with the more fragile load go first. Both parties need a way to disclose their needs.
2. **Protocol.** Cut one brass ring. Whoever carries it may enter. Now someone must return it, and someone must notice if it goes missing.
3. **Geometry.** Add a second lane, a turntable or a notch to pull into. Spend material and accept the additional load.
4. **Change the problem.** Run a wick along the underside of the ruler. Water no longer needs a cart. The carriers might be delighted or furious.

No solution flag checks for silk, rings, yielding, wicks or a particular conversation. A marked cup measures water actually delivered. An approach counter measures waiting time on **both** banks. The root bed measures whether it stays moist without flooding.

## 3. Robotic natural language is the main instrument

The player can talk **to a robot, through a robot and like a robot**. Ordinary language is the entry point. The machines' sensors, bodies and shared history give words meaning. A few sessions in, players should find themselves tapping a rhythm on the desk because they know what a particular machine will do.

### 3.1 Speak and point

Press and hold a key or touch a portrait in reach. A fine filament connects the speaker to the intended listener. Other machines may hear. A private contact requires touching ports or passing a physical message.

While speaking or typing, point at objects, trace a path, tap a sound, circle a region or move a joint. The transcript gains small illustrated references. A gesture has a time, an originating body, a coordinate frame and a target as perceived at that moment.

> “When **this** starts to wobble like **that**, slow down until **here**. Then give her the short whistle.”

The player taps a cup, rocks it, traces the last stretch of ruler and points to a mechanic. The listener might have seen the cup and missed the mechanic. It can ask which person, request the demonstration again or propose a reversible trial. A machine without a camera may ask to feel the vibration instead.

A player can interrupt, correct a clause or say “Keep everything else.” Show exactly which part of the lesson the pupil thinks changed. Names can be local. “Mother” might mean a particular lathe in one shop and its designer in the next.

### 3.2 Teach by hand

At any reachable joint, ask the owner to share control. In demonstration mode, time slows and the machine records **what its sensors experienced**, including slips, contact, speed and effort. The player's hands appear as translucent porcelain fingertips. Release one joint at a time to see whether the pupil has learned that part.

The learner can infer a goal, propose a program and gesture through a dry run. The player can give positive and negative examples.

| Player action | What the pupil might learn | How to tell |
| --- | --- | --- |
| Carry a cup across a slope twice | Keep the rim level, vary wrist angle with slope | Reverse the slope and move the handle |
| Show a jam, then a harmless wobble | A jam persists while the drive turns and the belt does not | Change wheel colour and belt speed independently |
| Point to three places and say “take turns” | Rotate service among waiting stations | Close one station, reopen it and see who gets served |
| Say “Only when she asks” | Consent belongs to a particular person and action | Another machine repeats the request on her behalf |

The game keeps the original demonstrations with the lesson. A later apprentice can replay them, challenge an interpretation or contribute a counterexample. An example can be useful without being sufficient.

### 3.3 Machines have their own languages

Each chassis has a small physical repertoire. A bellows can whistle, a relay can click, a shutter can blink, a spring can tap the tabletop, a stylus can scratch a line. Machines can combine these channels and write their own encoders and listeners.

- **Sound** travels through air and through connected surfaces. A running lathe can mask speech. A knock may travel along a rail into a closed drawer.
- **Light** has direction, colour, duration and occlusion. A folded card can hide a signal. A polished spoon can redirect it.
- **Contact** carries pulses, measured values or a copied program through compatible ports.
- **Marks** persist on goods and surfaces. They can be copied, smudged, reinterpreted or become obsolete.

Receiving a signal, recognizing its source, decoding it, believing it and agreeing to act are distinct events. Give the player access to a machine's account of each, subject to that machine's consent.

**There is no global dictionary.** A pattern first exists as a physical event. An interpretation lives in a listener's private memory or executable code. A convention spreads by exposure, deliberate instruction, imitation or the transfer of a program. Two workshops can assign contradictory meanings to the same sequence.

### 3.4 A playable example — The Two Short Bells

A carrier invents two short clicks for “the far end is clear.” It teaches one friend. When the workshop gets noisy, the last click is sometimes lost. The friend proposes an acknowledgment. A visitor from the clock district interprets two clicks as “send the next cart.”

The player can open a little brass instrument called the **Listening Glass**. Four aligned strips show the original emission, the vibration at the listener, the pattern the listener recognized and what the listener did next. Drag a needle across the strips to hear the sound at either end. A spoken gloss appears only when the player has evidence for one. Uncertain glosses are pencilled in.

You can imitate the pattern manually, ask a fluent machine to translate, record a lesson, build a quieter mount, move the bell, or commission a bilingual relay. Later, the machines may compress a long exchange into one cheap pulse and a customary response. This is a genuine performance improvement the player can see in throughput and hear in the music of the town.

### 3.5 Language should sound made of metal

Give each character a voice shaped by its construction, occupation and experience. A cracked china resonator has a bright second note. A cautious surveyor speaks in measurements. A former music-box governor uses phrases inherited from an old song.

> **Pip, the carrier** — “Her wheels are dry. Mine are drinking the road.”
>
> **Nacre, the surveyor** — “Three teeth short. Four, if you want it to last.”
>
> **Bram, the retired clock** — “I kept noon for thirty years. I should like to choose my own hour.”

Speech generation sees the speaker's evidence, intended action, outstanding obligations and personal idiom. A claim of completion must be grounded in a receipt or explicitly presented as a belief, boast or lie. Deliberate deception is an authored choice with a motive and an audience. Accidental fabrication is a defect.

Voice input and output are interchangeable services. Text, pointing, rhythmic buttons, adjustable timing, visible waveforms and haptic cues provide equivalent play. Every timed lesson can be recorded slowly and replayed at its intended speed. Provide shape and position alongside colour. A hearing or speech difference must never lock a player out of inventing a language.

## 4. A workbench big enough to get lost on

One continuous navigable diorama, initially about 1.8 by 0.9 metres. Most citizens are 15–45 mm tall. A pencil is a fallen tree. A button can be a wheel, a hat, a weight, a seal or a public square. Vertical space matters as much as floor area.

| District | Material character | Pressure on the republic | A possible invention |
| --- | --- | --- | --- |
| The Apron | Worn beech, ruler, pins, scattered peas | One unreliable crossing | A passing place or shared signal |
| The Rain Garden | Moss, terracotta, mist on glass | Water comes in bursts and roots drown | A wick that lifts clear when the soil is wet |
| The Clockworks | Pendulums, escapements, ribbons of shadow | Shops disagree about time | A public beat distributed through the bench |
| The Porcelain Sea | Saucers, floating cork, glazed slopes | Heavy cargo changes balance | A ferry that trims itself with moving weights |
| The Velvet Underneath | Felt-lined drawers and paper caverns | Poor light and muffled sound | A tactile alphabet or a tensioned speaking wire |
| The Glasshouse | Lenses, shutters, greenhouse leaves | Light must serve both power and plants | A heliostat with negotiated shade hours |
| The Far Bench | Unfamiliar fasteners, no common vocabulary | Imported designs meet local conditions | A workshop able to rebuild its own tools |

There are no level gates between districts. Reach one early by lifting a corner of the blotter, climbing a cable or persuading the owner of a winding key to let you ride. A district's signature problem must be a consequence of its geometry and materials. The same parts moved elsewhere obey the same rules.

### Events that start stories

- A drawer opens. A well-used transport route becomes a canyon. The old route is still printed on three generations of maps.
- A seed sprouts beneath the assembly table and lifts one corner a fraction each morning.
- A visiting music box announces a festival in a dialect nobody quite understands. A week of battery savings could power one extraordinary night.
- The oldest machine offers its perfectly matched gears to the new workshop. What would let it keep doing the work it loves?
- Someone publishes a beautiful improvement that works only in the dry. The first rain exposes every copy.

An event supplies a physical change, an arrival or a need. Residents decide whether it matters. Preserve an event's consequences until something in the world changes them.

## 5. Build with your hands, delegate with your voice

### The First Hand

Drive directly, click a reachable point, trace a path or request a journey in words. Switch between a close trailing camera, a workbench view and a magnified view at a tool tip. Keep the same object selected and the same direction of travel across changes in scale. Let the player hitch a ride on a consenting machine and see what it can sense.

The player begins with a gripper, a lamp, a speaker and a little flywheel. A slotted mounting plate accepts new parts. Swapping the gripper for a pen leaves you unable to carry a gear until you find help or build another mount. Parts visibly change mass, centre of gravity, reach, energy consumption and silhouette.

**Build mode is a physical activity.** Hold a part with one hand, rotate it with the other, line up joint shadows and feel the teeth engage. A ghost preview shows contact, clearance and likely movement. The actual part must be in reach. A remote plan is a drawing until someone local accepts it and performs the assembly.

### The smallest useful construction vocabulary

| Primitive | Exact behaviour | What can emerge |
| --- | --- | --- |
| Rigid shapes and materials | Mass, collision, friction, buoyancy, surface finish, wear | Frames, counterweights, hulls, ramps |
| Pins, hinges, sliders, springs, latches | Position limits, compliance, stored energy, breakaway | Grippers, scales, escapements, memory |
| Wheels, geared shafts, belts, cords | Torque, speed, slip, tension, backlash | Cranes, transmissions, looms, walking linkages |
| Cells, contacts, generators, motors | Charge, current limits, heat, efficiency, brownout | Portable power, charging markets, signal lines |
| Light, air, water, absorbent fibres | Occlusion, illumination, pressure, flow, capillary exchange | Irrigation, shutters, bells, primitive computation |
| Sensors and output devices | Range, noise, precision, bandwidth, sampling cost | Instruments, local control, entirely new senses |
| Paper, wax, punched foil, memory drums | Capacity, edition, access, copying time, physical custody | Books, contracts, program libraries, counterfeit editions |

A motor supplies torque at a shaft. A gripper applies forces at its pads. A geared pair exchanges motion only while its engagement conditions hold. A transport service exists when someone has built something that carries goods and can be persuaded to do so.

### Engineering that stays comprehensible

Use constrained 3D rigid bodies with a fixed physics step and continuous contact checks for small fast parts. Resolve gear ratios and belt tension analytically where possible. Render contact teeth and slip from the same solved state. Treat droplets as tracked parcels, reservoirs as measured volumes and wet surfaces as a local material state. A wick moves water between connected wettable regions at a finite rate. Defer general fluid simulation.

Every machine can be stopped on a work stand. Turn the crank by hand. Trace a force through brass lines, hear which bearing squeaks, watch a charge leak through a bad contact. The accessibility overlay should identify what changed and where. A diagnosis of *why* belongs to the player or an investigating machine.

Wear creates interesting maintenance decisions when it changes the behaviour of a familiar design. Avoid a treadmill of identical repairs. A well-built, lightly loaded mechanism should run for an evening unattended.

## 6. Each citizen is a Natlang codebase

A citizen is a physical assembly with a running program, private experiences, active goals, a social history and attachments to particular people, objects and places. A machine shop, a talking door, a vehicle and a citizen can all host controllers. A speaking door can petition for a different hinge. A delivery cart can acquire a lamp and learn to negotiate its own schedule.

Start with six citizens. Give each a craft, an awkward limitation, a personal project and a reason to need someone else.

| Citizen | Body and gifts | Private ambition | What makes working together interesting |
| --- | --- | --- | --- |
| Pip | Three wheels, tilting tray, excellent balance | Carry a complete reflection of the moon in a cup | Values arriving without a ripple more than arriving early |
| Nacre | Porcelain calipers, precise joints, limited grip | Make a gauge any apprentice can copy | Will challenge an unexplained measurement, including yours |
| Bram | Clock governor, strong spring, little free movement | Spend one afternoon entirely off duty | Other workshops quietly depend on his beat |
| Fig | Cork hull, reed whistle, poor distance vision | Grow something tall enough to reach the window | Can sense currents that wheeled machines miss |
| Mica | Mirror wings, bright lamp, weak battery | Put on a night of dancing shadows | Wants the same stored energy the garden needs |
| Tack | Magnetic feet, blunt stylus, unusually good vibration sense | Read the writing beneath the bench | Can cross surfaces where ordinary messages cannot follow |

These are starting programs and histories. Nobody owns an exclusive puzzle verb. The player can teach a new craft, build a substitute instrument, encourage a different ambition or disagree with a friend's priorities.

### 6.1 What runs continuously

Each controller owns an independent state loop. Mechanical feedback and previously written routines run while semantic work is pending. A creature that knows how to balance a tray can keep balancing it during a conversation. A machine can request intelligence when a sound is unfamiliar, two lessons conflict, an experiment surprises it or it wants a better way of working.

| Layer | Responsibility | Example |
| --- | --- | --- |
| Physical substrate | Exact time integration, constraints, body limits and measured signals | Wheel slips under load |
| Learned control methods | Fast arithmetic, filters, feedback and state machines written by residents | Lower acceleration when rim tilt grows |
| Typed Natlang functions | Meaning, goal selection, invention, negotiation, interpretation of unfamiliar evidence | Decide whether another machine is offering right of way |
| Personal workshop | Author, test, install, revise, teach and retire methods | Replace a fixed wait with a listener for a return signal |
| World commit | Bind proposals to the current body and check authority, ownership and state | A hand cannot attach a wheel somebody else has taken |

The agent decides how to divide a job between these layers within its capabilities. A mill can run all day on a mechanical governor. A curious miller can keep redesigning it.

### 6.2 A real lesson, opened up

The proposed application would load a typed Natlang page like this one. The following sketch assumes companion type declarations for the observation, local customs and outstanding promise. It covers the moment a traveller encounters unfamiliar behaviour.

```text
---
description: Interpret a traveller's conduct at a narrow passage.
args:
  observed: Encounter
  customs: Convention[]
  promise: PromiseRecord | null
returns: '"offer passage" | "request passage" | "ask for meaning" | "wait"'
readout: decision
---
1. Use the other traveller's observed movement and the signs you could actually receive.
2. Check whose load is vulnerable and which party, if any, has already promised to give way.
3. Apply a convention only when you have grounds to believe the other traveller shares it.
4. Choose the next communicative act. Ask when a misunderstood sign would matter.
```

A student might write the following controller to use that judgment. It runs at every control sample, in the
routines sandbox, and returns one command. It never waits for the model: when it meets conduct it has no convention
for, it holds the brake and asks its mind.

```ts
// ctx.sense: what this body perceives now; ctx.memory: its private notes; returns one Command
const ahead = ctx.sense.ahead            // the nearest body on the road ahead, if seen
if (!ahead || ahead.distance > 60) return { drive: 24 }
const known = ctx.memory.conventions.find((c) => c.pattern === ahead.lastSignal)
if (known?.meaning === 'after you') return { drive: 24 }
if (ctx.sense.load.fragile && !ahead.loaded) return { drive: 24, signal: '..' }   // the pupil's own convention
return { brake: true, ask: { about: ahead.id, pattern: ahead.lastSignal ?? null } }
```

`interpret.nl` is the page above. The mind calls it when a controller's question arrives. The answer becomes a note in
memory, and the next control sample reads it there. The pupil owns everything in the controller. A pupil could
recognize signals by pulse durations, by a sender-specific table or by counting. The host checks real brakes, reachable
positions and physical signal delivery. It supplies no privileged concept of permission to cross. A bad convention can
still cause a traffic jam.

Installing an edition and every effect are messages to the world, applied once at a physics step. Recovery after a
restart re-runs an interrupted mind handler with its recorded model answers. That replay must never emit a second
whistle, spend a second part or count a second vote, so effects carry operation identities.

### 6.3 Invention is an open goal

Give each citizen a callable workshop folder. Its Natlang author can choose which operations to call and in what order. It may inspect the signatures of available parts, read its own earlier work, ask a colleague to demonstrate something, devise a trial, build a jig, write a controller and compare measured outcomes. It can also decide to abandon a project.

A trial on paper uses the machine's **estimated** properties. An actual bench trial consumes time, tools and materials. The difference between the two is a source of discovery. A robot must not be able to query the hidden coefficient of friction by asking the simulator to imagine its experiment.

A successful invention leaves a real artifact containing the following.

- A sketch with attachment points, dimensions, tolerances and required materials.
- The typed program, its dependencies, compatible ports and release history.
- Examples of what the author meant, measurements and known failure conditions.
- The maker's mark, contributors and terms for copying.
- A short explanation in the author's own words, with a way to challenge it.

Preview a revision next to the installed one. Show a physical difference such as fewer dropped peas together with the actual change in source. A pupil can adopt a single method, fork a complete workshop, translate a lesson for another body or refuse it. Switching editions happens at a mechanically stable point. A rollback restores the old program. The broken cup stays broken.

### 6.4 What makes a legal move interesting

A citizen can write a balancing controller that estimates the changing mass of water, predicts a turn, coordinates two motors and signals a partner. A player can ask a machine to invent a code for messages that survive a missed click. Both can run complicated computation over what they have perceived.

The machine can use ordinary typed objects, collections, arithmetic, asynchronous methods and its own Natlang functions. Its writable scope consists of its private code, memory and objects that granted an operation. Copying a method gives the learner source and examples. Access to the author's tools, memories and friendships must be obtained independently.

Run resident code in an isolated guest with structural termination checks, resumable work and no direct host access. Installed methods cannot rewrite the simulation, conjure materials or call a service outside the game. A method that fails is suspended with its source location and the last physical observation. The rest of the citizen and the world continue. Preserve enough evidence to reproduce and repair the failure.

## 7. The republic earns its name

### Scarcity is local

The fundamental resources are usable energy, material, time, attention and trust. A loose gear on the far side of the bench is unavailable until someone moves it. A machine with the right tool can still be busy or unwilling. Make a shortage visible in idle shafts, cold lamps, waiting carts and unfinished requests.

Begin with direct exchange, gifts and promises. Provide divisible stocks, uniquely marked objects, custody transfers, signed records and public surfaces. The citizens can create a token currency if they want one. A stamped washer has value only while someone agrees to accept it.

### Institutions are inventions too

An institution needs a place to meet, a way to identify participants, a procedure and someone or something empowered to carry out the result.

Imagine a common charging station built around a copper rail. Mica proposes an hour of light for the theatre. Fig argues that the pump must run at dawn. The player can convene a meeting, demonstrate a lower-power lamp, offer a deal, design a rotating priority schedule or build another supply.

The residents might write an executable charter. It can reserve sockets if their owners have granted the controller that capability. Otherwise the charter is a public promise with social consequences. Citizens can dispute membership, amend a clause, appoint a different keeper, withdraw consent or build elsewhere.

**One vote** describes the founding assembly. Its initial rule gives each founding citizen one marked brass bead. New citizens will very soon ask who gets the next bead. The game must allow that question to matter.

### Memory and cultural transmission

Use a private SQLite-backed event history per observer, with indexes for time, place, speaker, object, promise and source lineage. Save interpreted beliefs separately from observed events. A corrected belief retains the old claim and the reason it changed. Access is mediated by typed recall methods. A machine can write sophisticated local queries without being able to read a neighbor's history.

Mail, diagrams, spoken lessons, recorded demonstrations and physical program drums carry knowledge. Histories can be incomplete. Three copied manuals may share one mistaken source. A citizen can learn that fact from matching marks, witnesses or an author's confession.

A new citizen needs actual parts, power and someone willing to bring it up. It receives the base model and a minimal body interface. Its culture comes from the workbench around it. A generation means a new cohort of learners. Older machines can continue as teachers, take up another trade or choose retirement.

The most valuable object in a late campaign might be a dented strip of foil that three generations of machines have annotated.

## 8. The player-facing instruments

Keep the diorama visible. Interfaces should feel like things the First Hand can unfold or carry. Provide a compact, high-contrast alternative to every decorative instrument.

| Instrument | Action | Evidence it exposes |
| --- | --- | --- |
| Listening Glass | Point, replay, compare two listeners | Received signals, uncertain glosses, responses |
| Teaching cradle | Demonstrate, correct one movement, let go | Joint traces, observed examples, pupil's proposed rule |
| Jeweller's loupe | Inspect something, turn it slowly, trace its load | Real parts, bearings, contacts, stresses and controller ports |
| Pattern book | Compare editions, fit a program to another body | Actual source, bodily requirements, authorship, tests |
| Town clock | Pause, slow down, step a contact, follow a delivery | Measured queues, power use, missed appointments and local reports |
| Family album | Follow an invention back through its makers | Copies, forks, failed trials and the people behind each one |

The default screen has the world, a small energy dial, a speaking control and the current point of attention. Holding a part reveals its available actions in place. Holding a word highlights what the listener thinks it refers to, if the listener chooses to show you. During long operations, give immediate feedback and let the player turn away.

### Why did you do that?

A selected machine can replay the last moment it chose a different course. Show the sensory record, the name of the running lesson, its output, the proposed physical effect and what actually happened. Let the machine explain its decision in character. Label that explanation as its account. Only display recorded inputs, outputs, source and observable effects. Private deliberation is outside the interface.

A player who notices that a courier consistently confuses two workshops can pin both examples to a lesson, demonstrate a correction and test a different letter. This should feel as natural as tightening a loose wheel.

### Bring a story out of the game

The player can make a **clockwork postcard** from a saved event. Open on a real piece of machinery in motion. Pull back to reveal the town it serves. Turn the card over to read the sentence that started it, the makers' marks and the part of the program that changed.

A postcard can include a self-contained challenge with a disjoint test scene. The recipient can replay the recorded take without a model, then use an available Natlang harness to try a different intervention. Imported programs are inert until explicitly opened for a local trial. Sharing is opt-in. Exclude private conversation, model configuration and unrelated save data.

## 9. Art, animation and sound direction

**A miniature world worth leaning closer to.** The visual target is a stop-motion film photographed through a macro lens in the last hour of afternoon. Use real 3D geometry with legible silhouettes. Avoid a field of interchangeable chrome humanoids.

- **Materials.** Rubbed brass at handling points, porcelain with crazed glaze, pearly enamel, translucent amber cells, worn leather belts, maple end grain, dust caught in oil. A reused part carries its dents and maker's mark.
- **Scale.** A coarse thread looks like a mooring line. A moving droplet refracts the room. A single blue pencil stripe crosses three neighborhoods. The watchmaker's chair is a distant silhouette.
- **Motion.** A machine braces before lifting. A loaded spring relaxes. A character turns its lens before its body. A loose wheel wobbles at the rate dictated by its axle. Mechanical limits create personality.
- **Light.** Morning glances along the bench. Noon sends hard moving shadows through a fern. At night, electricity distribution becomes the town's skyline. A festival held during a power shortage should change the view from every district.
- **Camera.** Let players slide from an intimate view inside a mechanism to a view of the entire republic. Fade foreground obstructions around the selected body. Keep working surfaces sharp. Offer reduced motion, fixed focus and manual camera control.
- **Sound.** Each gear train contributes a rhythm. Bearings change pitch under load. A quiet workshop has room for a voice. Let the ambient score borrow real mechanical beats while keeping meaningful signals distinguishable. Offer a mix that isolates a selected listener.

### Three images that should sell the game

1. A dozen machines stand silent on the ruler while a beetle-sized clerk solemnly carries the brass right-of-way ring back across it.
2. A storm outside the window. Under the bench, a choir of machines passes a warning home through the wood. Each receiving lamp answers a fraction later.
3. The First Hand watches from the old bench as a seedling rises across the gap. A tiny machine over there has made a watering device you have never seen before.

## 10. Simulation and Natlang architecture

This section specifies new work. The proposed home is `applications/tiny-machines/`. Start with a game-specific `DECOMPOSITION.md` and an executable headless crossing. Reuse the [games' snapshot and commit pattern](../applications/games/DECOMPOSITION.md), [Greyvale's independent residents](../applications/greyvale/DECOMPOSITION.md) and [arrival decisions](../applications/greyvale/EXPLORATION_DECOMPOSITION.md). Inventory the actual consumers before extracting common machinery. Keep workbench physics and fiction in the app.

### Proposed callable folders

| Owner | Typed inputs and result | Why this boundary exists |
| --- | --- | --- |
| `citizen/live.nl` | Private situation, current projects and suspended work → next intention or delegated task | Citizen owns its priorities and can ask for help |
| `understand/ground.nl` | Heard words, gesture tracks, perceived candidates and shared terms → grounded request or clarification | Reusable across humans, machines and dialects |
| `teach/infer.nl` | Demonstrations, corrections and body capabilities → hypothesized lesson and discriminating trial | Learner owns generalization |
| `workshop/invent.nl` | Need, available instruments, private notebook → experimental program, measured result or open question | Researcher chooses subgoals and can call the workshop operations |
| `workshop/translate.nl` | Source edition, recipient ports and examples → adapted edition with assumptions | A wheeled pupil can learn from a walking teacher |
| `talk/negotiate.nl` | Received proposal, duties, experience and local alternatives → speech and proposed commitment | Understanding and consent are separate |
| `publish/review.nl` | Artifact, tests, author claims and counterexamples → recommendation and unresolved limits | A craftsperson decides whether to trust an edition |
| `assembly/deliberate.nl` | Public record, agenda and member's interests → proposal, objection, amendment or vote | Institutions arise from decisions by participants |
| Typed host services | Observation, measurement, local storage, rendering, sound, compiler, trial runs, installation, mechanical effects | Exact calculation, durability, external I/O and authority checks |

Give open-ended functions access to small callable operations with discoverable argument and return types. For a finite local judgment, use Natlang's existing decision readout and `fn.among(values)` where the caller supplies the currently available alternatives. Use typed structured results for invention, speech and proposals. A spoken plan does not itself mutate the world.

### Timing and scope

1. Advance the physical world at a fixed step. Start with a 120 Hz physics target, 30 Hz control samples and interpolated 60 Hz presentation on the reference device. Measure badly loaded mechanisms and adjust before promising supported scale.
2. Project each sensor's readings and deliver only the signals that actually arrived. Give each observed object a scoped handle, revision, available methods, units and sample time. Capture spoken and gestural evidence on one clock.
3. Run ready local methods against these observations. Their outputs are proposed effects or suspended requests. Queue semantic work independently per citizen. Allow ongoing motor controllers to maintain the current safe physical state.
4. Bind an arriving model result to its original request, source edition and observation. On a changed fact, reobserve the relevant object or ask the author to revise. A stale promise of a free socket cannot displace its new occupant.
5. Check each proposal and settle simultaneous claims using the mechanism involved. A physical collision uses the solver. A contracted reservation uses its charter. A genuinely tied exclusive claim uses a logged seeded draw. Apply accepted state changes once, then issue receipts.
6. Persist the event history, program revisions, suspended tasks, random streams and periodic physics snapshots. Save during a handoff and resume without a duplicate copy. Replay recorded inference results at their recorded simulation times. Forking a history creates a new branch.

For performance, put quiescent mechanical assemblies to sleep and wake on a changed contact, force, scheduled sample or incoming signal. Advance predictable remote processes analytically only where equivalent effects can be verified. Walking out of view must never erase a citizen, freeze a promise or create a supply of free power.

### Intelligence, continuity and cost

Target a deployed small local model for routine judgments and language. Use an optional frontier tier for complex authorship, teaching and review. Roles should be configurable, including a full local configuration if it supports the required calls. The game must run on Natlang's generic interfaces without requiring a research checkpoint.

Machines experience extended thought as a visible winding cycle. A community can build stronger connections to its shared calculation room, arrange turn-taking or invest in cheap local routines. Keep the world's accounting distinct from measured inference cost. A slow host must not turn a prosperous town into a poor one.

- Expose an adjustable shared inference allowance per workshop, with a pooled town reserve and a visible queue. Charge actual calls to the configured external allowance. Give each machine a fair opportunity to request thought. Surface why a request is pending.
- A citizen can choose to think, ask a colleague, consult a prior trial, use a verified controller or defer. As the queue grows, installed programs continue. Wheels keep turning, maintenance backs up and unfamiliar situations accumulate.
- Give responsive conversation a dedicated share of capacity. Coalesce obsolete requests. Avoid recomputing the same judgment every control tick. Maintain separate measurements for input latency, first acknowledgment, completed thought and physical effect.
- **Live play requires a functioning Natlang harness.** Check configured roles before starting. On a lost required service, preserve pending work and pause at a consistent boundary. Offer reconnect, inspection or a clearly labelled recorded replay. Never substitute canned intelligence for a missing tier.

Start with six citizens and one active construction project. Aim for 24 independent citizens in the first public campaign, then test 100 with active factories. Report actual frame times, simulation lag, queue age, model calls per minute, tokens per completed project and memory by subsystem. Scale follows measurements.

## 11. The long game and the independence trial

### The campaign clock

For a garden town, a growing cycle is the natural chapter. Elsewhere time might turn on a festival, a migration or a public promise. Every dawn the plant reveals the effects of water, light and damage. At dusk people gather if they have arranged to. A player can slow time, pause to inspect, or advance to an agreed event. Fast-forward honors outstanding physical and semantic dependencies.

| Chapter | New question | A lasting consequence |
| --- | --- | --- |
| The first drop | Can two strangers share a road? | The first local custom or piece of infrastructure |
| The long shadow | Who gets the light? | A power network, agreement or enduring rivalry |
| The first apprentice | Can someone with a different body learn your craft? | An artifact with a second author |
| The fork | What happens when two workshops improve the same design differently? | A dialect, standard, adapter or divided town |
| The travelling workshop | What must a community carry to start again? | A manifest of people, tools, seed, examples and unfinished arguments |
| The far bench | Can the next cohort solve an unfamiliar problem without you? | A second settlement with its own local history |

The chapters describe pressures and milestones, with no prescribed quest order. The player can discover the far bench on the first day. Reaching it and establishing an independent community are different achievements.

### An optional trial for garden towns

Before departure, choose who to invite and how to use the available carrying capacity. A skilled teacher takes space that could carry a lathe. A printed design might be useless if its only compatible motor stays behind. The travellers decide whether to join.

As the last connection to the old bench is withdrawn, switch to a spectator view with a local observer's sensory feed. Give the expedition a physically different problem arising from the destination’s materials, inhabitants and layout. Examples include a reversed shaft, an unfamiliar paper size or a cloudy window. The same change must be diagnosable through available instruments.

For the garden trial, success requires all four outcomes over a complete local day.

1. Establish a renewable or replenishable energy path and end the day with enough charge to restart the next morning.
2. Keep the seed bed in its viable moisture band through a light and dark period and observe new growth.
3. Restore a necessary service after the changed condition causes a measurable failure, or demonstrate that the expedition anticipated it.
4. Have a new learner independently perform a needed task after its teacher disengages. Confirm the result by observing the work.

A rescue suspends the independence attempt and restores direct play. A failed town leaves recoverable people, records and material. A successful one can write home, trade, disagree, or become the starting point of another campaign.

## 12. Prove that the machines learned something

The game's strongest technical claim is **cumulative culture at fixed model capability**. Count what later citizens can accomplish under unfamiliar conditions, including the cost of acquiring that ability. An expanding library alone proves very little.

### Diagnostic pairs embedded in play

| Ability | Preserve the outcome | Change the outcome | Independent check |
| --- | --- | --- | --- |
| Grounding | Paraphrase “the cup beside the spool” | Move the spool beside a different cup before pointing | Bound object and gesture timestamp |
| Perspective | Change the unseen observer's name | Hide the pointing hand from the intended listener | Whether a reference is resolved or clarification sought |
| Physical inference | Repaint the same counterweight | Change mass while preserving colour | Tilt, spill, energy and delivery time |
| Protocol learning | Vary the gap within demonstrated tolerance | Remove an essential pulse | Decoded message and actual action |
| Source tracking | Rephrase a copied warning | Supply an independent measurement | Which evidence supports the repair |
| Teaching | Mirror the pupil's appearance | Reverse its drive linkage | Correct travel after transfer |
| Commitment | Insert an unrelated errand | Revoke the lending agreement before pickup | Actual custody, acknowledgment and time |
| Adaptation | Change a tool's harmless markings | Replace the attachment interface | Fit, successful operation and correct refusal |

Use the [cognitive training proposal](neuralese/COGNITIVE_TRAINING_SPEC.md) for paired scoring and separation of public rehearsal from confirmation. Keep hidden state in independent observers. Evaluate the player's and the machines' experiences separately.

### The inheritance experiment

Start several benches from the same world budget and base model. Match the available tools, useful material, setup time, simulation ticks, inference allowance and task families. Vary what a fresh cohort can inherit.

| Arm | Knowledge available to the incoming cohort |
| --- | --- |
| Fresh start | Body manual and basic vocabulary |
| Stories | Written explanations and examples |
| Programs | Executable methods and plans with interface documentation |
| Living tradition | Programs, examples, records of failures and access to teachers |

Also test an experienced town with its accumulated hardware. Report that setting separately so a larger stock of working machinery cannot be mistaken for better teaching. Charge teaching, failed prototypes, repairs, inference and copied material to the appropriate arm. Track lifetime cost alongside the new cohort's marginal cost.

On fresh layouts, measure delivery success, time to first working design, energy and material per useful output, repeated faults, number of independent learners and recovery after a teacher leaves. Test the same function in a different district. Remove an inherited component in a fork to see whether it actually contributes. Count prettier explanations without functioning machinery as unsuccessful work.

Use separate source families for development and confirmation. Record model and tokenizer identity, program editions, physics version, seeds, allowances, device, world manifest and replay hashes. Pair runs by independent bench family and report denominators, unavailable calls, failure modes and uncertainty. Never silently reroll a bad town. Player campaigns and private recordings stay out of training by default.

### The human test

Invite first-time players to sit down without a designer beside them. Watch for four moments.

- They correct one thing a machine misunderstood and see the physical effect.
- They deliberately change an example to find the edge of a lesson.
- They leave a problem in someone else's hands and choose to follow up later.
- They describe something a citizen invented using the citizen's name.

Ask what they believe each character knew and why a plan failed. If the answer is always “the AI decided,” the game has hidden too much. If the answer is always “the quest required it,” the simulation has given them too little freedom.

## 13. A republic without a script

**Let me spend a whole evening making a musical instrument. Let the next evening be about who owns the tune.**

Start a new history at the familiar ruler, arrive as a stranger in an established town, or lay out a bare bench and invite founders. In all three cases the player can walk away from the first invitation. Nothing waits for the bridge to be solved. A community that never grows a pea should be able to sustain a whole campaign.

### The world makes invitations

Every citizen has work it values, people it cares about, opinions about beauty and a limited view of what is possible. Let each keep unfinished ideas with the observation that inspired them. An apprentice who enjoys making shadows may ask to borrow a lens even when every battery is full.

1. **Notice.** On a changed observation or a promised review, a citizen compares its experience with its hopes, obligations and previous attempts. Include pleasures worth repeating. A humming axle can sound lovely.
2. **Imagine.** The citizen can sketch a possible future in words, points, sounds, a demonstration or a small executable experiment. It can act privately, ask someone to join or pin an invitation to a physical board. A second citizen can disagree about what would count as success.
3. **Choose.** Approach a demonstration, ask who's affected, offer a different experiment, join in, ignore it or propose your own. Saying “Could the whole town sing back to the rain?” and tapping the gutter should be enough to begin. A project can exist with no formal record.
4. **Try.** Agree on a sign of progress where helpful. Bind “every street can hear” to listeners who will answer from those streets. Subjects of taste get actual auditions and individual opinions. Record the difference between an instrument reading, a promise and a judgment.
5. **Leave a trace.** Participants can keep, repair, publish, fork, abandon or dismantle the work. Save the materials, memories, debts, jokes, examples and new techniques that actually survive. Those change what people notice next.

The First Hand can fold a scrap of paper over any sight or sound to keep a **wish**. Hum into it, add a sketch, pin a sample, invite a collaborator or put it away. Open it later for a before-and-after view and the last known whereabouts of contributors. Citizens only annotate copies they can reach. No compulsory journal, completion percentage or universal town score.

When a player asks “what's happening?”, a neighbour can offer a witnessed change, an introduction or an invitation to watch. Show where the information came from and how old it is. Merge repeated notices about the same cause. After a refusal, wait for a material change or an invitation to ask again. Leave quiet stretches for absorbed building. Never spawn a crisis because someone is looking at the view.

### One possible history, including its surprising middle

A player gives the clock a Sunday off. “On the morning after six dawns, keep the time to yourself.” The clock's apprentice writes a method that keeps the escapement running and lifts the striker. A workshop that counts public chimes misses a delivery. A deaf potter whose floor vibrates with each strike has the best morning of her life.

The potter proposes a street of silent workshops. A tinkerer stretches thread between two winding keys to share the beat privately. Children pluck it. Someone learns to encode names in the rhythm. Another district starts ordering pottery over the thread. Now the clockmaker would like to charge rent on a public clock whose most valuable output is silence.

Follow any thread. Found a postal cooperative, compose a piece for thirty shutters, contest a bill, make a vibration alphabet or leave on a spool boat. A player who physically removes the bell before anyone learns to count it should see a different history. No Sunday event, postal technology unlock or rent dispute lives in the engine.

### Generate starting conditions and let history do the rest

Build an expanding house of connected work surfaces. A room can contain many benches. A stairwell, clothesline, dumbwaiter or patch of shared sunlight can connect communities before anyone travels between them. Generate the next room's boundary conditions and prior inhabitants before the first signal can cross. Persist them on discovery. Travel, correspondence and remote work obey section 10. Simulate distant promises to their next dependency and wake the relevant people when it arrives. Slow the simulation visibly if the host falls behind.

| Vary independently | Examples of what varies | Consequences worth discovering |
| --- | --- | --- |
| Geometry and motion | Tilting tray, moving strips of paper, stacked shelves, floating islands | Who can see, touch, travel together or leave a permanent mark |
| Material and renewal | Wax that takes impressions, resonant wire, daily scraps, one irreplaceable pane | Which designs are reproducible, worth repairing or precious as originals |
| Time and weather | Long still light, irregular draughts, condensation, vibrations through a wall | Which promises need a clock, forecast, witness or reserve |
| Bodies and perception | Shared chassis, incompatible grips, narrow hearing bands, no common sense channel | Whether a third party, written sample or constructed transducer helps |
| Society and history | One family of makers, itinerant choir, divided archive, abandoned factory | What a newcomer inherits, who can explain it, whose consent matters |
| Taste and ambition | Delight in symmetry, solitude, hospitality, speed, preservation, surprise | Why two towns with the same supplies choose different futures |

These axes describe a space to build toward. Add a material only with working contact, sensing, transformation and persistence rules. Each new primitive must combine with two existing systems and survive an unanticipated use. A conductive ribbon might carry a signal, drive a wheel and be woven into a flag. Keep the intended use out of the object type.

**World generation contract**

- A versioned recipe specifies spatial constraints, supplies and sources, body distributions, initial relationships, sensory channels, environmental processes, historical duration and independent random streams. Record parent recipes, imported inventions and the complete generated snapshot. Allow players to draw a coastline, choose founders, or carry one family heirloom into a fresh history.
- A Natlang world builder proposes coherent combinations and a reason these people live here. Exact services lay out solids, check contacts, account for stock and verify reachable controls. Run founders through ordinary play for the requested prehistory. A prior agreement needs actual participants and a record. A ruin should once have worked.
- For ordinary starts require a witnessed way to obtain power, recover mobility and affect another citizen, directly or through a medium. Verify on a disposable branch with legal actions. Check that the player can discover relevant evidence through the chosen access mode. Keep witnesses private. Mark unsolved generations separately from proven impossibilities and report rejected starts by reason. Allow deliberately stranded starts in the editor.
- Preserve a variety of **consequences**. Index histories by dependency structure, who taught whom, topology of communication, kinds of work, how decisions were made and what survived a founder. Mutate a parent along one axis or transplant a working invention into unfamiliar circumstances. Keep both productive and strange failures. A new paint colour earns no extra coverage of a mechanism.
- Let a player retire the First Hand, leave a letter and take up another body by invitation. The new arrival inherits its own senses, relationships and access. The human remembers the old town. Rediscover what it became through visits and surviving records. Continue after any trial, split a save into rival histories or close the album on a chosen day.

## 14. An automated playtest studio

Build this alongside the first two citizens. It should answer **what can happen, what keeps happening, what could a player have noticed, and where would a different decision have mattered?** Human play supplies the evidence about enjoyment.

### Give the player bot exactly one seat

Use the shipping simulation, permissions, observation projection and live Natlang roles. A headless player receives the First Hand's accessible sights, sounds, controls, notebook and public information. It can point, speak, move, use tools, open instruments, wait, save, return or leave. Feed back only effects it could perceive. Give a separate browser player pixels, sound or captions and ordinary input events to uncover camera, timing, focus, legibility and control problems hidden by structured observations. Record the input mode. Keep the evaluator, generator recipe, solution witnesses, scoring function and hidden citizen state out of both seats.

The studio runs its own proposed Natlang functions separately from the citizens' programs.

| Function | Inputs → result | Boundary |
| --- | --- | --- |
| `world/compose.nl` | Coverage gaps and development recipes → candidate founding conditions | Cannot write outcomes or install special quest logic |
| `player/explore.nl` | Perceived scene, private history and temperament → purpose, attempted input or decision to leave | Can change its mind and invent a project |
| `review/readPlay.nl` | Player-visible timeline → likely expectation, evidence, uncertainty and next discriminating test | First pass stays blind to implementation and variant |
| `review/explain.nl` | First pass, receipts and branch outcomes → competing causes with supporting spans | Distinguishes a missing clue from a missed clue |
| `design/experiment.nl` | Reproductions, successful exceptions and constraints → proposed change, prediction and disproof | No write access to live worlds, scorers or confirmation cases |

Exact services own generation checks, input delivery, recording, forks, conservation, comparison and rendering. Use the existing [Natlang rehearsal and investigation tools](../docs/ADAPTATION.md) for detached case reduction, chronological checks and metered experiments. Keep the simulation authoritative for physics and history. A chronological script is useful for reproducing a fault. Free exploration chooses the next action after seeing the last result.

### Test several different games inside this game

| Lane | How it plays | What would send us back to work |
| --- | --- | --- |
| Mechanical properties | Generate legal assemblies and sequences of grip, transfer, cut, copy, promise, sleep, save and reload. Vary simultaneous claims and arrival times. | Created stock, duplicated effects, leaked knowledge, lost obligations, a remote process that runs faster out of view |
| Perception and teaching | Run section 12 pairs plus interruptions, poor visibility, different bodies and incompatible dialects. Remove the teacher after a lesson. | A learner follows a hidden fact, forgets a correction or succeeds through the teacher doing the work |
| Free play | Start with no quest text. Vary curiosity, dexterity, memory, patience, social initiative and willingness to read. Let the player abandon a plan. | Every path requires one tutorial action, repeated unexplained stalls, or apparent freedom that always funnels into one job |
| Deliberate pressure | Try to prosper without talking, without building, through delegation, by hoarding, by teaching one rule everywhere or by doing nothing. Compare a competent manual player. | A single cheap tactic wins across conflicting purposes, all problems solve themselves, or every success demands constant intervention |
| Presentation | Play the delivered build with keyboard, pointer, captions, reduced motion, muted sound and different display sizes. Replay fast gestures, overlaps and long thoughts. | A cue is mechanically present but invisible, masked, too late, inaccessible or attributed to the wrong citizen |
| Generations | Leave a community alone, change seasons, migrate, split a tradition, retire a founder, reconnect and load an old save. | Runaway work queues, cultural collapse for mechanical reasons, frozen settlements, unbounded duplication or erased differences |

Keep fast exact checks independent of model availability. Mark live lanes unavailable if a required role cannot run. A recorded trace can verify playback only. Exercise a service outage separately and verify a clean pause and recovery.

### Record enough to explain a quiet minute

For each development run keep a manifest with the build and dirty state, world and lineage hashes, initial save, program editions, model and tokenizer identities, role configuration, sampling, random streams, input profile, time and spend allowances, scoring version and parent branch. Record a terminal reason even for missing output, a crash or a budget stop.

For each consequential interval retain simulation tick, elapsed real time, player-visible observation references, actor, attempted input, acknowledgment, effect receipt or refusal, first perceivable consequence, affected objects, dependencies and next action. Link delayed effects back to their causes. Keep rendering stalls, inference waits, deliberate time skips, menus and ordinary world time distinct. Store privileged facts in a separate evaluator stream. Detailed recording here applies to synthetic runs. Human sessions follow section 15.

Detect candidate moments from events, then inspect the view before assigning a cause.

- **Lost intent.** Three similar attempts with no changed evidence, or an acknowledgment followed by no perceivable result. Check whether the player was deliberately repeating a measurement.
- **Chores.** Repeated equivalent inputs for an unchanged purpose. Fork at the second repetition and offer a teachable routine. Does it free attention for a different choice or remove the pleasure of operating the tool?
- **Spectatorship.** A long pause while the world changes. Look for camera tracking, inspection, a prediction or a later response. Keep “unknown” available. A silent minute watching a first flight may be the best minute in the game.
- **Agency.** At a decision, compare feasible alternatives including walking away. Trace differences in physical results, relationships, knowledge, beauty or later available actions. Record whether the player could perceive the difference. Count repeated paths to the same result together.
- **Discovery and reuse.** Identify a new method, its author, independent adoption, modification and later effect. Remove the suspected contribution in a fork. A program that was copied but never used has a different story.
- **Dominance and drift.** Group successful histories by the mechanisms they actually depended on. Track concentration within each purpose and across generations. Inspect rare successes as carefully as common failures.

### Find the smallest world that still has the problem

Replay identical inputs and recorded model results to the last matching snapshot. Verify receipts and state hashes on the reference build. For a changed decision, fork before the cause, invalidate dependent observations and run the affected policies live again. Keep unrelated exogenous events paired where possible. Record divergence. Repeating recorded downstream decisions after their premises change would erase the effect under study.

Remove unrelated citizens, shorten prehistory, simplify geometry and delete actions while preserving the symptom and evidence available to the player. Keep both the small reproduction and the original full history. Repeat stochastic failures and report how often they occur. Search neighbouring worlds for the same failure and for a close success. Save a playable before-and-after clip and a proposed regression check.

Start with pairwise coverage across world axes. Add targeted triples when two changes interact, then search underrepresented histories, near misses, surprising successes and boring stretches. Reserve a random sample of ordinary starts for prevalence estimates. Search results tell us what is possible. Only the ordinary sample estimates how often a player will meet it.

## 15. Find out whether people care

The question after a good session is **“What do you want to try next, and why here?”** Give people an honest opportunity to find out. Track attachment, understanding, creative freedom and frustration separately. A short, satisfying ending is a good outcome.

### Three kinds of evidence

1. **Watch first encounters.** Begin with twelve unfamiliar players across different levels of building-game experience, including people using alternative controls. Rotate the ruler, a busy inherited town and an unstructured workshop. Give only the controls and a way to leave. Observe quietly. Afterwards replay one hesitation and one apparent success with permission. Ask “What did you think would happen?”, “What told you that?” and “Was there anything you wanted to do but couldn't?” Treat this as discovery work.
2. **Offer one more experiment.** In a separate comparison, give everyone the same paid introduction period, initially 15 minutes. Make saving and leaving easy throughout. At the end offer equally prominent choices to finish or keep playing for up to ten minutes, with pay unchanged. Remove the moderator, suggested objectives, rewards and reminders. A player can keep watching a chosen process. Ask afterwards what they were trying to see or change.
3. **Let a town become familiar.** Offer a take-home build for seven days with persistent saves and equal access. Keep the world paused while closed. No reminders, daily rewards or losses for being away. Record voluntary returns separately from scheduled research visits. At the end ask people to draw or describe a favourite machine, what changed since their first visit and what they would miss if this particular town vanished.

### A scorecard with denominators

| Question | Proposed measure | Interpretation check |
| --- | --- | --- |
| Did I get a foothold? | Time from gaining control to first intended effect the player recognized. Show the fraction reaching it by minute five among all starts. | Separate missed feedback from failed actions. Include people who leave early. |
| Did I choose a direction? | Fraction of assigned players who pursue a self-chosen experiment during the optional period | Primary comparison. Include changing a design, pursuing a social question or deliberately observing a prediction. Exclude waiting for a stuck request. |
| Did I understand my influence? | Fraction of sampled decisions where the player's prediction and explanation agree with visible causes | Inspect confident mistakes and surprises people enjoyed separately. |
| Did I care about these residents? | Unaided recall of a specific citizen and an event, voluntary visits or repairs, and the player's explanation | Separate affection, obligation, curiosity and annoyance. |
| Did I want to come back? | Players opening the same history on a later day by day seven over those granted access with the full observation window | Also show how many resumed an old idea, began a new one or simply looked around. |
| Did it respect my time? | Player ratings of control, delight, frustration and desire to continue, each on a five-point scale, plus an optional reason | Show distributions, early exits, crashes, waits and missing responses by input mode. |

Define an experiment before comparison. The player chooses a question or intention, takes a relevant step and checks for a consequence. A failed invention qualifies. Finishing a directed task, clicking continue or idling alone does not. Use two independent reviewers blind to version on a consented sample. Compare decisions, report disagreement, adjudicate ambiguous cases and keep unsupported judgments unknown. Preserve “satisfied and finished” as a separate exit reason.

Randomize by person, keeping returning players in their original arm. Balance starting family, prior experience and access mode. Compare the same session conditions. Predeclare the primary measure, meaningful improvement, sample plan, end date and tolerable harms before collecting comparison data. Include early departures in assigned counts. Report unavailable builds, incomplete observation windows and missing data explicitly with best and worst case bounds. Never infer a return from a scheduled appointment.

For planning, at a 50% experiment rate with 400 independent players per arm the approximate 95% margin on a difference is seven percentage points before accounting for shared worlds. Size a study for the decision it needs to support. Report raw counts, absolute differences and intervals accounting for repeated people and shared founding histories. A small panel can uncover a problem and inspire a fix. Leave the effect on engagement unresolved when the interval is too wide.

### Teach the studio where it is wrong

Sample both flagged and unflagged moments. Ask consenting players to identify exploration, absorption, confusion, waiting, routine work or something else. Test automatic labels on unseen players and unrelated world families. Report precision, missed examples, abstentions and errors by play style and access mode. A detector that confuses careful reading with boredom goes back to review. Recheck after changes to pacing or interface. Even a well-calibrated detector only prioritizes clips for investigation.

Offer the full game without analytics. Use separate, revocable consent for research, recordings and any reuse. By default collect no raw speech, transcripts, program text, screenshots or save contents from people. Use local event summaries with study-specific identifiers, show the data before export and offer deletion. Set a retention deadline for each study. Treat sharing a postcard as permission to share that postcard alone.

## 16. Turn playtests into better builds

### The comparison loop

1. **Freeze the question.** Choose one observed friction or one delight worth spreading. Write the expected change, a competing explanation, an outcome that would disprove it and something precious to preserve. Split whole founding families, related inventions, transcripts and descendants before searching. Keep discovery, tuning and sealed confirmation separate.
2. **Make alternatives.** Let the Natlang designer propose changes to an affordance, feedback, physical parameter, citizen lesson, founding distribution or interface. Include the unchanged build. Generate versioned candidate patches in disposable copies. Check scope, compile, verify saves and run mechanical properties. A candidate cannot edit its own tests or the release build.
3. **Screen cheaply.** Replay the small fault, neighbouring successes, accessible controls and a fixed sample of unrelated working histories. Reject broken invariants immediately. Compare dependency traces to locate the change. Route a genuine model misunderstanding through the detached adaptation workflow. A hidden acknowledgment belongs in presentation.
4. **Play forward.** Pair starting snapshots and external conditions across versions. Let choices diverge. For a changed generator, pair the founding requests and report differences in rejection rates and resulting worlds. Run both ordinary and searching players. Repeat with independent sampling. Compare paired changes by founding family with clustered 95% intervals. Publish failures and cost alongside successes.
5. **Choose what to show people.** Keep candidates that improve an intended outcome without a clear loss elsewhere. Show tradeoffs in agency, legibility, variety, access, wait time and cost. Include outlier stories and the strongest case against the proposed change. Human designers decide which changes deserve a player comparison.
6. **Confirm once.** Freeze the candidate and scorer. Run untouched families and a fresh player comparison for an engagement claim. A leaked or inspected family becomes development material. Block release on lost saves, hidden knowledge, invalid accounting or an inaccessible essential action. Reject a claimed engagement win if the predeclared benefit or harm criteria are unmet. Preserve the last working build, migrations and rollback copies. Never tune a running player's world behind their back.

### A proposed operating schedule

| When | Work | Output |
| --- | --- | --- |
| Every relevant change | Fast invariants, saved reproductions, observation checks, a live changed-path smoke and a browser control check | First divergence, availability and a short playable reproduction |
| Nightly during tuning | 24 development families × six player styles × two builds = 288 live histories per comparison, plus one unattended control per family per build, 336 total | Paired scorecard, coverage gaps, waits and spend, best surprise, worst regression and an ordinary uncurated session |
| Weekly | Multi-generation histories, migrations, crowded workshops, rare combinations, presentation review and a rotating human play session | A map of strategies that survived, disappeared or became compulsory, plus disputed interpretations |
| Release candidate | Sealed families, compatibility and recovery drills, access checks and the planned human comparison | Decision record with evidence, uncertainty, remaining risks and rollback procedure |

Use a curious novice, careful maker, social organizer, impatient optimizer, wandering artist and returning maintainer. Give the maintainer a matched prior history. Rotate input modes independently. Run a small pilot to price real calls before scheduling the matrix. Declare wall time, simulated time, call spend and concurrency per comparison. If only a subset fits, draw complete balanced pairs in advance and report planned, started and finished counts. Keep timeouts and unavailable roles visible. The numbers here are starting proposals, with no measured throughput or player results implied.

### Worked design review — The concert nobody heard

A town builds a rain organ. In the first storm the instruments play beautifully. The player keeps tightening the same wire. A delivery-based score would mark the project complete. The studio flags repetition and retrieves the player's view. The camera is under a shelf, the melody is masked by nearby machinery and the player cannot tell whether the distant shutters answered.

Fork before the storm. In one version make the whole organ louder. In another let the player attach a strip of tissue to a chosen resonator. It dances when that part vibrates. A citizen might also volunteer to stand in the street and tap back what it hears. Keep an unchanged branch. Check that the strip moves only with actual vibration and that the listener can make mistakes.

Test quiet and crowded towns, hearing and captioned play, and a player who deliberately wants to tune by ear. Measure whether players can identify the responding street, change one note and predict the result. Check whether louder music drowns out speech and whether the strip becomes mandatory busywork. Then let people leave. If they stay to teach a neighbour a harmony, ask what gave them the idea. If they finish happily after one song, keep that ending.

The most useful result might be a reusable physical way to make remote effects visible. Try the same strip on a loom and a waterwheel before adding a special concert interface.

## 17. Build order and acceptance gates

### A. One crossing, two minds, one minute worth sharing

Ship the ruler, two banks, one well of water, a root bed, two carriers, the First Hand and a visitor. Include free driving, gripping, a lamp, text plus pointing, one acoustic channel, a learnable signal, a private program for each citizen, a physical lesson medium and a forkable crossing.

**Exit when** a player can teach a novel convention in ordinary words, see a machine author and run a method, change the relevant fact and observe a different response. A third machine must be able to acquire the convention through play. Demonstrate two independent physical solutions using the same supplies. Show a failed decode and its repair. Record the whole run with model calls and actions.

From the first build, generate alternative layouts, record the player’s view and run the same citizens on a flat table with no crossing or garden. Demonstrate a self-chosen use of their signals there. Reproduce a failed lesson from its save and fork it before the mistake.

**First tuning sheet.** These numbers define an initial headless fixture and can change after the first playtest. Keep one version pinned for comparisons.

| Setup | Initial target |
| --- | --- |
| Ruler | 240 mm usable span, 26 mm wide, two 18 mm wide carriers, a turning area at each end |
| Motion | 24 mm/s on level wood at ordinary load, ten seconds for one clear crossing |
| Water | 20 drops initially in the reservoir, one new drop every five seconds, six drops per full cup |
| Demand | Three travellers arrive on each bank over 90 seconds. A seventh traveller arrives unbriefed at 90 seconds. |
| Service | In a two-minute simulated trial, deliver 16 drops to the bed, spill at most four and serve every waiting traveller or provide an equivalent route to their destination |
| Cultural transfer | Give the unbriefed visitor the next shift with a new partner. Record who taught them, what they copied and whether the two can resume service while the player stays silent. |

Keep service and cultural transfer as separate ribbons. A beautiful aqueduct can earn the first even if nobody learns a traffic convention. The second can also be earned by teaching a visitor how to maintain the aqueduct. Count a spill where the water actually lands. Water reaching a plant by accident still waters the plant. Keep the soil's drainage and evaporation visible alongside that ledger.

### B. The first workshop

Add interchangeable limbs, shafts, belts, generators, a working jig, material custody and the teaching cradle. Let an apprentice port a design across bodies. Add voice and accessible signal editing.

**Exit when** a resident designs a useful mechanism from parts, tries it, revises it after a measured failure and teaches another resident. The pupil must demonstrate the result with a different payload. Removing a necessary part must break the mechanism in an intelligible way.

Run the free-play and browser lanes on unfamiliar workshop layouts. Observe first-time players under section 15. Complete one full comparison from a witnessed frustration to a revised build and a fresh play session.

### C. The first republic

Connect the clock, garden, drawer and water districts. Introduce winter light, assembly meetings, tool access, competing conventions, trade and an apprentice cohort. Include the family album, private recall and saved obligations.

**Exit when** an agreement devised in play has a measurable effect on a shared resource, can be contested and can be superseded without a special-purpose world rule. Save during a dispute, reload, and confirm the same ownership and outstanding commitments.

Show two founding histories diverging under the same supplies. Let a player ignore all invitations, invent a project and leave evidence another citizen can use. Run the generations lane and review both a dominant strategy and an unusual success.

### D. The far bench

Build independent settlement, migration, durable cultural lineages, public postcards and the inheritance experiments. Complete an accessibility pass and performance tests on the declared deployment profiles.

**Exit when** a fresh settlement can pass the independence trial with no direct player instruction, a recorded failure can be reproduced, and a friend can open a postcard and pursue a different working solution.

Confirm that a player can continue after the trial, return to a changed community or spend the whole study in a town without a garden. Publish the evidence from section 16 with explicit limits on any engagement claims.

### What to protect when scope gets tight

Protect the crossing, a genuine learned language, physically working inventions, private perspectives and the joy of teaching a pupil who later surprises you. Reduce districts, population, material varieties, voice options and campaign length first. Defer network multiplayer, unrestricted imports, general fluid simulation and any universal simulation platform until a second application proves a shared need.

**End the guided introduction on the stranger, then leave the bench open.** Let the person playing teach Pip a signal. Let Pip teach it to somebody else. Then take the player's hands off the controls. A stranger approaches the ruler with a cup full of water.

Does anyone say “after you”?
