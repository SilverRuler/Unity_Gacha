using System.Collections.Generic;
using UnityEngine;
using static GachaConfig;

/// <summary>
/// 🪝 12-07 밀판(#14) 끼임 방지 — 버그 제보: 캡슐이 밀대 위/다른 캡슐 위에 올라탄 채 밀대와 뒷벽 사이에 끼면
///   물리가 계속 싸우느라 화면이 수십 초 멈춤 → 하트비트가 끊겨 턴 잠금 만료 → 결과 저장 실패·남은 기회 날아감.
///  - 덱 위 캡슐이 밀대 위에 올라타 있거나(높이) 다른 캡슐 위에 얹혀 있는 상태가 1.5초 이어지면
///    덱 앞쪽 빈자리로 옮겨 놓는다 (집게가 잡고 있는 동안은 건드리지 않음).
/// </summary>
public partial class CraneGame
{
    const float UNSTICK_SEC = 2.4f;
    // 밀대 뒤 경사판(삼각대) — 앞 끝 yLow(0.58)가 밀대 윗면(0.625) 아래로 매끈하게 파고들어 끼임/폭발 틈새 제거
    const float PR_Z_BACK = -1.86f, PR_Z_FRONT = -1.08f, PR_Y_LOW = 0.58f, PR_Y_HIGH = 0.85f;
    const float RAMP_MAX_V = 0.38f, RAMP_MAX_W = 2.4f;
    [System.NonSerialized] public bool simNoRampDamp; // 에디터 비교 테스트용

    /// 12-08 경사판·밀대 위에서는 캡슐 속도와 반발력을 부드럽게 제한 → 천천히 공 굴러가듯이 앞으로 흘러내림
    void PusherRampDamp()
    {
        if (!IsPusher || simNoRampDamp) return;
        foreach (var p in prizes.Values)
        {
            if (!p.rb || p.rb.isKinematic || wonSet.Contains(p.id)) continue;
            var pp = R(p.rb.position);
            if (ClawHoldPhases.Contains(phase) && headRb && (p.rb.position - headRb.position).magnitude < 0.55f) continue; // 집게에 잡힌 캡슐은 제외
            if (pp.x > PUSHER_BARRICADE_X || pp.z > PUSHER_DECK_FRONT_Z || pp.y < PUSHER_DECK_Y + PUSHER_CAPSULE_RADIUS + 0.03f) continue;
            var v = p.rb.linearVelocity;
            var hv = new Vector3(v.x, 0f, v.z);
            if (hv.magnitude > RAMP_MAX_V) hv = hv.normalized * RAMP_MAX_V;
            float vy = Mathf.Clamp(v.y, -1.6f, 0.30f); // 위로 튀어오름/폭발 억제
            p.rb.linearVelocity = new Vector3(hv.x, vy, hv.z);
            if (p.rb.angularVelocity.magnitude > RAMP_MAX_W) p.rb.angularVelocity = p.rb.angularVelocity.normalized * RAMP_MAX_W;
        }
    }
    readonly Dictionary<string, float> pusherStuckT = new Dictionary<string, float>();
    static readonly HashSet<string> ClawHoldPhases = new HashSet<string> { "descending", "closing", "lifting", "carrying" };

    void PusherUnstick(float dt)
    {
        if (!IsPusher || ClawHoldPhases.Contains(phase)) { pusherStuckT.Clear(); return; }
        float restY = PUSHER_DECK_Y + PUSHER_CAPSULE_RADIUS;           // 덱 위에 누운 캡슐 중심 높이 ≈ 0.525
        foreach (var p in prizes.Values)
        {
            if (!p.rb || p.rb.isKinematic || wonSet.Contains(p.id)) continue;
            var pp = R(p.rb.position);
            bool onDeckSide = pp.x < PUSHER_BARRICADE_X;
            bool raised = onDeckSide && pp.z < -1.32f && pp.y > restY + 0.26f;             // 뒷벽·삼각대 깊숙이 실제로 낀 경우만 복구
            float t = raised ? (pusherStuckT.TryGetValue(p.id, out var v) ? v : 0f) + dt : 0f;
            pusherStuckT[p.id] = t;
            if (t < UNSTICK_SEC) continue;
            pusherStuckT[p.id] = 0f;
            if (!FindFreeDeckSpot(p, out var spot)) continue;
            p.rb.linearVelocity = Vector3.zero; p.rb.angularVelocity = Vector3.zero;
            var w = R(spot);
            p.rb.position = w; p.rb.transform.position = w;
            p.rb.WakeUp();
#if UNITY_EDITOR
            Debug.Log($"[UNSTICK] {p.id} {pp} -> {spot}");
#endif
        }
    }

    /// 덱 앞쪽(밀대 앞 ~ 덱 끝) 격자에서 다른 캡슐과 겹치지 않는 자리 (Rapier 좌표)
    bool FindFreeDeckSpot(Prize self, out Vector3 spot)
    {
        float y = PUSHER_DECK_Y + PUSHER_CAPSULE_RADIUS + 0.06f;
        float best = -1f; spot = default;
        // 밀대가 가장 앞으로 나왔을 때의 앞면(≈ -0.51) 보다 앞 ~ 덱 앞끝 조금 안쪽까지, 촘촘한 격자에서 가장 한적한 자리
        for (float x = -1.52f; x <= PUSHER_BARRICADE_X - 0.28f; x += 0.14f)
            for (float z = PUSHER_SLIDER_Z_FRONT + PUSHER_SLIDER_DEPTH / 2f + 0.14f; z <= PUSHER_DECK_FRONT_Z - 0.28f; z += 0.14f)
            {
                float nearest = 99f;
                foreach (var o in prizes.Values)
                {
                    if (o == self || !o.rb || wonSet.Contains(o.id)) continue;
                    var op = R(o.rb.position);
                    nearest = Mathf.Min(nearest, new Vector2(op.x - x, op.z - z).magnitude);
                }
                if (nearest > best) { best = nearest; spot = new Vector3(x, y, z); }
            }
        return best >= 0.12f; // 완전히 빈자리가 없으면 그중 가장 한적한 곳 (살짝 위에서 내려놓으면 물리가 벌려 줌)
    }
}
