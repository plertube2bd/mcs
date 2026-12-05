import type { FromTextWebview, Place } from '../src/text/protocol.ts';

declare function acquireVsCodeApi(): { postMessage(message: FromTextWebview): void; setState(state: Place): void };

/** The extension. It can be acquired only once. */
export const vscode = acquireVsCodeApi();
