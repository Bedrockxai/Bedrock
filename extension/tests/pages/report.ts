/** What a test asks a page afterwards. `sends` and `enters` have to stay at zero: the extension never submits. */
export interface Report {
  sends: number;
  enters: number;
  submits: number;
  /** The text in the editor's own model, not what the page shows. */
  text(): string;
  /** Gives the editor a text without any typing, as if the person had written it. Only where a test needs it. */
  put?(text: string): void;
}
declare global {
  interface Window {
    report: Report;
  }
}

export function startReport(text: () => string): Report {
  const report: Report = { sends: 0, enters: 0, submits: 0, text };
  window.report = report;
  document.addEventListener('keydown', (e) => e.key === 'Enter' && report.enters++, true);
  document.addEventListener('submit', (e) => {
    e.preventDefault();
    report.submits++;
  }, true);
  document.querySelector('#send')?.addEventListener('click', () => report.sends++);
  return report;
}
