// VS Code has no API to maximize a window.
// Do not use the `auxiliary: { mode }` option of the internal `_workbench.open` command for this: as of 1.148
// it creates a window that is never painted.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as path from 'node:path';

/** Maximizes new windows as soon as they appear, with a helper process that is started in advance (Windows only). */
export class Maximizer {
	private child?: ChildProcessWithoutNullStreams;
	private started?: Promise<boolean>;
	private waiting: { prefix: string; done: (line: string | undefined) => void }[] = [];
	/** Milliseconds between arming and maximizing, for tests */
	lastDelay?: number;

	constructor(private readonly script: string) {}

	/** Starts the helper; does nothing if it is running or not supported. */
	start(): Promise<boolean> {
		if (process.platform !== 'win32' || !process.env.VSCODE_PID) return Promise.resolve(false);
		return (this.started ??= this.launch(process.env.VSCODE_PID));
	}
	private async launch(pid: string): Promise<boolean> {
		const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
		const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.script, '-ProcessId', pid], { windowsHide: true });
		this.child = child;
		let buffer = '';
		child.stdout.setEncoding('utf8').on('data', (s: string) => {
			buffer += s;
			for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
				const line = buffer.slice(0, i).trim();
				buffer = buffer.slice(i + 1);
				const w = this.waiting.find((x) => x.prefix.split('|').some((p) => line.startsWith(p)));
				if (!w) continue;
				this.waiting.splice(this.waiting.indexOf(w), 1);
				w.done(line);
			}
		});
		child.stderr.setEncoding('utf8').on('data', (s: string) => console.warn('[Item ComponentER]', s));
		const end = () => {
			if (this.child !== child) return;
			this.child = this.started = undefined;
			this.waiting.splice(0).forEach((w) => w.done(undefined));
		};
		child.on('error', end).on('exit', end);
		child.stdin.on('error', end);
		return (await this.line('ready', 20000)) !== undefined;
	}
	private line(prefix: string, timeout: number): Promise<string | undefined> {
		return new Promise((resolve) => {
			const w = { prefix, done: (l: string | undefined) => { clearTimeout(timer); resolve(l); } };
			const timer = setTimeout(() => { this.waiting = this.waiting.filter((x) => x !== w); resolve(undefined); }, timeout);
			this.waiting.push(w);
		});
	}

	/** Resolves when the next new window will be maximized. Never takes long, even if the helper is not available. */
	async arm(): Promise<void> {
		const ready = await Promise.race([this.start(), new Promise<boolean>((r) => setTimeout(() => r(false), 3000))]);
		if (!ready || !this.child) return;
		const armed = this.line('armed', 1000);
		this.child.stdin.write('arm\n');
		if ((await armed) === undefined) return;
		void this.line('done|none', 6000).then((l) => { this.lastDelay = l?.startsWith('done') ? Number(l.slice(5)) : undefined; });
	}

	dispose(): void {
		const c = this.child;
		this.child = this.started = undefined;
		c?.stdin.end();
		c?.kill();
	}
}
