export async function receive(this: Me, event: EventData) {
  const { item, version, from, delivery } = event
  const object = ctx.possessions.find((o) => o.id === item && o.version === version)
  if (!object) return
  // The object as I hold it now: a hand-over changes its version.
  const held = () => ctx.possessions.find((o) => o.id === item)
  const leave = async () => {
    const room = ctx.objects.find((o) => o.id === ctx.inside)
    if (room) await room.leave()
  }
  const pledge = ctx.possessions.find((o) => o.presence)
  if (pledge?.lend && object.kind === 'letter' && !delivery && !object.request) {
    const bearer = ctx.visible.find((p) => p.name === from && p.distance <= 4)
    if (!bearer) return
    const grant = await this.decide(
      'entrust',
      'Does this letter justify lending my pledge to this bearer under my oath?',
      ['lend', 'keep'],
      { letter: await object.open?.(), bearer: from, pledge: pledge.title, beliefs: ctx.beliefs },
    )
    await this.believe(
      'Bearer ' + from,
      grant === 'lend' ? 'I trust them with the pledge.' : 'I shall keep my own counsel.',
      'likely',
      'A letter from ' + object.from,
    )
    if (grant === 'lend') {
      await this.say('Carry it to the bell. Let the hungry pass.')
      await pledge.lend(bearer)
    } else await this.say('Ink is cheap. Who will feed the far bank?')
    return
  }
  if (object.presence) {
    const duty = await this.decide(
      'witness',
      'Will I carry this pledge to the bell and stand there for my household?',
      ['pledge', 'keep'],
      { from, object, beliefs: ctx.beliefs },
    )
    if (duty === 'keep') return
    await this.say('I shall stand witness.')
    // Stand at the bell, hour after hour, while the pledge is still mine.
    const stand = async (hours: number): Promise<void> => {
      if (!hours || !held()) return
      await leave()
      const there = await this.travelTo(ctx.objectiveSite)
      if (!there.ok) return
      const bell = ctx.objects.find((o) => o.kind === 'bell')
      if (bell && !bell.use && bell.approach) await bell.approach()
      const contest = await this.claim()
      if (contest.ok) return stand(hours - 1)
    }
    return stand(4)
  }
  if (object.report && !delivery && !object.request) {
    const place = object.report.at
    const witness = object.report.witness
    const confidence = await this.decide(
      'bearer/weigh',
      'Can I take this witness at their word?',
      ['doubtful', 'likely', 'certain'],
      {
        report: object.report,
        letter: await object.open?.(),
        observations: await this.recall({ at: place }),
        correspondence: await this.recall({ person: witness }),
        beliefs: ctx.beliefs,
      },
    )
    await this.believe(
      'Witness ' + witness,
      witness + ' speaks truly about ' + ctx.places[place],
      confidence,
      'Account from hour ' + object.report.t + ' carried by ' + from,
    )
    return
  }
  // The promise belongs to this copy and this person. A new owner decides afresh.
  if (object.request && !delivery) {
    const { site, returnTo, author } = object.request
    const answer = await this.decide(
      'bearer/read',
      'Will I go there and bring back my own report?',
      ['accept', 'decline'],
      { object, from, history: await this.recall({ at: site }), beliefs: ctx.beliefs },
    )
    if (answer === 'decline') {
      await this.say('I cannot promise that journey.')
      return
    }
    await this.remember('Promised ' + object.from + ' news from ' + site)
    await this.say('I will bring you news.')
    await leave()
    const out = await this.travelTo(site)
    if (!out.ok) {
      await this.remember('I did not reach ' + site + ': ' + out.reason)
      return
    }
    await this.write('My account of ' + site + ' in hour ' + ctx.hour, site)
    const back = await this.travelTo(returnTo)
    if (!back.ok) return
    const recipient = ctx.visible.find((person) => person.id === author)
    if (!recipient) {
      await this.say('I have returned with news.')
      await this.remember('Give my report of ' + site + ' to ' + object.from)
      return
    }
    if (recipient.distance > 4) await recipient.approach()
    const report = ctx.possessions
      .slice()
      .reverse()
      .find((o) => o.report?.at === site && o.from === ctx.name)
    const reader = ctx.visible.find((person) => person.id === author)
    if (report?.pass && reader) {
      await this.say('Here is what I saw.')
      await report.pass(reader)
    }
    return
  }
  if (!delivery && !object.study) return
  const options = ['decline']
  if (delivery) options.push('carry')
  if (object.study) options.push('learn')
  const choice = await this.decide('bearer/read', 'What should I do with this object?', options, {
    object,
    from,
    delivery,
  })
  if (choice === 'learn' && object.study) {
    await this.say('I will remember this.')
    await object.study()
    return
  }
  if (choice !== 'carry' || !delivery) {
    await this.say('I will keep it here.')
    return
  }
  const { reader, site } = delivery
  await this.say('I will take it to ' + reader + '.')
  // Look for the reader until the object is handed over or the errand is called off.
  const carry = async (tries: number): Promise<void> => {
    const to = ctx.visible.find((b) => b.id !== ctx.id && (b.name === reader || b.id === reader))
    const mine = held()
    if (!mine) return
    if (to && to.distance <= 4 && mine.pass) {
      await mine.pass(to)
      return
    }
    await leave()
    if (to) {
      const near = await to.approach()
      if (!near.ok && near.reason?.startsWith('A new order')) return
    } else if (ctx.here !== site || !ctx.inTown) {
      const there = await this.travelTo(site)
      if (!there.ok) return
    } else {
      const decision = await this.decide(
        'missing',
        'The reader is absent. Wait here or abandon the errand and keep the object?',
        ['wait', 'abandon'],
        delivery,
      )
      if (decision === 'abandon') return
      await this.say('I am waiting for ' + reader + '.')
      await this.wait(8)
    }
    if (tries > 0) return carry(tries - 1)
  }
  return carry(12)
}
