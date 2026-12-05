# 9. 엔티티마다 따로 기다리기

[6장](06-context.md)에서 static 메서드의 `Wait()`는 `@s`를 잃는다고 했습니다. 하지만 **`@s`가 엔티티인 곳에서는 그 엔티티마다 따로 기다립니다.**

| 어디서 | 예 |
|---|---|
| 엔티티 클래스의 인스턴스 메서드 | `boss.Attack(10);` |
| 엔티티를 도는 `foreach` | `foreach (var p in Entities.All<Player>()) { … Wait(20); … }` |
| `Execute.As(…).Run(…)` | `Execute.As(target).Run(() => { Wait(5); … });` |
| `Player` 매개변수가 있는 이벤트 | `[OnJoin] static void Hello(Player p)` |

## 예제: 접속 인사와 쿨타임

[`examples/t09_waiting.mcs`](examples/t09_waiting.mcs):

```csharp
// @do 0 join Steve
// @do 2 join Alex
// @do 4 use Steve carrot_on_a_stick
// @do 6 use Steve carrot_on_a_stick
// @do 30 use Steve carrot_on_a_stick
// @ticks 50
use PlayerLib;

static int joined;

[OnFirstJoin] static void Welcome(Player p)
{
    joined++;
    int number = joined;                       // 이 플레이어의 값으로 유지
    p.SendMessage($"당신의 번호: {number}");
    Wait(10);
    p.SendMessage($"여전히 번호 {number}");
}

[OnRightClick("carrot_on_a_stick")] static void Skill(Player p)
{
    if (p.HasTag("cooldown")) { p.SendMessage("아직 안 됨"); return; }
    p.AddTag("cooldown");
    p.SendMessage("기술 사용!");
    Wait(20);                                  // 이 플레이어만 기다린다
    p.RemoveTag("cooldown");
    p.SendMessage("준비 완료");
}

public static void Main() { }
```

결과 (1.20.5 이상):

```
[t0] * join Steve
[t1] to Steve: 당신의 번호: 1
[t2] * join Alex
[t2] to Alex: 당신의 번호: 2
[t4] * use Steve carrot_on_a_stick
[t4] to Steve: 기술 사용!
[t6] * use Steve carrot_on_a_stick
[t6] to Steve: 아직 안 됨
[t11] to Steve: 여전히 번호 1
[t12] to Alex: 여전히 번호 2
[t24] to Steve: 준비 완료
[t30] * use Steve carrot_on_a_stick
[t30] to Steve: 기술 사용!
[t50] to Steve: 준비 완료
```

읽는 법:

- Alex가 중간에 접속해도 Steve의 `number`는 1로 남습니다. 지역 숫자 변수가 **엔티티별로** 저장되기 때문입니다.
- 6틱의 두 번째 우클릭은 `return`으로 끝납니다. `Wait`에 도달하지 않았으므로 먼저 건 쿨타임은 그대로 진행되어 24틱에 풀립니다.
- 마지막 `Ready`는 30틱에 다시 쓴 기술의 것입니다.

## 규칙

- **호출한 쪽은 기다리지 않습니다.** `boss.Attack(10); Next();`에서 `Next()`는 바로 실행됩니다.
- **남는 것:** `@s`와 `int` / `bool` / `Milli` / `Q16` 지역 변수·매개변수. 문자열, 배열, 다른 엔티티를 담은 변수를 `Wait` 뒤에서 쓰면 컴파일 오류입니다.
- **새 `Wait`가 이전 것을 대신합니다.** 같은 엔티티가 같은 메서드에서 다시 `Wait`에 도달하면 이전 대기는 버려집니다.
- **그 엔티티가 없으면 끝납니다.** 재개할 시각에 죽었거나, 청크가 언로드됐거나, 접속을 끊었으면 나머지는 실행되지 않습니다. 그래서 "반드시 되돌려야 하는 상태"(태그 해제 등)는 `[OnJoin]`이나 `[Tick]`에서도 정리하세요.

위 쿨타임 예제의 플레이어가 20틱 안에 접속을 끊으면 `cooldown` 태그가 남습니다. 다음처럼 보완합니다.

```csharp
[OnJoin] static void Reset(Player p) { p.RemoveTag("cooldown"); }
```

- 관련 명세: [10.5 Wait](../spec.md#105-wait)

다음: [10. 업데이트와 제거](10-update.md)
