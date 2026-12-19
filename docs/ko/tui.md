# mctui: 3D 텍스트 모드 디버거

빌드된 MC# 데이터팩을 터미널 속 마인크래프트 같은 세계에서 실행하고 디버깅합니다. Python 3 표준 라이브러리만 씁니다(실행에 .NET이 필요 없습니다. 데이터팩 자체는 먼저 `./mcs`로 빌드해야 합니다).

```sh
./mcs tui out/mypack              # 또는: python3 tools/mctui out/mypack
./mcs tui                         # 데이터팩 없는 빈 서버
./mcs tui out/mypack --runtime    # MC# 런타임 모드(mcs.jar)를 흉내 낸 상태로 시작
```

**시작할 때 세계에는 아무도 없습니다.** `/`(또는 `T`)를 누르고 `/join Steve`를 입력해야 들어갑니다. `/leave`로 나가도 서버(틱, 데이터팩)는 계속 돕니다.

`tools/mcsim.py` 위에 만들어서, 시뮬레이터가 하는 일(스코어보드, 저장소, `execute`, `function`, `schedule`, 선택자, 스크립트 플레이어, `#load` / `#tick`)을 채팅창에서 그대로 쓸 수 있습니다. mctui는 블록(`setblock`, `fill`, `execute if|unless block`), 3D 화면, 입력을 더합니다.

## 세계

완전한 평지입니다(y=-64 기반암, 돌, 흙, y=63 잔디, 스폰 0.5 64 0.5). **바뀐 블록만** 저장합니다: 좌표를 정수 하나로 묶은 키 → 팔레트 번호의 사전 하나이고, 지형과 같아지면 항목을 지웁니다. 아무것도 안 한 프로세스는 약 13MB, 블록 21만 개를 바꾸면 약 20MB가 늘어납니다(`/world info`, F3). 블록 상태와 NBT는 무시합니다(`oak_stairs[facing=north]` → `oak_stairs`). `fill`은 게임처럼 32,768블록까지입니다.

## 키와 마우스

| 입력 | 동작 |
|---|---|
| `W A S D` | 걷기(보는 방향 기준) |
| `Space` / `C` 또는 `Shift` | 점프 · 크리에이티브/관전: 위 / 아래로 날기 (`Shift`는 kitty 프로토콜 터미널에서만, `C`는 어디서나) |
| 마우스 이동 | 시점 회전(창 가장자리에서는 계속 돕니다). 방향키로도 돌릴 수 있음 |
| 좌 / 우클릭 또는 `J` / `K` | 부수기·공격 / 설치·사용 (우클릭은 데이터팩의 `using_item` 발전 과제도 실행) |
| 휠, `1`-`9` | 핫바 칸(`/give`로 채워지는 실제 인벤토리) |
| `F` | 주 손 / 보조 손 바꾸기 |
| `[` `]` · `/block <id>` | 빈 손일 때 설치할 블록 |
| `R` | 달리기 토글 |
| `T`, `/` | 채팅 / 명령줄 (Enter 전송, Tab 자동완성, 위/아래 기록, Esc 닫기) |
| `Esc` | 일시정지(마인크래프트 싱글플레이처럼 틱이 멈춤), 다시 누르면 재개 |
| `F1` `F3` `F4` | HUD 숨김 · 디버그 화면 · 미니맵 |
| `Ctrl+C` | 종료 |

터미널은 키를 뗐다는 신호를 보내지 않으므로, 마지막 입력 후 `--hold`초(기본 0.2) 동안 눌린 것으로 칩니다. 자동 반복은 처음에 지연이 있어서 `--hold 0.6`이 더 부드럽게 걷습니다. **kitty 키보드 프로토콜**을 지원하는 터미널(kitty, WezTerm, foot, Ghostty, 최근 Alacritty)은 자동 감지해서 실제 키 떼기를 받습니다(F3에 `kitty keyboard: yes`). 마우스는 SGR any-motion 방식입니다. `--no-mouse`, `--no-kitty`, `--no-color`로 끌 수 있습니다.

## 명령어

`/help`로 목록을 봅니다. 내장: `/join` `/leave` `/tick rate|freeze|unfreeze|step|query`(기본 20tps) `/module` `/world info|reset` `/fov` `/distance` `/sensitivity` `/debug` `/runtime` `/stop`. 나머지는 플레이어로서 시뮬레이터에 전달됩니다: `/setblock` `/fill` `/summon` `/tp` `/give` `/gamemode` `/scoreboard` `/data` `/execute` `/function` `/schedule` `/tellraw`… 시뮬레이터가 모르는 바닐라 명령은 `mcsim.py`처럼 `> 명령`으로 기록만 하고, 없는 명령은 오류입니다.

## 런타임 모드 흉내

`/runtime on`(또는 `--runtime`)은 `mcs.jar`를 설치한 것처럼 동작합니다. 데이터팩의 `mcs fast / sudo / actor / probe` 줄이 동작하고, `#load`가 다시 실행됩니다(실제 서버는 재시작이 필요). `/runtime off`로 제거합니다. 켜져 있는 동안:

| 명령 | |
|---|---|
| `/mcs vars [필터]` · `get` · `set <holder> <objective> <값>` | 점수 보기·바꾸기, 저장소 목록 |
| `/mcs watch <holder> <objective>` · `unwatch` | 감시 값이 오른쪽 위에 표시되고 변경이 기록됨 |
| `/mcs trace on|off` | 함수 호출 트리를 채팅에 출력 |
| `/mcs profile start|stop|report` | 함수별 호출 수와 시간 |
| `/<네임스페이스>:<함수>` | 함수 바로가기 |

흉내 내지 않는 것: `/mcsi` 인터프리터, 네이티브(jit) 실행.

## 모듈

모든 기능이 모듈입니다(`tools/mctui/modules/*.py`): `core_commands chat movement interact view3d hud pause runtime_mod minimap`. `--modules a,b`로 고르고, `--without minimap`, `--with example_hello`, `--module-dir DIR`(또는 `MCTUI_MODULES`)로 폴더를 더하며, 실행 중에도 끼우고 뺄 수 있습니다:

```
/module list
/module load example_hello
/module unload minimap
/module reload mymod
```

모듈은 `setup(api)`가 있는 파일 하나입니다. 등록한 것은 unload 때 모두 사라집니다. `modules/example_hello.py` 참고:

```python
def setup(api):
    api.command('hello', lambda g, args, raw: 'Hello!')        # /hello
    api.bind('g', lambda g, key: g.log('G pressed'))            # 키 바인딩
    api.on('block', lambda g, ev: g.log(f'block changed {ev}')) # 이벤트: key mouse join leave block chat resize
    api.tick(lambda g: None, every=20)                          # 틱 훅
    api.layer(70, lambda g, frame: frame.put(0, 5, 'hi'))       # 그리기 (view3d = 0, hud = 50, chat = 60)
    api.sim_command('boom', lambda cmd, ctx: 1)                 # 데이터팩 함수에서도 쓰는 명령
```

## 헤드리스 모드 (테스트, CI)

```sh
python3 tools/mctui out/mypack --headless --size 100x30 --script "/join A; /fill 3 64 3 6 66 6 stone; tick 20; frame; log 5"
```

스크립트 항목(`;` 또는 줄바꿈으로 구분): `/명령`, `chat 글`, `key 이름 [up]`, `type 글`, `enter`, `mouse move X Y`, `mouse press left [X Y]`, `mouse wheel up`, `tick N`, `frame`, `log [N]`, `pos`, `block X Y Z`, `echo 글`. 시간은 가상이라 결과가 항상 같습니다. `python3 tests/mctui_test.py`가 단위 테스트를 돌립니다.

## 한계

1인칭 시점만 있고(F5 없음), 플레이어 외에는 엔티티 이동·물리가 없으며(`mcsim.py`와 같음), 블록 상태와 소리도 없습니다. 터미널 칸마다 광선 하나를 쏘므로 창이 클수록 프레임 비용이 늘어납니다(160x50에서 빈 세계 약 8ms, 큰 건축물 약 25ms).
