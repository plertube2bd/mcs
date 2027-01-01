// A tiny syntax highlighter for the code blocks of the docs (MC#, shell, JSON, mcfunction, GLSL). No dependencies.
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const KEYWORDS = new Set(('abstract as base bool break case catch char checked class const continue decimal default delegate do double else enum ' +
  'event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object ' +
  'operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this ' +
  'throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while var partial asm use').split(' '));
const TYPES = new Set('Milli Q16 NString NArray Entity EntityObject Position Block Item Player Entities Exec Execute Text Wait Unroll Camera Actor'.split(' '));
const SH_WORDS = new Set('mcs sudo python3 node git cd mkdir cp rm ls cat echo export'.split(' '));

// each rule: [class, regex]; the first rule that matches at the current position wins
const RULES = {
  csharp: [
    ['c', /\/\/[^\n]*|\/\*[\s\S]*?\*\//y],
    ['s', /\$?@?"(?:\\.|[^"\\\n])*"/y],
    ['s', /'(?:\\.|[^'\\\n])+'/y],
    ['p', /#[a-z]+[^\n]*/y],
    ['n', /\b\d[\d_]*(?:\.\d+)?[fFdDmMuUlL]*\b|\b0x[0-9a-fA-F]+\b/y],
    ['a', /\[[A-Z][A-Za-z]*(?:\([^\]\n]*\))?\]/y],
    ['w', /[A-Za-z_][A-Za-z_0-9]*/y],
  ],
  sh: [
    ['c', /#[^\n]*/y],
    ['s', /"(?:\\.|[^"\\])*"|'[^']*'/y],
    ['n', /--?[A-Za-z][\w-]*/y],
    ['w', /[A-Za-z_][A-Za-z_0-9.-]*/y],
  ],
  json: [
    ['k', /"(?:\\.|[^"\\])*"(?=\s*:)/y],
    ['s', /"(?:\\.|[^"\\])*"/y],
    ['n', /-?\b\d+(?:\.\d+)?\b/y],
    ['w', /\b(?:true|false|null)\b/y],
  ],
  mcfunction: [
    ['c', /^[ \t]*#[^\n]*/my],     // only at the start of a line: #x elsewhere is a fake player or a tag
    ['s', /"(?:\\.|[^"\\])*"/y],
    ['a', /@[aeprsn](?:\[[^\]\n]*\])?/y],
    ['n', /-?\b\d+(?:\.\d+)?[bdfsL]?\b/y],
    ['w', /[a-z_]+(?::[a-z_\/]+)?/y],
  ],
  glsl: [
    ['c', /\/\/[^\n]*|\/\*[\s\S]*?\*\//y],
    ['p', /#[a-z]+[^\n]*/y],
    ['n', /\b\d+(?:\.\d+)?f?\b/y],
    ['w', /[A-Za-z_][A-Za-z_0-9]*/y],
  ],
};
RULES.mcs = RULES.csharp;
RULES.cs = RULES.csharp;
RULES.bash = RULES.sh;
RULES.shell = RULES.sh;

const GLSL_WORDS = new Set('uniform in out void float int vec2 vec3 vec4 mat4 sampler2D return if else for const layout'.split(' '));
const MC_COMMANDS = new Set('execute scoreboard function tellraw data tag summon kill give clear effect schedule say title tp teleport playsound'.split(' '));

export function highlight(code, lang) {
  const rules = RULES[(lang || '').toLowerCase()];
  if (!rules) return esc(code);
  const L = lang.toLowerCase();
  let out = '', i = 0, firstWord = true;
  while (i < code.length) {
    let hit = null;
    for (const [cls, re] of rules) {
      re.lastIndex = i;
      const m = re.exec(code);
      if (m) { hit = [cls, m[0]]; break; }
    }
    if (!hit) {
      if (code[i] === '\n') firstWord = true;
      out += esc(code[i]); i++; continue;
    }
    let [cls, text] = hit;
    if (cls === 'w') {
      if (L === 'json') cls = 'k2';
      else if (L === 'sh' || L === 'bash' || L === 'shell') cls = SH_WORDS.has(text) ? 'k' : null;
      else if (L === 'mcfunction') cls = MC_COMMANDS.has(text) ? 'k' : null;
      else if (L === 'glsl') cls = GLSL_WORDS.has(text) ? 'k' : null;
      else cls = KEYWORDS.has(text) ? 'k' : TYPES.has(text) ? 't' : null;
    }
    out += cls ? `<span class="tk-${cls}">${esc(text)}</span>` : esc(text);
    i += text.length;
    firstWord = false;
  }
  return out;
}
export { esc };
