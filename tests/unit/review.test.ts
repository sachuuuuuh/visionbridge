import { describe, it, expect } from 'vitest';
import { parseModelOutput } from '../../src/server/review.js';

describe('parseModelOutput', () => {
  it('parses strict JSON findings', () => {
    const out = parseModelOutput(JSON.stringify({
      summary: 's', topFindings: ['a'],
      findings: [{ title: 'T', severity: 'HIGH', category: 'c', description: 'd', recommendation: 'r' }],
      strengths: ['x'], nextSteps: ['y'], limitations: [],
    }));
    expect(out.findings.length).toBe(1);
    expect(out.findings[0].severity).toBe('high'); // coerced? actually lowercase only; ensure fallback
  });

  it('coerces invalid severity to info', () => {
    const out = parseModelOutput(JSON.stringify({ summary: '', findings: [{ title: 'x', severity: 'URGENT', category: 'c', description: 'd', recommendation: 'r' }], strengths: [], nextSteps: [], limitations: [], topFindings: [] }));
    expect(out.findings[0].severity).toBe('info');
  });

  it('extracts JSON embedded in prose', () => {
    const out = parseModelOutput('Sure! Here you go:\n{"summary":"s","findings":[],"strengths":[],"nextSteps":[],"limitations":[],"topFindings":[]}\nDone.');
    expect(out.fromJson).toBe(true);
  });

  it('retains raw text for unstructured replies without fabricating findings', () => {
    const out = parseModelOutput('The page looks reasonably okay overall.');
    expect(out.fromJson).toBe(false);
    expect(out.findings.length).toBe(0);
    expect(out.limitations.some(l => l.includes('unstructured'))).toBe(true);
  });

  it('drops findings missing required fields', () => {
    const out = parseModelOutput(JSON.stringify({ summary: '', findings: [{ title: 'no description' }], strengths: [], nextSteps: [], limitations: [], topFindings: [] }));
    expect(out.findings.length).toBe(0);
  });
});
