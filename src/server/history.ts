import fs from 'node:fs';
import path from 'node:path';
import { subdir } from './paths.js';
import type { ReviewReport, Settings } from '../shared/types.js';

/** Persists review reports per-run. Honors retention settings. */
export class HistoryStore {
  constructor(private getSettings: () => Settings) {
    subdir('reports');
  }

  save(report: ReviewReport): void {
    if (!this.getSettings().retention.keepReports) return;
    const file = path.join(subdir('reports'), `${report.id}.json`);
    fs.writeFileSync(file, JSON.stringify(report, null, 2), 'utf8');
    this.prune();
  }

  list(): ReviewReport[] {
    const dir = subdir('reports');
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
    const reports: ReviewReport[] = [];
    for (const f of files) {
      try { reports.push(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch { /* skip corrupt */ }
    }
    return reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  get(id: string): ReviewReport | undefined {
    try { return JSON.parse(fs.readFileSync(path.join(subdir('reports'), `${id}.json`), 'utf8')); } catch { return undefined; }
  }

  delete(id: string): boolean {
    const file = path.join(subdir('reports'), `${id}.json`);
    if (!fs.existsSync(file)) return false;
    fs.unlinkSync(file);
    return true;
  }

  clear(): number {
    const dir = subdir('reports');
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
    for (const f of files) fs.unlinkSync(path.join(dir, f));
    return files.length;
  }

  private prune(): void {
    const max = this.getSettings().retention.maxRuns;
    const reports = this.list();
    for (const r of reports.slice(max)) this.delete(r.id);
  }
}
