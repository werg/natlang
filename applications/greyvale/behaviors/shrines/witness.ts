export async function witness(this: Me, event: EventData) {
  const voice = event.voice
  if (!voice?.understood) return
  ctx.state.lastVoice = voice.speaker
  if (!voice.direct) return
  const verdict = await this.decide(
    'verse',
    'How shall I enter these words in my ledger?',
    ['first hand', 'hearsay', 'leave blank'],
    voice,
  )
  if (verdict !== 'leave blank') await this.remember(voice.speaker + ' · ' + verdict + ' · ' + voice.text)
}
