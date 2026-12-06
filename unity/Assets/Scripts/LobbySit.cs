using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// 🪑 로비 벤치·소파에 앉기 (2026-12-06)
///  - 내 캐릭터가 자리 앞에서 0.6초 멈춰 있으면 자리로 쏙 들어가 앉는다. 방향키를 누르면 일어나 자리 앞으로.
///  - 다른 사람도 그 자리 위치에 있으면 앉은 자세로 보인다 (위치만으로 판정 → 서버 변경 없음).
///  - 앉은 자세: 몸을 엉덩이 높이만큼 올리고, 다리·신발을 엉덩이 기준으로 앞으로 90도 접는다.
/// </summary>
public partial class CraneGame
{
    class LbSeat { public Vector3 p, front; public Quaternion face; public float top; }
    readonly List<LbSeat> lbSeats = new List<LbSeat>();
    int lbMeSeat = -1; float lbMeIdleT;
    readonly Dictionary<Transform, (Vector3 pos, Quaternion rot)> lbSitOrig = new Dictionary<Transform, (Vector3, Quaternion)>();
    readonly Dictionary<string, List<Transform>> lbSitParts = new Dictionary<string, List<Transform>>();
    const float HIP_Y = 0.18f;

    void AddSeat(Transform t, float lx, float lz, float frontZ, float top)
    {
        lbSeats.Add(new LbSeat { p = t.TransformPoint(new Vector3(lx, 0, lz)), front = t.TransformPoint(new Vector3(lx, 0, frontZ)), face = t.rotation, top = top });
    }

    LbSeat SeatAt(Vector3 pos, float r)
    {
        foreach (var s in lbSeats) { var d = s.p - pos; d.y = 0; if (d.sqrMagnitude < r * r) return s; }
        return null;
    }

    /// 내 캐릭터: 멈추면 앉기 / 움직이면 일어나기 (이동 처리보다 먼저 부름)
    void LbMeSit(LbAvatar av, bool moving, float dt)
    {
        if (lbMeSeat >= 0 && lbMeSeat < lbSeats.Count)
        {
            if (!moving) return;
            av.root.position = lbSeats[lbMeSeat].front; av.target = av.root.position;
            lbMeSeat = -1; lbMeIdleT = 0f;
            EmitMe(av, true);
            return;
        }
        lbMeSeat = -1;
        if (moving) { lbMeIdleT = 0f; return; }
        lbMeIdleT += dt;
        if (lbMeIdleT < 0.6f) return;
        lbMeIdleT = -999f; // 한 번 확인하면 다시 움직일 때까지 안 봄
        var pos = av.root.position;
        for (int i = 0; i < lbSeats.Count; i++)
        {
            var s = lbSeats[i];
            var d = s.front - pos; d.y = 0;
            if (d.magnitude > 0.6f) continue;
            bool taken = false;
            foreach (var o in lbAvatars.Values) if (o != av && o.root) { var e = o.root.position - s.p; e.y = 0; if (e.sqrMagnitude < 0.04f) { taken = true; break; } }
            if (taken) continue;
            lbMeSeat = i;
            av.root.position = s.p; av.target = s.p; av.root.rotation = s.face;
            EmitMe(av, true);
            return;
        }
    }

    /// 모든 아바타: 자리 위면 앉은 자세, 아니면 원래대로 (몸 위치를 정한 뒤 부름)
    void LbSitApply(LbAvatar av)
    {
        if (!av.body || !av.root) return;
        var seat = SeatAt(av.root.position, 0.14f);
        lbSitParts.TryGetValue(av.name, out var parts);
        if (seat == null)
        {
            if (parts != null)
            {
                foreach (var c in parts) if (c && lbSitOrig.TryGetValue(c, out var o)) { c.localPosition = o.pos; c.localRotation = o.rot; lbSitOrig.Remove(c); }
                lbSitParts.Remove(av.name);
            }
            return;
        }
        av.root.rotation = seat.face;
        av.body.localPosition = new Vector3(0, seat.top - HIP_Y, 0);
        // 몸을 새로 만들었으면(옷 갈아입기) 다리 목록을 다시 잡는다
        if (parts == null || parts.Count == 0 || parts.Exists(c => !c))
        {
            parts = new List<Transform>();
            for (int i = 0; i < av.body.childCount; i++)
            {
                var c = av.body.GetChild(i);
                if (c.name == "Pet") continue;
                if (c.localPosition.y < HIP_Y + 0.005f && !lbSitOrig.ContainsKey(c))
                {
                    lbSitOrig[c] = (c.localPosition, c.localRotation);
                    var piv = new Vector3(c.localPosition.x, HIP_Y, c.localPosition.z);
                    var q = Quaternion.Euler(-90f, 0, 0);
                    c.localPosition = piv + q * (c.localPosition - piv);
                    c.localRotation = q * c.localRotation;
                    parts.Add(c);
                }
            }
            lbSitParts[av.name] = parts;
        }
    }
}
