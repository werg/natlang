# Cloudlift

Two rescue machines fly out together and bring stranded puffs home. The player dispatches flights.
Before launch the pilots propose real routes over the radio. Redirect either and let the other respond.
When one puff is left at a site claimed by the first pilot, the other needs a different destination.
The same applies whether that claim was a suggestion or a player order. With three puffs, both can help.

| Part | Owner | Reason |
|---|---|---|
| Decide a flight | Each pilot calls mind/dispatch.nl on a frozen manifest with the partner's reservation removed | Weigh urgency, available seats, wind and a partner's plan. The same decision serves either pilot. |
| Speak and listen | A route is a typed radio message. The other pilot gets its destination and count. The browser renders the claim and actual load in words. | Commitments must match what will actually fly. |
| Flight rules | public/flight.js | Exact counts, gusts, turn deadlines, one storm delay, simultaneous pickups and loss. A missed puff ends the perfect rescue attempt. |
| Player influence | Browser selects a pilot and destination, protects a site or launches. Changes invalidate outstanding suggestions. | Direct manipulation of flight reservations. Without a model the player dispatches both pilots. |
| World | public/sky.js | Orthographic meshes, camera, fixed island coordinates, animated rotors, suspended cargo and landings interpolate a committed manifest. |
| Service | server.mjs | Serve local assets and run a scored decision on the shared local model. Game state belongs to the individual browser. |
