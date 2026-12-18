# Benchmarks

How MC# compares with the two other tools that turn code into datapacks, **JMC** and **Sandstone**: the speed of the generated datapack in game, and the size of the source code. All numbers come from one script run (`mcs` 3.0 development build, 2026-12-16); the tables below are copied from its output, not rounded in MC#'s favour.

**In short:** across seven kernels the MC# datapacks run at **1.06×** the time of the faster of JMC and Sandstone (geometric mean), about even, while the MC# source is **55% shorter than JMC's and 21% shorter than Sandstone's** in lines.

## 1. Execution speed

Milliseconds for one call of the kernel on a vanilla Minecraft 26.2 server, **lower is better**. No mods and no MC# runtime: just the generated datapack.

| Kernel | MC# | JMC | Sandstone | MC# ÷ faster of the two |
|---|---|---|---|---|
| noise (value noise over a 48×48 map) | 737 | **642** | 643 | 1.15 |
| battle (2000 attack / damage pairs) | 24.5 | **22.8** | 23.1 | 1.07 |
| loops (nested counting loops, 60000) | **93.0** | 114.6 | **93.0** | 1.00 |
| arrays (insertion sort, 256 elements) | 108.9 | **92.6** | 217.4 | 1.18 |
| recursion (`fib(18)`) | 15.8 | 17.6 | **14.1** | 1.12 |
| econ (province economy tick) | **14.6** | 16.3 | 17.2 | 0.89 |
| units (orders and movement of 2000 units) | 43.2 | **40.4** | 41.8 | 1.07 |
| **Geometric mean** | | | | **1.06** |

- MC# is the fastest or tied in 2 of 7 kernels (`loops`, `econ`), and slower than the best tool by 7–18% in the other five.
- Every kernel in every tool printed the same checksum as an independent Python reference before it was timed, so the programs do the same work.
- `noise`, `battle`, `econ` and `units` are pieces of a real game written in MC#; `loops`, `arrays` and `recursion` are synthetic.

## 2. Source size

Lines of the same seven kernels, counting non-blank lines that are not comments. Each tool's version does the same work and was tuned the same way (an optimization applied by hand to one was applied to the others).

| Kernel | MC# | JMC | Sandstone |
|---|---|---|---|
| noise | **49** | 141 | 63 |
| battle | **40** | 79 | **40** |
| loops + arrays + recursion | **29** | 95 | 87 |
| econ | 79 | 153 | **73** |
| units | **90** | 168 | 95 |
| **Total lines** | **289** | 643 | 366 |
| Total characters without whitespace | **4,964** | 7,578 | 12,303 |

MC# is 55% shorter than JMC and 21% shorter than Sandstone in lines; in characters it is 35% shorter than JMC and 60% shorter than Sandstone. It is **not** the shortest in every kernel: Sandstone's `econ` is 6 lines shorter, and `battle` ties.

## What these numbers do not say

- **Build time:** MC# is the slowest to compile. In an earlier run (2026-12-05, MC# 1.0) building a 50-function project took about 1.2 s with MC#, 0.34 s with Sandstone and 0.12 s with JMC. The runs above did not re-measure it.
- **One machine, one session.** AMD Ryzen 5 5600, OpenJDK 25, unmodified Mojang server 26.2 (`-Xms2G -Xmx2G`), a fresh server per round and tool, 3 rounds of 5 batches (medians, then the mean of the rounds). No players were online; the cost of delivering messages is not included.
- **The JMC and Sandstone versions were written by the MC# author's AI assistant**, from the MC# kernels, and were not reviewed by the authors of those tools. A tool's expert may write them shorter or faster. JMC was GitHub main `eea4322`, Sandstone 1.1.21.
- **It was measured with the 3.0 compiler.** MC# 3.1 and 3.2 add features and were not benchmarked again.
- The kernels were chosen before timing. The MC# kernels use the default floor division of 3.0.
- The kernels and the measuring scripts are not published yet.
