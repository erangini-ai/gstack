/**
 * Benchmark quality judge — wraps llm-judge.ts for multi-provider scoring.
 *
 * The judge is always Anthropic SDK (claude-sonnet-4-6) for stability. It sees
 * the prompt + N provider outputs and scores each on: correctness, completeness,
 * code quality, edge case handling. 0-10 per dimension; overall = average.
 *
 * Judge adds ~$0.05 per benchmark run. Gated by --judge CLI flag.
 */

import type { BenchmarkReport, BenchmarkEntry } from './benchmark-runner';

export async function judgeEntries(report: BenchmarkReport): Promise<void> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error('ANTHROPIC_API_KEY not set — judge requires Anthropic access.');
  }
  const { default: Anthropic } = await import('@anthropic-ai/sdk').catch(() => {
    throw new Error('@anthropic-ai/sdk not installed — run `bun add @anthropic-ai/sdk` if you want the judge.');
  });
  const { jsonSchemaOutputFormat } = await import('@anthropic-ai/sdk/helpers/json-schema');
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });

  const successful = report.entries.filter(e => e.available && e.result && !e.result.error);
  if (successful.length === 0) return;

  const judgePrompt = buildJudgePrompt(report.prompt, successful);
  const msg = await client.messages.parse({
    model: 'claude-sonnet-4-6',
    max_tokens: 2048,
    messages: [{ role: 'user', content: judgePrompt }],
    output_config: { format: jsonSchemaOutputFormat(SCORES_SCHEMA) },
  });
  if (!msg.parsed_output) return;

  const scores = msg.parsed_output.scores.slice(0, successful.length);
  for (let i = 0; i < successful.length; i++) {
    const s = scores[i];
    if (!s) continue;
    successful[i].qualityScore = s.overall;
    successful[i].qualityDetails = {
      correctness: s.correctness,
      completeness: s.completeness,
      code_quality: s.code_quality,
      edge_cases: s.edge_cases,
    };
  }
}

const SCORES_SCHEMA = {
  type: 'object',
  properties: {
    scores: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          output: { type: 'integer' },
          correctness: { type: 'integer' },
          completeness: { type: 'integer' },
          code_quality: { type: 'integer' },
          edge_cases: { type: 'integer' },
          overall: { type: 'integer' },
          notes: { type: 'string' },
        },
        required: ['output', 'correctness', 'completeness', 'code_quality', 'edge_cases', 'overall', 'notes'],
        additionalProperties: false,
      },
    },
  },
  required: ['scores'],
  additionalProperties: false,
} as const;

function buildJudgePrompt(prompt: string, entries: BenchmarkEntry[]): string {
  const lines: string[] = [
    'You are a strict, fair technical reviewer scoring N model outputs against the same prompt.',
    '',
    '--- PROMPT ---',
    prompt.length > 4000 ? prompt.slice(0, 4000) + '\n[...truncated for judge budget...]' : prompt,
    '',
    '--- OUTPUTS ---',
  ];
  entries.forEach((e, i) => {
    const r = e.result!;
    const out = r.output.length > 3000 ? r.output.slice(0, 3000) + '\n[...truncated...]' : r.output;
    lines.push(`=== Output ${i + 1}: ${r.modelUsed} ===`);
    lines.push(out);
    lines.push('');
  });
  lines.push('');
  lines.push('Score each output on these dimensions (0-10 per dimension):');
  lines.push('  - correctness:   does it solve what the prompt asked?');
  lines.push('  - completeness:  are edge cases and error paths addressed?');
  lines.push('  - code_quality:  naming, structure, explicitness');
  lines.push('  - edge_cases:    handling of nil/empty/invalid input');
  lines.push('');
  lines.push('Return one score object per output, in output order. overall = rounded average of the 4 dimensions.');
  return lines.join('\n');
}
