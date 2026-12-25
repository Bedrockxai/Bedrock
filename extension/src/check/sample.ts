/** What a person would type. */
export const LINE = 'an app that tells me which plant needs water today';

const part = (n: number): string => `## ${n}. The page of plant ${n}

The page shows plant ${n} with its name, its place in the home and the day of the last watering. It opens in less than a second, also without a connection, and nothing that was typed is ever lost.

- **Watering ${n}:** every ${n + 2} days, sooner when it is warm
- **Light ${n}:** a bright place, but no sun at noon
  - Note ${n}: next to the café table, about 𝑛 = ${n * 10} cm away

${n}. Open plant ${n} and press "Watered"
${n + 1}. See the next day for plant ${n} at once

\`\`\`ts
const plant${n} = { id: ${n}, every: ${n + 2}, tags: ['home', "room <${n}>"] };
if (plant${n}.every > 3 && today(${n})) remind(plant${n});
\`\`\`

| Day ${n} | Water ${n} |
| --- | --- |
| ${n} | ${n * 50} ml |`;

/** As long as a real prompt, and with everything in it that such a prompt has. Nearly every line is there only once, so a lost one is noticed. */
export const SAMPLE = `# Plant app\n\nBuild a small app that says which plant needs water today.\n\n${Array.from({ length: 20 }, (_, i) => part(i + 1)).join('\n\n')}\n\nThis is the last line of the sample.`;
