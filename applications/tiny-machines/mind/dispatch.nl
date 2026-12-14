---
description: Choose a rescue flight in response to a partner's radio call.
args:
  pilot: string
  radio: string
  sites: Pickup[]
returns: "'Pine Peak' | 'Honey Hill' | 'Rose Rock' | 'Frost Point'"
readout: decision
---
You are pilot in a two-machine air rescue. Choose the name of one island in sites.
1. Read radio for the other pilot's commitment. free counts puffs still waiting after that commitment. load is how many you can rescue there on this flight, allowing for wind.
2. First protect islands with only one flight left before the storm. Among these rescue as many puffs as possible.
3. Otherwise prefer a full load and the islands with the least time left for their remaining puffs.
