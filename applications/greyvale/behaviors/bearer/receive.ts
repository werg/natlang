export async function receive(this: Actor, ctx: Turn) {
  const { item, version, from, delivery, progress } = ctx.event
  const object = ctx.possessions.find((o) => o.id === item && o.version === version)
  if (!object) return ctx.wait()
  const pledge = ctx.possessions.find((o) => o.presence)
  if (pledge?.lend && object.kind === 'letter' && !delivery && !object.request) {
    const bearer = ctx.visible.find((p) => p.name === from && p.distance <= 4)
    if (!bearer) return ctx.wait()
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
    if (grant === 'lend')
      return ctx.play({
        ...(await pledge.lend(bearer)),
        speech: 'Carry it to the bell. Let the hungry pass.',
      })
    return ctx.play(await this.say('Ink is cheap. Who will feed the far bank?'))
  }
  if (object.presence) {
    if (progress) {
      if (ctx.here === ctx.objectiveSite && ctx.inTown && ctx.acts.includes('claim'))
        return ctx.play({ title: 'Stand witness', act: 'claim' })
      await this.intend('Stand witness', { idle: true }, progress)
      return ctx.play(ctx.circuit([ctx.objectiveSite]))
    }
    const duty = await this.decide(
      'witness',
      'Will I carry this pledge to the bell and stand there for my household?',
      ['pledge', 'keep'],
      { from, object, beliefs: ctx.beliefs },
    )
    if (duty === 'keep') return ctx.wait()
    await this.intend('Stand witness', { idle: true }, { witness: true })
    return ctx.play({ ...ctx.circuit([ctx.objectiveSite]), speech: 'I shall stand witness.' })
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
      'Account from watch ' + object.report.t + ' carried by ' + from,
    )
    return ctx.wait()
  }
  // The promise belongs to this copy and this person. A new owner decides afresh.
  if (object.request && !delivery) {
    const { site, returnTo, author } = object.request
    if (!progress) {
      const history = await this.recall({ at: site })
      const answer = await this.decide(
        'bearer/read',
        'Will I go there and bring back my own report?',
        ['accept', 'decline'],
        { object, from, history, beliefs: ctx.beliefs },
      )
      if (answer === 'decline') return ctx.play(await this.say('I cannot promise that journey.'))
      await this.remember('Promised ' + object.from + ' news from ' + site)
      await this.intend('Visit ' + site, { idle: true }, { phase: 'out' })
      return ctx.play({ ...ctx.stop(), speech: 'I will bring you news.' })
    }
    const phase = (progress as { phase: string }).phase
    const returning = phase === 'back'
    const destination = returning ? returnTo : site
    const recipient = ctx.visible.find((person) => person.id === author)
    if (returning && recipient && recipient.distance <= 4) {
      const report = ctx.possessions
        .slice()
        .reverse()
        .find((o) => o.report?.at === site && o.from === ctx.name)
      if (report?.pass) return ctx.play({ ...(await report.pass(recipient)), speech: 'Here is what I saw.' })
      return ctx.wait()
    }
    if (!ctx.inside && ctx.inTown && ctx.here === destination) {
      if (!returning) {
        await this.intend('Return to ' + returnTo, { idle: true }, { phase: 'back' })
        return ctx.play(await this.write('My account of ' + site + ' on watch ' + ctx.watch, site))
      }
      if (!recipient) {
        await this.intend('Give my report to ' + object.from, { person: author }, progress)
        return ctx.play(await this.say('I have returned with news.'))
      }
    }
    await this.intend('Reach ' + destination, { idle: true }, progress)
    const door = ctx.objects.find((o) => o.id === ctx.inside)
    if (door) return ctx.play(await door.leave())
    if (returning && recipient) return ctx.play(ctx.follow(recipient, 2, 'last'))
    return ctx.play(ctx.circuit([destination]))
  }
  if (!progress) {
    if (!delivery && !object.study) return ctx.wait()
    const options = ['decline']
    if (delivery) options.push('carry')
    if (object.study) options.push('learn')
    const choice = await this.decide('bearer/read', 'What should I do with this object?', options, {
      object,
      from,
      delivery,
    })
    if (choice === 'learn' && object.study)
      return ctx.play({ ...(await object.study()), speech: 'I will remember this.' })
    if (choice === 'carry' && delivery) {
      await this.resumeIn(1, { traveling: true })
      return ctx.play({
        ...ctx.stop(),
        title: 'Carry ' + object.title,
        speech: 'I will take it to ' + delivery.reader + '.',
      })
    }
    return ctx.play(await this.say('I will keep it here.'))
  }
  if (!delivery) return ctx.wait()
  const { reader, site } = delivery
  const to = ctx.visible.find((b) => b.id !== ctx.id && (b.name === reader || b.id === reader))
  if (to && to.distance <= 4 && object.pass) return ctx.play(await object.pass(to))
  if (ctx.motion && !('person' in ctx.motion)) {
    await this.resumeIn(1, progress)
    return ctx.wait()
  }
  if (!to && ctx.here === site && ctx.inTown && !ctx.inside) {
    const decision = await this.decide(
      'missing',
      'The reader is absent. Wait here or abandon the errand and keep the object?',
      ['wait', 'abandon'],
      delivery,
    )
    if (decision === 'abandon') return ctx.play(ctx.stop())
    await this.resumeIn(1, progress)
    return ctx.play(await this.say('I am waiting for ' + reader + '.'))
  }
  await this.resumeIn(1, progress)
  if (ctx.inside) {
    const room = ctx.objects.find((o) => o.id === ctx.inside)
    if (room) return ctx.play(await room.leave())
  }
  return ctx.play(to ? ctx.follow(to, 2, 'last') : await this.travelTo(site))
}
