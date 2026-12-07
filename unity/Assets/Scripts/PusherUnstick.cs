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
    const float UNSTICK_SEC = 1.5f;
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
            bool raised = onDeckSide && pp.y > restY + 0.2f;             // 밀대 위(≈0.78) 또는 캡슐 위(≈0.77~0.85)에 얹힘 · 비스듬히 선 캡슐(≈0.69)은 제외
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
        for (float x = -1.66f; x <= PUSHER_BARRICADE_X - 0.2f; x += 0.12f)
            for (float z = PUSHER_SLIDER_Z_FRONT + PUSHER_SLIDER_DEPTH / 2f + 0.12f; z <= PUSHER_DECK_FRONT_Z - 0.12f; z += 0.12f)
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
