# 카페 VIP고객 판정 예시

[카페 온톨로지와 가상 거래 내역](cafe-model.ttl)에서 한국 시간의 주문시각을 기준으로 같은 달의 결제금액을 회원별로 합산합니다. 각 결제는 한 번만 더합니다. [SWRL 규칙](vip-rule.ttl)은 월구매액이 100,000원 이상인 회원을 VIP고객으로 분류합니다.

| 기준월 | 결제 내역 | 규칙 입력 | 추론 결과 | VIP고객 |
| --- | --- | --- | --- | --- |
| 2026년 5월 | [판정 근거](2026-05/purchases.json) | [회원별 합계](2026-05/input.ttl) | [분류 결과](2026-05/inferred.ttl) | 김하늘, 한나래 |
| 2026년 6월 | [판정 근거](2026-06/purchases.json) | [회원별 합계](2026-06/input.ttl) | [분류 결과](2026-06/inferred.ttl) | 없음 |

## 직접 검증하기

한 달의 `input.ttl`과 `vip-rule.ttl`을 같은 그래프에 불러오세요. `swrlb:greaterThanOrEqual`을 지원하는 엔진에서 실행하고, 같은 달의 `inferred.ttl`과 결과를 비교하세요. 다음 달은 새 그래프에서 실행해야 이전 판정이 남지 않습니다.

저장소 루트에서 Java 21과 Python 3으로 아래 명령을 실행하면 10만 원 경계값과 월 전환을 자동으로 검사합니다.

```sh
python3 test-vip.py examples/cafe-review
```
