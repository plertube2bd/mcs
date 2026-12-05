# /compute 예시 — 각 줄 위의 "Float/Int 계산기 열기"를 누르거나 Ctrl+Alt+Click 하세요
scoreboard objectives add example.luck dummy
compute default float example:damage_bonus 100
execute as @a store result score @s example.luck run compute entity @s integer {type:"minecraft:add",inputs:[1,{type:"minecraft:score",target:"this",score:"example.luck"}]}

# 매크로 함수: 줄 맨 앞에 $가 있어야 $(…)를 쓸 수 있습니다
$compute default float {type:"minecraft:mul",inputs:[$(base),2]} $(scale)

# 아래 줄은 일부러 틀렸습니다 ($ 없이 매크로 사용) — 빨간 밑줄과 CodeLens 경고가 보여야 합니다