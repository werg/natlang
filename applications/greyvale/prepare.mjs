// Adapt only the game's private GGUF profile. Keep the workstation defaults intact.
import { readFileSync, writeFileSync } from 'node:fs'
const config = new URL('.save/config/config.json', import.meta.url)
const c = JSON.parse(readFileSync(config, 'utf8'))
const local = c.profiles['lfm-latest-gguf']
local.request.chat_template_kwargs.enable_thinking = false
if (process.env.NATLANG_LLAMA_SERVER) local.local.server = process.env.NATLANG_LLAMA_SERVER
writeFileSync(config, JSON.stringify(c, null, 2))
