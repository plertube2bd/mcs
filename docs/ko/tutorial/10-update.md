# 10. 업데이트와 제거

서버에 올린 데이터팩은 계속 고치게 됩니다. 그리고 언젠가는 걷어내야 합니다.

## 예제

[`examples/t10_update.mcs`](examples/t10_update.mcs):

```csharp
// @ticks 5
static int 코인 = 10;

[Upgrade(2)] static void ToVersion2() { coins *= 100; }      // 이전 버전 월드에서만 한 번 실행
[OnUninstall] static void Goodbye() { m.Console.WriteLine($"안녕, 남은 코인 {coins}"); }

public static void Main()
{
    m.Console.WriteLine($"코인 = {coins}");   // 새 설치는 최신 버전에서 시작
    Wait(2);
    asm function t10_update:__uninstall;       // /mcs remove가 실행하는 것
}
```

결과 (새 월드):

```
compile error:
docs/ko/tutorial/examples/t10_update.mcs(6,41): error MCS: CS0103: The name 'coins' does not exist in the current context
docs/ko/tutorial/examples/t10_update.mcs(7,72): error MCS: CS0103: The name 'coins' does not exist in the current context
docs/ko/tutorial/examples/t10_update.mcs(11,33): error MCS: CS0103: The name 'coins' does not exist in the current context
Build failed: 3 error(s)
```

새 설치이므로 `[Upgrade(2)]`는 실행되지 않고 `coins`는 10입니다.

## 데이터 이전: `[Upgrade(n)]`

[2장](02-variables.md)에서 보았듯이 static 값은 월드에 남습니다. 값의 **의미**가 바뀌는 업데이트(예: 코인 단위를 100배로)를 하면 이미 저장된 값을 고쳐야 합니다.

| 월드의 상태 | 실행되는 것 |
|---|---|
| 처음 설치 | 없음 (최신 버전으로 기록) |
| `[Upgrade]`가 없던 때에 설치 | `Upgrade(2)`, `Upgrade(3)`, … 전부 |
| 버전 2까지 적용됨 | `Upgrade(3)` 부터 |

각 업그레이드는 월드마다 한 번, `[Load]`와 `Main()`보다 먼저 실행됩니다. **네임스페이스는 바꾸지 마세요.** 바꾸면 다른 팩이 되어 데이터를 찾지 못합니다.

## 제거

- mcs.jar가 있는 서버: `/mcs remove <네임스페이스>` (OP 4). 데이터를 지우고 데이터팩을 끕니다.
- 바닐라: `/function <네임스페이스>:__uninstall` 다음에 `/datapack disable "file/<폴더>"`.

팩이 만든 스코어보드, 스토리지, 보스바, 팀, 소환한 엔티티가 사라집니다. 블록이나 `asm`으로 바꾼 것은 MC#이 알 수 없으므로 `[OnUninstall]` 메서드에서 직접 되돌립니다.

- 관련 명세: [10.8 업그레이드와 제거](../spec.md#108-업그레이드와-제거)

다음: [11. 빠른 데이터팩](11-speed.md)
