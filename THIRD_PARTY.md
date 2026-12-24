# Third-party projects

## M-POST (not included)

MPostLib generates datapacks and resource packs that work together with **M-POST**, a separate project:

- https://github.com/HO-RIZON/M-POST, "Copyright 2026 RA-IDER", Apache License 2.0 (see its `LICENSE`, `NOTICE` and `THIRD_PARTY.md`).

MC# contains **no files of M-POST**, and neither do the packs that MC# generates: no shaders, fonts, textures, effects, functions
or documentation. The code in `src/Mcs.Compiler/Codegen.MPost.cs` was written for MC#. It refers to M-POST's effects and font by
name and follows the packet and bus layout that M-POST publishes, which it needs to interoperate. Whoever uses MPostLib gets
M-POST from its own releases, under its own licence.

- Do not add M-POST files to this repository, tests included. To test against it, use a copy outside the repository.
- Whoever puts M-POST files into a pack of their own (for example a merged resource pack for a map) redistributes M-POST. The
  Apache License 2.0, section 4, then asks for a copy of the licence, the notices and the `NOTICE` text, and a note in changed files.
- The name M-POST only says what MPostLib works with. MC# is not affiliated with or endorsed by M-POST, RA-IDER, Mojang or Microsoft.
