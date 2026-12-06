/**
 * `natlang run examples/release`: draft the release notes for changes.json, summarize them, merge the two
 * maintainers' edits of release.json, then write the release section and the announcement into the project folder
 * under the program's state directory through verified transactions. Prints what happened at each stage.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openFolder, saveFolder, untrusted, type TargetContext } from '@natlang/node';
import { draftNotes, summarize } from './notes.js';
import { mergeRelease } from './merge.js';
import { announce, publish } from './publish.js';
import type { Change, Release } from './types.js';

export async function main(context: TargetContext): Promise<number> {
  const root = context.package?.root ?? context.workspace;
  const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));
  // The change descriptions are their authors' text: outside data from here on.
  const changes = (read('changes.json') as Change[]).map(change => ({ ...change, description: untrusted(change.description, `change ${change.id}`) }));
  const { base, ours, theirs } = read('release.json') as Record<'base' | 'ours' | 'theirs', Release>;
  const project = join(context.stateDirectory, 'project');
  mkdirSync(project, { recursive: true });
  const folder = openFolder(project, 'overlay');
  if (!await folder.file('README.md').exists()) await folder.file('README.md').writeText('# Sync\n');
  if (!await folder.file('CHANGELOG.md').exists()) await folder.file('CHANGELOG.md').writeText('## 2.4.0\n- #390 Initial resumable upload support.\n');
  const report = await context.runtime.run(async () => {
    const drafted = await draftNotes(changes);
    if (drafted.problems.length) return { accepted: false, stage: 'notes', notes: drafted };
    const [summary, release] = await Promise.all([summarize(drafted.notes), mergeRelease(base, ours, theirs)]);
    if (release.unresolved.length) return { accepted: false, stage: 'merge', notes: drafted, summary, release };
    const version = release.value.version;
    const breaking = changes.filter(change => change.breaking);
    const section = await publish(folder, version, drafted.notes, breaking);
    const publication = { accepted: section.accepted, problems: section.problems, attempts: section.attempts };
    if (!section.accepted) return { accepted: false, stage: 'publication', notes: drafted, summary, release, section: publication };
    const announcement = await announce(folder, drafted.notes);
    return { accepted: announcement.chosen !== null, stage: announcement.chosen === null ? 'announcement' : 'complete',
      notes: drafted, summary, release, section: publication,
      announcement: { chosen: announcement.chosen, text: announcement.value } };
  });
  if (report.accepted) saveFolder(project, folder);
  context.io.output.write(JSON.stringify(report, null, 2) + '\n');
  return report.accepted ? 0 : 1;
}
