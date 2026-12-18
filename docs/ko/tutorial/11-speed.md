# 11. 빠른 데이터팩

데이터팩의 비용은 **실행되는 명령 수**입니다. 서버는 한 틱(50ms)을 넘기면 느려집니다.

## 예제

[`examples/t11_speed.mcs`](examples/t11_speed.mcs):

```csharp
static int[] table = new int[8];
static int total;

public static void Main()
{
    for (int i = 0; i < 8; i++) table[i] = i * i;   // 실행 중 인덱스: 탐색 트리
    합계 = table[7];                               // 상수 인덱스: 명령 하나
    for (int i = 0; i < 8; i++)
    {
        int v = table[i];                           // 한 번 읽고 두 번 쓴다
        if (v % 2 == 0) total += v;
        else total -= v;
    }
    m.Console.WriteLine($"합계 = {total}");
}
```

결과:

```
compile error:
docs/ko/tutorial/examples/t11_speed.mcs(8,5): error MCS: CS0103: The name '합계' does not exist in the current context
Build failed: 1 error(s)
```

## 무엇이 비싼가

| 코드 | 비용 |
|---|---|
| `a + b`, `a += 1` | 명령 1~2개 |
| `table[7]` (상수 인덱스) | 명령 1개 |
| `table[i]` (실행 중 인덱스) | 탐색 함수 트리. 길이가 두 배면 몇 개씩 늘어남 |
| `/`, `%` | 명령 하나 (C# 나눗셈은 26.3+는 `compute` 하나, 그 전에는 부호 보정 명령 여러 개) |
| 재귀 호출 | 변수 저장·복원 (storage 접근) |
| `NString`, `NArray` | storage 접근. 인덱스가 실행 중 값이면 매크로 |
| `foreach` 엔티티, 셀렉터 | 엔티티 수만큼 반복 |

## 실천

1. **같은 원소는 한 번만 읽어** 지역 변수에 둡니다.
2. 큰 계산은 `Wait(1)`로 **여러 틱에 나눕니다**.
3. `[Tick]`에서는 `if (ticks % 20 != 0) return;`처럼 **필요할 때만** 합니다.
4. 자주 도는 코드에서는 기본 내림 나눗셈을 그대로 씁니다. C# 나눗셈(`#/`, `[CSharpDivision]`)은 더 비쌉니다.
5. 값이 정해져 있으면 `[Inline]`과 `Unroll`로 컴파일 타임에 계산합니다 ([7장](07-compile-time.md)).
6. 서버에 설치할 수 있다면 [mcs.jar](../runtime.md)가 계산 전용 함수를 Java로 실행합니다.

## 컴파일러 최적화

컴파일러는 기본으로 임시 스코어 복사, `if` 플래그, 반복문의 함수 호출을 줄입니다. 계산 결과는 같고 명령 수만 적어집니다. 데이터팩 동작이 이상해서 최적화를 의심할 때는 `-O0`으로 끄고 비교하세요.

```sh
mcs t11_speed.mcs -o out/plain -O0
```

## 재는 법

- 게임: `/debug start` → `/debug stop` 후 보고서, 또는 mcs.jar의 `/mcs profile start <ns>`
- 명령 수 제한: `gamerule maxCommandChainLength` (26.x는 `max_command_sequence_length`). 넘으면 남은 명령이 **조용히 버려집니다**.

다음: [12. 나중에, 시간에 걸쳐, 어떤 장소에서](12-later.md)
