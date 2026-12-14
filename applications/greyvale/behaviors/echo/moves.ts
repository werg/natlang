export async function moves(this: Actor, ctx: Turn) {
  const voice = ctx.voices.filter((v) => v.understood).at(-1)
  if (!voice || voice.text === ctx.state.echo) return ctx.wait()
  const answer = await this.decide('verse', 'What does the bell demand?', ['repeat', 'resist'], voice)
  ctx.state.echo = voice.text
  if (answer === 'repeat') return ctx.play(await this.say(voice.text, 'shout'))
  return ctx.wait()
}
