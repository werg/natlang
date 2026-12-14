import voice from './voice.nl'
import agreement from './agreement.nl'

export async function speak(meeting: Parameters<typeof voice>[0]) {
  const reply = await voice(meeting)
  if (reply.response === 'conversation') return reply
  const heard = await agreement(meeting.question, reply.words)
  return heard.agreement === reply.response ? reply : { ...reply, response: 'conversation' as const }
}
