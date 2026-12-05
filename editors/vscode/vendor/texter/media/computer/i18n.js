/*
 * Datapack ComputER — UI text in English and Korean.
 * The language is Datapack TextER's `mcsTexter.language` setting: auto | en | ko
 * (auto = Korean when VS Code's display language is Korean, English otherwise).
 * Used by the extension host (CommonJS) and the webview (global `CalcI18n`).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CalcI18n = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // key: [English, 한국어]   — {0}, {1}, … are replaced by arguments
  const D = {
    // ── operations: names ──
    'op.add': ['Add', '더하기'], 'op.sub': ['Subtract', '빼기'], 'op.mul': ['Multiply', '곱하기'], 'op.div': ['Divide', '나누기'],
    'op.mod': ['Modulo', '나머지'], 'op.abs': ['Absolute value', '절댓값'], 'op.negate': ['Negate', '부호 반전'], 'op.avg': ['Average', '평균'],
    'op.pow': ['Power', '거듭제곱'], 'op.max': ['Maximum', '최댓값'], 'op.min': ['Minimum', '최솟값'], 'op.conditional': ['Conditional', '조건'],
    'op.number_dispatcher': ['Number dispatcher', '분기'], 'op.weighted_list': ['Weighted list', '가중 랜덤'], 'op.constant': ['Constant', '상수'],
    'op.uniform': ['Uniform random', '균등 랜덤'], 'op.storage': ['Data storage', '데이터 스토리지'], 'op.environment_attribute': ['Environment attribute', '환경 속성'],
    'op.sqrt': ['Square root', '제곱근'], 'op.length': ['Vector length', '벡터 길이'], 'op.sin': ['Sine', '사인'], 'op.cos': ['Cosine', '코사인'],
    'op.ceil': ['Ceiling', '올림'], 'op.floor': ['Floor', '내림'], 'op.round': ['Round', '반올림'], 'op.truncate': ['Truncate', '버림'],
    'op.from_int': ['Int → float', '정수→실수'], 'op.enchantment_level': ['Enchantment level', '인챈트 레벨'], 'op.floor_div': ['Floored divide', '내림 나눗셈'],
    'op.floor_mod': ['Floored modulo', '내림 나머지'], 'op.binomial': ['Binomial', '이항 분포'], 'op.from_float': ['Float → int', '실수→정수'],
    'op.score': ['Scoreboard', '스코어보드'],
    // ── operations: descriptions ──
    'desc.add': ['Sum of all inputs (Σ)', '모든 입력의 합 (Σ)'], 'desc.sub': ['left − right', 'left − right'], 'desc.mul': ['Product of all inputs (Π)', '모든 입력의 곱 (Π)'],
    'desc.abs': ['|input|', '|input|'], 'desc.negate': ['−input', '−input'], 'desc.avg': ['Average of the inputs', '입력들의 평균'],
    'desc.int.avg': ['Average (truncated towards 0)', '평균 (0 방향으로 버림)'], 'desc.pow': ['base ^ exponent', 'base ^ exponent'],
    'desc.int.pow': ['base ^ exponent (fails if the exponent is negative)', 'base ^ exponent (exponent가 음수면 실패)'],
    'desc.max': ['Largest input', '입력 중 가장 큰 값'], 'desc.min': ['Smallest input', '입력 중 가장 작은 값'],
    'desc.conditional': ['on_true if the condition passes, otherwise on_false (default 0)', 'condition이 참이면 on_true, 아니면 on_false (기본 0)'],
    'desc.number_dispatcher': ['Tests the conditions in order and uses the value of the first that passes (otherwise default, 0)', '조건을 위에서부터 검사해 처음 통과한 case의 값 (없으면 default, 기본 0)'],
    'desc.weighted_list': ['Picks one entry at random by weight', '가중치에 따라 항목 하나를 무작위로 선택'], 'desc.constant': ['A fixed value', '고정값'],
    'desc.uniform': ['Random value between min and max', 'min ~ max 사이 무작위 값'],
    'desc.int.uniform': ['Random integer between min and max (inclusive)', 'min ~ max 사이 무작위 정수 (양 끝 포함)'],
    'desc.storage': ['Reads an NBT path from command storage (fallback if missing, default 0)', '명령어 storage의 NBT 경로 값을 읽음 (없으면 fallback, 기본 0)'],
    'desc.environment_attribute': ['Environment attribute at the current position', '현재 위치의 환경 속성 값'],
    'desc.div': ['left ÷ right', 'left ÷ right'], 'desc.int.div': ['Quotient truncated towards 0', '0 방향으로 버린 몫'],
    'desc.mod': ['left mod right', 'left mod right'], 'desc.int.mod': ['Remainder of div — mod(−5, 2) = −1', 'div 기준 나머지 — mod(−5, 2) = −1'],
    'desc.sqrt': ['√input', '√input'], 'desc.length': ['√(a² + b² + …)', '√(a² + b² + …)'],
    'desc.sin': ['sin(input) — radians', 'sin(input) — 라디안'], 'desc.cos': ['cos(input) — radians', 'cos(input) — 라디안'],
    'desc.ceil': ['Rounds up', '올림'], 'desc.floor': ['Rounds down', '내림'], 'desc.round': ['Rounds to the nearest', '반올림'], 'desc.truncate': ['Rounds towards 0', '0 방향으로 버림'],
    'desc.from_int': ['Converts an int provider to float', '정수 provider를 실수로 변환'],
    'desc.enchantment_level': ['Enchantment level-based value', '인챈트 레벨 기반 값 (Level-Based Value)'],
    'desc.floor_div': ['Quotient rounded towards −∞ (useful for coordinates)', '−∞ 방향으로 내림한 몫 (좌표 계산에 유용)'],
    'desc.floor_mod': ['Remainder of floor_div — floor_mod(−5, 2) = 1', 'floor_div 기준 나머지 — floor_mod(−5, 2) = 1'],
    'desc.binomial': ['Number of successes in n coin flips with chance p', '성공 확률 p로 n번 동전을 던져 성공한 횟수'],
    'desc.from_float': ['Converts a float provider to int', '실수 provider를 정수로 변환'],
    'desc.score': ['Scoreboard score (fallback if missing, default 0)', '스코어보드 점수 (없으면 fallback, 기본 0)'],
    // ── categories / function groups ──
    'cat.arith': ['Arithmetic', '사칙연산'], 'cat.func': ['Functions', '함수'], 'cat.trig': ['Trigonometry', '삼각함수'], 'cat.round': ['Rounding', '반올림'],
    'cat.agg': ['Aggregate', '집계'], 'cat.cond': ['Conditions', '조건'], 'cat.rand': ['Random', '랜덤'], 'cat.const': ['Constant', '상수'],
    'cat.conv': ['Conversion', '변환'], 'cat.ctx': ['Game data', '게임 데이터'],
    'grp.ops': ['Operators', '연산'], 'grp.funcs': ['Functions', '함수'], 'grp.random': ['Random', '랜덤'], 'grp.cond': ['Conditions', '조건'], 'grp.conv': ['Conversion', '변환'],
    'ph.path': ['NBT path', 'NBT 경로'], 'ph.objective': ['objective name', '목표(objective) 이름'],

    // ── evaluation ──
    'ev.badLbv': ['Invalid level-based value', '잘못된 Level-Based Value'], 'ev.unknownLbv': ['Unknown level-based value: {0}', '알 수 없는 Level-Based Value: {0}'],
    'ev.tooDeep': ['The expression is too deep or has a reference loop', '식이 너무 깊거나 순환 참조가 있습니다'], 'ev.badValue': ['Invalid value', '잘못된 값'],
    'ev.notInKind': ['Type not available in a {0} provider: {1}', '{0} provider에 없는 타입: {1}'], 'ev.needField': ["{0}: '{1}' is required", "{0}: '{1}' 값이 필요합니다"],
    'ev.emptyInputs': ['{0}: inputs are empty', '{0}: 입력이 비어 있습니다'], 'ev.divZero': ['Division by zero', '0으로 나눌 수 없습니다'],
    'ev.negPow': ['Integer power: the exponent cannot be negative', '정수 거듭제곱의 지수는 음수일 수 없습니다'],
    'ev.zeroWeight': ['weighted_list: the weights add up to 0', 'weighted_list: 가중치 합이 0입니다'], 'ev.unknownType': ['Unknown type: {0}', '알 수 없는 타입: {0}'],
    'ev.loop': ['Reference loop: {0}', '순환 참조: {0}'], 'ev.noType': ['no type', 'type 없음'],
    'var.cond': ['Condition {0}', '조건 {0}'], 'var.tag': ['Tag {0}', '태그 {0}'], 'var.refMissing': ['Reference {0} (not found)', '참조 {0} (찾을 수 없음)'], 'var.level': ['Enchantment level L', '인챈트 레벨 L'],
    'kind.int': ['int', '정수'], 'kind.float': ['float', '실수'],

    // ── SNBT / expression parsing ──
    'p.macroUnclosed': ["Macro '$(' is not closed", "매크로 '$(' 가 닫히지 않았습니다"],
    'p.macroName': ["Invalid macro name '{0}' — only letters, digits and _ are allowed", "매크로 이름 '{0}'이(가) 올바르지 않습니다 — 영문, 숫자, _ 만 쓸 수 있습니다"],
    'p.quoteUnclosed': ['The quote is not closed', '따옴표가 닫히지 않았습니다'], 'p.keyNeeded': ['A key name is expected', '키 이름이 필요합니다'],
    'p.valueNeeded': ['A value is expected', '값이 필요합니다'], 'p.colonAfter': ["':' expected after '{0}'", "'{0}' 뒤에 ':'가 필요합니다"],
    'p.commaOrBrace': ["',' or '}' expected", "',' 또는 '}'가 필요합니다"], 'p.commaOrBracket': ["',' or ']' expected", "',' 또는 ']'가 필요합니다"],
    'p.notHere': ["'{0}' is not allowed here", "'{0}'이(가) 여기 올 수 없습니다"], 'p.trailing': ['Unexpected characters after the value', '값 뒤에 알 수 없는 글자가 있습니다'],
    'p.jsonUnclosed': ['The JSON bracket is not closed', 'JSON 괄호가 닫히지 않았습니다'], 'p.jsonError': ['JSON error: {0}', 'JSON 형식 오류: {0}'],
    'p.unknownChar': ["Unknown character '{0}'", "알 수 없는 문자 '{0}'"], 'p.expectedEnd': ["'{0}' expected (the expression ended)", "'{0}'이(가) 필요합니다 (식이 끝났습니다)"],
    'p.expected': ["'{0}' expected", "'{0}'이(가) 필요합니다"],
    'p.condOnly': ['chance()/not() can only be used as the condition of if()/case()', 'chance()/not()은 if()나 case()의 조건 자리에서만 쓸 수 있습니다'],
    'p.unknownName': ["Unknown name '{0}' — write other providers as namespace:id", "알 수 없는 이름 '{0}' — 다른 provider는 namespace:id 형식으로 쓰세요"],
    'p.nameNeeded': ['A name is expected for {0}', '{0} 자리에는 이름이 와야 합니다'],
    'p.condNeeded': ['A condition is expected — chance(0.5), a predicate ID, or {JSON}', '조건이 와야 합니다 — chance(0.5), predicate ID, 또는 {JSON}'],
    'p.incomplete': ['The expression is incomplete', '식이 덜 끝났습니다'],
    'p.count': ['{0}', '{0}개'], 'p.countMin': ['{0} or more', '{0}개 이상'], 'p.countRange': ['{0}–{1}', '{0}~{1}개'],
    'p.arity': ['{0}() takes {1} value(s) (got {2})', '{0}()에는 값이 {1} 필요합니다 (지금 {2}개)'],
    'p.constNum': ['const() takes a number', 'const()에는 숫자가 와야 합니다'],
    'p.pickPairs': ['pick() takes (weight, value) pairs: pick(1, a, 2, b)', 'pick()은 (가중치, 값) 쌍으로 씁니다: pick(1, a, 2, b)'],
    'p.weightInt': ['Weights must be integers ≥ 0', '가중치는 0 이상의 정수여야 합니다'],
    'p.what.target': ['the target', '대상'], 'p.what.objective': ['the objective', '스코어 이름'], 'p.what.storage': ['the storage ID', '스토리지 ID'],
    'p.what.path': ['the NBT path', 'NBT 경로'], 'p.what.attr': ['the environment attribute', '환경 속성'], 'p.what.ref': ['the reference ID', '참조 ID'],
    'p.chanceNum': ['chance() takes a number between 0 and 1', 'chance()에는 0~1 사이 숫자가 와야 합니다'],
    'p.unknownFn': ["Unknown function '{0}()'", "알 수 없는 함수 '{0}()'"],
    'p.strayParen': ["')' without a matching '('", "여는 괄호 '('가 없는 ')'입니다"],
    'p.needOperator': ["An operator (+, -, * …) is expected before '{0}'", "'{0}' 앞에 연산자(+, -, * 등)가 필요합니다"],
    'm.otherwise': ['otherwise', '그 외'], 'm.chance': ['{0}% chance', '{0}% 확률'], 'm.condition': ['condition', '조건'],

    // ── compute command ──
    'c.macroNeedsDollar': ['To use macros $(…) the line must start with $ — e.g. $compute …', '매크로 $(…)를 쓰려면 줄 맨 앞에 $가 있어야 합니다 — 예: $compute …'],
    'c.blockCoords': ['block needs 3 coordinates (x y z)', 'block 뒤에 좌표 3개(x y z)가 필요합니다'], 'c.notCoord': ["'{0}' is not a coordinate", "'{0}'은(는) 좌표가 아닙니다"],
    'c.entityTarget': ['entity needs a target (selector, name or UUID)', 'entity 뒤에 대상(선택자, 이름 또는 UUID)이 필요합니다'],
    'c.badContext': ["'{0}' — the context is one of default, block <x y z>, entity <target>", "'{0}' — 컨텍스트는 default, block <x y z>, entity <대상> 중 하나입니다"],
    'c.needContext': ['A context (default, block, entity) is expected', '컨텍스트(default, block, entity)가 필요합니다'],
    'c.badMode': ["'{0}' — float or integer expected", "'{0}' — float 또는 integer가 필요합니다"], 'c.needMode': ['float or integer expected', 'float 또는 integer가 필요합니다'],
    'c.needProvider': ['A provider (ID or inline definition) is expected', 'provider(ID 또는 인라인 정의)가 필요합니다'],
    'c.inline': ['Inline provider error: {0}', '인라인 provider 오류: {0}'],
    'c.notId': ["'{0}' is not a provider ID (namespace:path or {…})", "'{0}'은(는) provider ID가 아닙니다 (namespace:path 또는 {…})"],
    'c.intScale': ['integer mode has no scale', 'integer 모드에는 scale을 쓸 수 없습니다'], 'c.scaleNum': ["scale '{0}' is not a number", "scale '{0}'은(는) 숫자가 아닙니다"],
    'c.end': ["'{0}' — the compute command should end here", "'{0}' — compute 명령어가 여기서 끝나야 합니다"],

    // ── webview ──
    'w.booting': ['Starting the calculator…', '계산기를 여는 중…'],
    'w.refMissing': ['Reference not found in the workspace. ', '워크스페이스에서 찾지 못한 참조입니다. '], 'w.clickEdit': ['Double-click to edit', '더블 클릭해서 편집'],
    'w.typeExpr': ['Type an expression — e.g. (2 + 7) * 3', '식을 입력하세요 — 예: (2 + 7) * 3'], 'w.atChar': ['{0} (character {1})', '{0} ({1}번째 글자)'],
    'w.notInFloat': ['{0} cannot be used in a float slot — put it inside from_int( … )', '실수 자리에서는 {0}을(를) 쓸 수 없습니다 — from_int( … ) 안에 넣으세요'],
    'w.notInInt': ['{0} cannot be used in an int slot — put it inside from_float( … )', '정수 자리에서는 {0}을(를) 쓸 수 없습니다 — from_float( … ) 안에 넣으세요'],
    'w.macroOnlyCmd': ['Macros $(…) can only be used in compute commands in mcfunction files', '매크로 $(…)는 mcfunction의 compute 명령어에서만 쓸 수 있습니다'],
    'w.scaleBad': ["scale '{0}' must be a number or a $(macro)", "scale '{0}'은(는) 숫자 또는 $(매크로)여야 합니다"],
    'w.resultTip': ['Game data (storage, score, …) and macros count as 0 or their fallback; conditions count as true', '게임 데이터(storage, score 등)와 매크로는 0 또는 fallback, 조건은 참으로 가정한 값입니다'],
    'w.dollarNote': ['Uses a macro, so a $ is added at the start of the line on save ($compute …)', '매크로를 쓰므로 저장할 때 줄 맨 앞에 $가 붙습니다 ($compute …)'],
    'w.cantSave': ['The expression has an error and cannot be saved', '식에 오류가 있어 저장할 수 없습니다'], 'w.saving': ['Saving…', '저장 중…'],
    'w.external': ['The file changed outside — Ctrl+S overwrites it', '파일이 바깥에서 바뀌었습니다 — Ctrl+S 하면 덮어씁니다'],
    'w.unsaved': ['Not saved — press Ctrl+S', '저장되지 않음 — Ctrl+S로 저장'], 'w.saved': ['Saved', '저장됨'],
    'w.enter': ['Enter {0}', '{0}을(를) 입력하세요'], 'w.fallbackErr': ['Fallback expression error: {0}', 'fallback 식 오류: {0}'],
    'w.noItems': ['No entries — use Type it in', '항목이 없습니다 — Type it in을 쓰세요'], 'w.pickOne': ['Choose one from the list', '목록에서 하나를 고르세요'],
    'w.value': ['a value', '값'],
    'w.storage': ['Storage', '스토리지'], 'w.path': ['Path', '경로'], 'w.fallbackStorage': ['When missing (fallback)', '값이 없을 때 (fallback)'],
    'w.fallbackPh': ['Empty = 0 — expressions allowed', '비우면 0 — 수식으로 쓸 수 있습니다'],
    'w.t.this': ['The entity this is computed for (@s)', '이 값을 계산하는 엔티티 (@s)'], 'w.t.attacker': ['The attacking entity', '공격한 엔티티'],
    'w.t.direct_attacker': ['The entity that hit directly (projectile, …)', '직접 맞힌 엔티티 (투사체 등)'], 'w.t.attacking_player': ['The attacking player', '공격한 플레이어'],
    'w.t.target_entity': ['The target entity', '대상 엔티티'], 'w.t.interacting_entity': ['The interacting entity', '상호작용한 엔티티'],
    'w.holder': ['Score holder', '점수 소유자'], 'w.objective': ['Objective', '목표'], 'w.fallbackScore': ['When there is no score (fallback)', '점수가 없을 때 (fallback)'],
    'w.scoreNote': ['Score holder: a target like this or attacker, or a fake player name (#const …). @s becomes this.', '점수 소유자: this, attacker 같은 대상이나 가짜 플레이어 이름(#const 등). @s는 this로 바뀝니다.'],
    'w.scoreNoteFloat': [' Scores are integers, so in a float provider they only work inside from_int( … ) (wrapped automatically).', ' score는 정수라서 실수 provider에서는 from_int( … ) 안에서만 쓸 수 있습니다 (자동으로 감쌉니다).'],
    'w.holderName': ['score holder name', '점수 소유자 이름'],
    'w.noSelector': ['Selectors (@a …) are not allowed — use a target like this or attacker, or a name', '선택자(@a 등)는 쓸 수 없습니다 — this, attacker 같은 대상이나 이름을 쓰세요'],
    'w.ench.linear': ['Linear — base + per level × (L − 1)', 'Linear — base + 레벨당 증가 × (L − 1)'], 'w.ench.squared': ['Levels squared — L² + added', 'Levels squared — L² + added'],
    'w.ench.number': ['Number — fixed value', 'Number — 고정값'], 'w.ench.json': ['Other (JSON) — clamped, fraction, lookup …', 'Other (JSON) — clamped, fraction, lookup …'],
    'w.ench.base': ['Base (level 1)', 'Base (레벨 1)'], 'w.numberFor': ['{0} must be a number', '{0}에는 숫자를 입력하세요'],
    'w.refNote': ["Uses another provider file's value. Starting with # means a tag.", '다른 provider 파일의 값을 그대로 가져옵니다. #으로 시작하면 태그입니다.'],
    'w.cond.chance': ['Random chance', 'Random chance — 확률'], 'w.cond.pred': ['Predicate — predicate file ID', 'Predicate — predicate 파일 ID'],
    'w.chanceRange': ['Chance is a number between 0 and 1', 'Chance는 0 ~ 1 사이 숫자입니다'],
    'w.jsonKeep': ['Has no text form, so it stays as JSON', '글로 쓸 수 없는 형태라 JSON 그대로 둡니다'],
    'w.syn.mul': ['a * b  (or a(b))', 'a * b  (또는 a(b))'], 'w.syn.weighted': ['weighted_list(weight, value, weight, value, …)', 'weighted_list(가중치, 값, 가중치, 값, …)'],
    'w.syn.conditional': ['conditional(condition, if true, if false)', 'conditional(조건, 참일 때, 거짓일 때)'],
    'w.syn.dispatcher': ['number_dispatcher(condition, value, …, otherwise)', 'number_dispatcher(조건, 값, …, 그 외)'],
    'w.syn.from_int': ['from_int(int expression) — e.g. from_int(Score)', 'from_int(정수 식) — 예: from_int(Score)'],
    'w.syn.from_float': ['from_float(float expression)', 'from_float(실수 식)'], 'w.syn.constant': ['constant(value)', 'constant(값)'],
    'w.notHereKind': ['(not available in a {0} slot{1})', '({0} 자리에서는 쓸 수 없습니다{1})'], 'w.fromIntHint': [' — in an int provider just write it directly', ' — 정수 provider에서는 그냥 쓰면 됩니다'],
    'w.unsavedDot': ['Unsaved changes', '저장되지 않은 변경'], 'w.openSource': ['Open the source file', 'JSON 원본 열기'], 'w.saveTip': ['Save to the file', '파일에 저장'],
    'w.ins.storage': ['Data storage value', '데이터 스토리지 값'], 'w.ins.score': ['Scoreboard score (int)', '스코어보드 점수 (정수)'],
    'w.ins.env': ['Environment attribute (float)', '환경 속성 (실수)'], 'w.ins.ench': ['Enchantment level-based value (float)', '인챈트 레벨 기반 값 (실수)'],
    'w.ins.ref': ['Another provider file', '다른 provider 파일'], 'w.ins.cond': ['Condition (Conditional)', '조건 (Conditional)'],
    'w.undo': ['Undo', '되돌리기'], 'w.redo': ['Redo', '다시 실행'],
    'w.command': ['Command', '명령어'], 'w.provSlot': ['‹ expression below ›', '‹ 아래 수식 ›'],
    'w.scaleTip': ['Multiplied into the result, then rounded down (float only). A number or $(macro)', '결과에 곱한 뒤 내림합니다 (float만). 숫자 또는 $(매크로)'],
    'w.resize': ['Drag to resize', '드래그해서 크기 조절'], 'w.copy': ['Copy', '복사'], 'w.lineOf': ['{0} line {1}', '{0} {1}번째 줄'],

    // ── extension host ──
    'x.openCalc': ['Open {0} calculator', '{0} 계산기 열기'],
    'x.statusTip': ['Click or **Ctrl+Alt+Click** → open the calculator', '클릭 또는 **Ctrl+Alt+Click** → 계산기 열기'],
    'x.statusTipPlain': ['Click or Ctrl+Alt+Click → open the calculator', '클릭 또는 Ctrl+Alt+Click → 계산기 열기'],
    'x.computeErr': ['compute error: {0}', 'compute 오류: {0}'], 'x.computeCmdErr': ['compute command error: {0}', 'compute 명령어 오류: {0}'],
    'x.runWhere': ['Run this in a context_float_provider / context_int_provider JSON file, or on a compute line of an mcfunction file.', 'context_float_provider / context_int_provider JSON 파일이나, mcfunction의 compute 명령어 줄에서 실행하세요.'],
    'x.hoverOpen': ['*Ctrl+Alt+Click* / *Ctrl+Click* → open the calculator', '*Ctrl+Alt+Click* / *Ctrl+Click* → 계산기 열기'],
    'x.macroZero': ['   (macros count as 0)', '   (매크로 값은 0으로 계산)'], 'x.calculator': ['calculator', '계산기'],
    'x.cantReadCompute': ['⚠ Cannot read the compute command', '⚠ compute 명령어를 읽을 수 없습니다'],
    'x.previewOpen': ['Ctrl+Alt+Click → open the calculator', 'Ctrl+Alt+Click → 계산기 열기'],
    'x.jsonSyntax': ['⚠ JSON syntax error — cannot open the calculator', '⚠ JSON 구문 오류 — 계산기를 열 수 없습니다'],
    'x.openFolder': ['Open a folder (datapack) first.', '먼저 폴더(데이터팩)를 여세요.'],
    'x.kindFloat': ['float', '실수 (float)'], 'x.kindInt': ['int', '정수 (int)'],
    'x.newKind': ['New Context Provider — kind', '새 Context Provider — 종류'], 'x.newId': ['New Context Provider — resource location', '새 Context Provider — 리소스 위치'],
    'x.newPrompt': ['namespace:path (e.g. mypack:damage/curve)', 'namespace:path 형식 (예: mypack:damage/curve)'],
    'x.newInvalid': ['Only lowercase letters, digits, _ . - / (namespace:path)', '소문자, 숫자, _ . - / 만 사용할 수 있습니다 (namespace:path)'],
    'x.exists': ['{0} already exists.', '{0} 는 이미 존재합니다.'],
    'x.badCmdUri': ['Invalid compute command address', '잘못된 compute 명령어 주소입니다'],
    'x.jsonFileErr': ['The JSON file has a syntax error — open the source and fix it', 'JSON 파일에 구문 오류가 있습니다 — 원본을 열어 고쳐 주세요'],
    'x.noComputeOnLine': ['No compute command found on line {0}', '{0}번째 줄에서 compute 명령어를 찾지 못했습니다'],
    'x.refNotFound': ["'{0}' {1} provider file was not found in the workspace.", "'{0}' {1} provider 파일을 워크스페이스에서 찾지 못했습니다."],
    'x.copied': ['$(check) Copied to the clipboard', '$(check) 클립보드에 복사했습니다'],
    'x.cantSave': ['The expression has an error and cannot be saved — fix it and save again', '식에 오류가 있어 저장할 수 없습니다 — 오류를 고친 뒤 다시 저장하세요'],
    'x.applyJsonFail': ['Could not apply the changes to the JSON file', 'JSON 파일에 변경 사항을 적용하지 못했습니다'], 'x.saveJsonFail': ['Could not save the JSON file', 'JSON 파일을 저장하지 못했습니다'],
    'x.cmdMoved': ['This compute command was not found in the file (the line changed) — close the calculator and open it again', '파일에서 이 compute 명령어를 찾지 못했습니다 (그 줄이 바뀌었습니다) — 계산기를 닫고 다시 여세요'],
    'x.cmdLost': ['This compute command was removed or can no longer be read. Fix it in the text editor to continue.', 'compute 명령어가 삭제되었거나 읽을 수 없는 상태입니다. 텍스트 편집기에서 고치면 계속 편집할 수 있습니다.'],
    'x.cmdGone': ['The compute command could not be saved because it is no longer in the file.', 'compute 명령어가 파일에 더 이상 없어 저장할 수 없습니다.'],
    'x.orphan': ['After VS Code was restarted, the compute command of these unsaved changes could not be found for sure, so they are not linked to the file. Copy what you need from below.', 'VS Code를 다시 시작한 뒤 이 저장되지 않은 내용의 compute 명령어를 확실히 찾지 못해 파일과 연결하지 않았습니다. 필요한 내용은 아래에서 복사하세요.'],
    'x.cmdUnreadable': ['Could not read the compute command', 'compute 명령어를 읽지 못했습니다'],
    'x.applyFnFail': ['Could not apply the changes to the mcfunction file', 'mcfunction 파일에 변경 사항을 적용하지 못했습니다'], 'x.saveFnFail': ['Could not save the mcfunction file', 'mcfunction 파일을 저장하지 못했습니다'],
    'x.save': ['Save', '저장'], "x.dontSave": ["Don't Save", '저장 안 함'],
    'x.askSave': ['Save the changes to the calculator "{0}"?', '계산기 "{0}"의 변경 내용을 저장할까요?'],
    'x.lostDetail': ['Your changes will be lost if you do not save them.', '저장하지 않으면 변경 내용이 사라집니다.'],
    'x.cantSaveClosed': ['The expression had an error, so the changes were not saved.', '식에 오류가 있어 변경 내용을 저장하지 못했습니다.'],
    'x.treeTip': ['Click: open the JSON · 🧮 button: open the calculator\n\nIn the JSON, **Ctrl+Alt+Click** → calculator', '클릭: JSON 열기 · 🧮 버튼: 계산기 열기\n\nJSON 안에서 **Ctrl+Alt+Click** → 계산기'],
  };

  let lang = 'en';
  /** setting: 'auto' | 'en' | 'ko'; ui: VS Code's display language (vscode.env.language) */
  function resolve(setting, ui) {
    if (setting === 'en' || setting === 'ko') return setting;
    return /^ko\b/i.test(ui || '') ? 'ko' : 'en';
  }
  function setLang(l) { lang = l === 'ko' ? 'ko' : 'en'; }
  function getLang() { return lang; }
  function has(key) { return Object.prototype.hasOwnProperty.call(D, key); }
  function t(key, ...args) {
    const e = D[key];
    let s = e ? (lang === 'ko' ? e[1] : e[0]) : key;
    args.forEach((a, i) => { s = s.split(`{${i}}`).join(String(a)); });
    return s;
  }
  return { t, has, setLang, getLang, resolve };
});
