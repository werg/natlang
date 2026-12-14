export async function witness(this: Actor, ctx: Turn) {
  const voice = ctx.event.voice
  if (!voice?.understood) return ctx.wait()
  ctx.state.lastVoice = voice.speaker
  if (!voice.direct) return ctx.wait()
  const verdict = await this.decide(
    'verse',
    'How shall I enter these words in my ledger?',
    ['first hand', 'hearsay', 'leave blank'],
    voice,
  )
  if (verdict !== 'leave blank') await this.remember(voice.speaker + ' · ' + verdict + ' · ' + voice.text)
  return ctx.wait()
}
