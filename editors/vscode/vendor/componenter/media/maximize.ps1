# Helper that maximizes new windows of the running VS Code process. Started once and kept waiting, because
# starting PowerShell takes about a second. Reads commands from stdin and ends when stdin is closed:
#   arm   remember the current windows, answer "armed", then maximize the next window that appears
#         and answer "done <milliseconds>" (or "none" after 5 seconds)
# Does not touch windows of other processes or windows that existed before.
param([Parameter(Mandatory)][uint32]$ProcessId)
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class CodeWindows {
	delegate bool Callback(IntPtr h, IntPtr l);
	[DllImport("user32.dll")] static extern bool EnumWindows(Callback c, IntPtr l);
	[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
	[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
	[DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
	[DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
	static List<IntPtr> Windows(uint process) {
		var found = new List<IntPtr>();
		EnumWindows((h, l) => {
			uint pid;
			GetWindowThreadProcessId(h, out pid);
			if (pid != process || !IsWindowVisible(h)) return true;
			// resizable top level windows only: no menus, tooltips or dialogs
			if ((GetWindowLong(h, -16) & 0x00040000) == 0) return true;
			var s = new StringBuilder(64);
			GetClassName(h, s, 64);
			if (s.ToString().StartsWith("Chrome_WidgetWin")) found.Add(h);
			return true;
		}, IntPtr.Zero);
		return found;
	}
	public static void Run(uint process) {
		Console.WriteLine("ready");
		string line;
		while ((line = Console.In.ReadLine()) != null) {
			if (line.Trim() != "arm") continue;
			var before = new HashSet<IntPtr>(Windows(process));
			Console.WriteLine("armed");
			var time = Stopwatch.StartNew();
			bool done = false;
			while (!done && time.ElapsedMilliseconds < 5000) {
				foreach (var h in Windows(process)) {
					if (before.Contains(h)) continue;
					ShowWindow(h, 3);
					done = true;
				}
				if (!done) Thread.Sleep(5);
			}
			Console.WriteLine(done ? "done " + time.ElapsedMilliseconds : "none");
		}
	}
}
"@
[CodeWindows]::Run($ProcessId)
