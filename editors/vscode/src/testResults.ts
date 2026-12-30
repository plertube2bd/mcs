// The lines of `mcs test --json` (tools/mcsim.py, run_tests).
export interface TestResult {
	test: string; file: string; line: number; ok: boolean; layers: number;
	runs: { versions: string[]; output: string[]; problems: { text: string; file: string | null; line: number | null; want: string | null; got: string | null }[] }[];
}

export function readResult(line: string): TestResult | undefined {
	if (!line.startsWith('{"test"')) return undefined;
	try { return JSON.parse(line) as TestResult; } catch { return undefined; }
}

/** What the output of a test shows. Versions are named only when they behaved differently. */
export function resultLines(r: TestResult): string[] {
	const lines = [`${r.ok ? 'ok  ' : 'FAIL'} ${r.test}`];
	for (const run of r.runs) {
		if (run.versions.length < r.layers) lines.push(`  Minecraft ${run.versions.join(', ')}:`);
		lines.push(...run.problems.map((p) => '  ' + p.text), ...run.output.map((l) => '    ' + l));
	}
	return lines;
}
