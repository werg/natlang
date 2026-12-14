export async function moves(this: Me, event: EventData) {
  const voice = ctx.voices.filter((v) => v.understood).at(-1)
  if (!voice || voice.text === ctx.state.echo) return
  const answer = await this.decide('verse', 'What does the bell demand?', ['repeat', 'resist'], voice)
  ctx.state.echo = voice.text
  if (answer === 'repeat') await this.say(voice.text, 'shout')
}
