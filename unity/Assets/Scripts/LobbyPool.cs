using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;

/// <summary>
/// 🎱 로비 당구(포켓볼) 챌린지 (2026-12-08)
///  - JsPoolStart {} → 로비를 숨기고 (멀리 떨어진 x=300) 당구대 위에서 내려다봄. 공 15개 삼각 배치, 큐 10번.
///  - JsPoolPointer "nx|ny|phase" (phase 0 누름 · 1 끌기 · 2 뗌): 누른 채 수구 뒤로 당기면 큐·조준선, 당긴 거리 = 세기, 떼면 샷.
///  - JsPoolExit
///  Emit: pool_state {pocketed, shots, left, moving, aiming} · pool_pot {pocketed, n} · pool_over {pocketed, shots, scratches}
///  물리는 직접 계산(2D 원판 충돌 + 쿠션 + 구멍) — 고정 스텝 1/240 초.
/// </summary>
public partial class CraneGame
{
    static readonly Vector3 PL_O = new Vector3(300f, 0f, 0f);
    const float PL_HX = 1.1f, PL_HZ = 0.55f;          // 플레이 면 반폭 (긴 쪽 = x)
    const float PL_R = 0.03f;                           // 공 반지름
    const float PL_Y = 0.82f;                           // 면 높이
    const float PL_CORNER_R = 0.062f, PL_SIDE_R = 0.056f;
    const int PL_SHOTS = 10;
    const float PL_MAXV = 4.2f;                         // 최대 샷 속도 m/s
    const float PL_PULL = 0.55f;                        // 이만큼 당기면 최대 세기
    static readonly string[] PL_COLORS = { "#f8fafc", "#facc15", "#2563eb", "#dc2626", "#7c3aed", "#f97316", "#16a34a", "#7f1d1d", "#111827", "#fde047", "#60a5fa", "#f87171", "#a78bfa", "#fdba74", "#4ade80", "#b45309" };

    bool plMode, plOver, plMoving, plAiming, plPotThisShot, plScratch;
    Transform plRoot, plCue, plGuide;
    int plShots, plPocketed, plScratches;
    float plEmitT, plIdleT;
    double plStartReal;
    Vector3 plPrevTarget; float plPrevYaw, plPrevPitch, plPrevDist;
    Vector2 plAimDir; float plAimPow;
    class PlBall { public int n; public Vector2 p, v; public bool inPlay = true; public Transform t; public float sink; }
    readonly List<PlBall> plBalls = new List<PlBall>();
    Vector2[] plPockets;

    /// 당구대 모형 (로비 부스·경기장 공용). 긴 쪽 = 로컬 x, 면 높이 0.82
    void BuildPoolTableModel(Transform t, float len, float wid)
    {
        var wood = Std("#5b2a0e", 0.25f, 0.45f);
        var felt = Std("#0f766e", 0f, 0.9f);
        var cush = Std("#115e59", 0f, 0.85f);
        var black = Std("#020617", 0f, 0.95f);
        var brass = Std("#d4a017", 0.85f, 0.3f);
        float rw = 0.09f; // 나무 테두리 폭
        V(t, MeshGen.BoxSingle(len + 0.1f, 0.5f, wid + 0.1f), wood, new Vector3(0, 0.52f, 0), name: "Pool Body");
        V(t, MeshGen.BoxSingle(len, 0.04f, wid), felt, new Vector3(0, 0.8f, 0), name: "Felt");
        foreach (float s in new[] { -1f, 1f })
        {
            V(t, MeshGen.BoxSingle(len + 2f * rw, 0.07f, rw), wood, new Vector3(0, 0.84f, s * (wid / 2f + rw / 2f)), name: "Rail");
            V(t, MeshGen.BoxSingle(rw, 0.07f, wid), wood, new Vector3(s * (len / 2f + rw / 2f), 0.84f, 0), name: "Rail End");
            V(t, MeshGen.BoxSingle(len - 0.16f, 0.035f, 0.025f), cush, new Vector3(0, 0.835f, s * (wid / 2f - 0.012f)), name: "Cushion");
            V(t, MeshGen.BoxSingle(0.025f, 0.035f, wid - 0.14f), cush, new Vector3(s * (len / 2f - 0.012f), 0.835f, 0), name: "Cushion End");
        }
        // 구멍 6개
        foreach (float sx in new[] { -1f, 0f, 1f })
            foreach (float sz in new[] { -1f, 1f })
            {
                float r = sx == 0f ? 0.05f : 0.058f;
                var p = new Vector3(sx * (len / 2f - 0.005f), 0.823f, sz * (wid / 2f - 0.005f));
                V(t, MeshGen.Cylinder(r, r, 0.012f, 20), black, p, name: "Pocket");
                V(t, MeshGen.Torus(r + 0.004f, 0.006f, 6, 20), brass, p + new Vector3(0, 0.004f, 0), Quaternion.Euler(90f, 0, 0), name: "Pocket Rim");
            }
        // 다리
        foreach (float lx in new[] { -1f, 1f })
            foreach (float lz in new[] { -1f, 1f })
                V(t, MeshGen.BoxSingle(0.1f, 0.3f, 0.1f), wood, new Vector3(lx * (len / 2f - 0.08f), 0.15f, lz * (wid / 2f - 0.06f)), name: "Leg");
    }

    public void JsPoolStart(string json)
    {
        if (!lobbyMode) return;
        if (roomMode) JsRoomExit();
        PoolTeardown();
        plMode = true; plOver = false; plMoving = false; plAiming = false;
        plShots = plPocketed = plScratches = 0; plEmitT = 0f; plIdleT = 0f;
        plStartReal = Time.realtimeSinceStartupAsDouble;
        plPrevTarget = lbTargetGoal; plPrevYaw = lbYawGoal; plPrevPitch = lbPitchGoal; plPrevDist = lbDistGoal;
        if (lobbyRoot) lobbyRoot.gameObject.SetActive(false);

        plRoot = new GameObject("Pool Arena").transform;
        plRoot.position = PL_O;
        var r = plRoot;
        V(r, MeshGen.BoxSingle(9f, 0.1f, 7f), Std("#1c1917", 0f, 0.85f), new Vector3(0, -0.05f, 0), name: "Floor");
        V(r, MeshGen.BoxSingle(9f, 4f, 0.2f), Std("#3b0764", 0.1f, 0.8f), new Vector3(0, 2f, 3.4f), name: "Back Wall");
        BuildPoolTableModel(r, PL_HX * 2f, PL_HZ * 2f);
        // 당구장 조명 (긴 램프)
        var key = new GameObject("Pool Key").AddComponent<Light>();
        key.transform.SetParent(r, false); key.type = LightType.Spot; key.spotAngle = 95f; key.range = 4f; key.intensity = 2.4f; key.color = Hex("#fff7e0");
        key.transform.localPosition = new Vector3(0, 1.95f, 0); key.transform.rotation = Quaternion.Euler(90f, 0, 0);
        var fill = new GameObject("Pool Fill").AddComponent<Light>();
        fill.transform.SetParent(r, false); fill.type = LightType.Directional; fill.intensity = 0.55f; fill.transform.rotation = Quaternion.Euler(60f, 30f, 0);

        plPockets = new[]
        {
            new Vector2(-PL_HX, -PL_HZ), new Vector2(0f, -PL_HZ - 0.012f), new Vector2(PL_HX, -PL_HZ),
            new Vector2(-PL_HX, PL_HZ), new Vector2(0f, PL_HZ + 0.012f), new Vector2(PL_HX, PL_HZ),
        };
        // 공: 수구는 헤드 스팟, 15개는 풋 스팟에 삼각형 (8번은 가운데)
        int[] order = { 1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15 };
        var spots = new List<Vector2>();
        float foot = PL_HX / 2f, dx = PL_R * 2f * 0.8661f + 0.0005f;
        for (int row = 0; row < 5; row++)
            for (int k = 0; k <= row; k++)
                spots.Add(new Vector2(foot + row * dx, (k - row / 2f) * (PL_R * 2f + 0.0005f)));
        PlAddBall(0, new Vector2(-PL_HX / 2f, 0f));
        for (int i = 0; i < 15; i++) PlAddBall(order[i], spots[i]);

        // 큐 + 조준선
        plCue = new GameObject("Cue").transform; plCue.SetParent(r, false);
        V(plCue, MeshGen.Cylinder(0.007f, 0.012f, 1.2f, 10), Std("#d6a35c", 0.2f, 0.5f), new Vector3(0, 0, -0.62f), Quaternion.Euler(90f, 0, 0), name: "Cue Stick");
        V(plCue, MeshGen.Cylinder(0.0072f, 0.0072f, 0.02f, 10), Std("#1d4ed8", 0f, 0.6f), new Vector3(0, 0, -0.03f), Quaternion.Euler(90f, 0, 0), name: "Cue Tip");
        plCue.gameObject.SetActive(false);
        plGuide = V(r, MeshGen.BoxSingle(0.006f, 0.002f, 1f), Std("#ffffff", 0f, 0.3f, "#ffffff", 1.2f), Vector3.zero, name: "Guide").transform;
        plGuide.gameObject.SetActive(false);

        // 카메라: 테이블을 거의 위에서. 세로 화면이면 긴 쪽이 세로로 보이게
        bool portrait = (float)Screen.width / Mathf.Max(1, Screen.height) < 1f;
        lbTarget = lbTargetGoal = PL_O + new Vector3(0, PL_Y, 0);
        lbYaw = lbYawGoal = portrait ? 90f : 0f;
        lbPitch = lbPitchGoal = 72f;
        lbDist = lbDistGoal = portrait ? 3.6f : 2.35f;
        lbFocusKey = null; lbFollow = false;
        PlEmit();
    }

    void PlAddBall(int n, Vector2 p)
    {
        // 플레이어가 쓰는 수구(0번)만 흰색(#f8fafc), 1~15번 표적 공은 전부 고유 색상으로 칠해 혼동 방지
        var baseCol = n == 0 ? "#f8fafc" : PL_COLORS[n];
        var t = V(plRoot, MeshGen.Sphere(PL_R, 16, 12), Std(baseCol, 0.1f, 0.25f), new Vector3(p.x, PL_Y + PL_R, p.y), name: "Ball " + n).transform;
        if (n >= 9) V(t, MeshGen.Sphere(PL_R * 1.006f, 16, 10), Std("#1e293b", 0.1f, 0.35f), Vector3.zero, scale: new Vector3(0.28f, 1f, 1f), name: "Stripe");
        if (n == 8) V(t, MeshGen.Sphere(PL_R * 0.42f, 10, 8), Std("#facc15", 0f, 0.4f), new Vector3(0, PL_R * 0.72f, 0), name: "Eight Dot");
        plBalls.Add(new PlBall { n = n, p = p, t = t });
    }

    PlBall PlCueBall => plBalls.Count > 0 ? plBalls[0] : null;

    /// 화면 좌표 → 테이블 면 위 점 (로컬 2D)
    bool PlScreenToTable(float nx, float ny, out Vector2 q)
    {
        q = Vector2.zero;
        if (!cam) return false;
        var ray = cam.ScreenPointToRay(new Vector3(nx * Screen.width, (1f - ny) * Screen.height, 0f));
        var plane = new Plane(Vector3.up, PL_O + new Vector3(0, PL_Y + PL_R, 0));
        if (!plane.Raycast(ray, out float d)) return false;
        var w = ray.GetPoint(d) - PL_O;
        q = new Vector2(w.x, w.z);
        return true;
    }

    public void JsPoolPointer(string s)
    {
        if (!plMode || plOver || plMoving || plShots >= PL_SHOTS) return;
        var p = (s ?? "").Split('|');
        if (p.Length < 3) return;
        float G(int i) => float.TryParse(p[i], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : 0f;
        int phase = (int)G(2);
        var cb = PlCueBall; if (cb == null || !cb.inPlay) return;
        if (!PlScreenToTable(G(0), G(1), out var q)) return;
        var back = q - cb.p; // 수구에서 손가락 쪽 = 큐가 놓이는 쪽
        float pull = back.magnitude;
        if (phase == 0) plAiming = true;
        if (!plAiming) return;
        if (pull > 0.001f) plAimDir = -back / pull;
        plAimPow = Mathf.Clamp01((pull - 0.04f) / (PL_PULL - 0.04f));
        if (phase == 2)
        {
            plAiming = false;
            if (pull >= 0.06f && plAimPow > 0.01f) PlShoot(plAimDir, plAimPow);
            plCue.gameObject.SetActive(false); plGuide.gameObject.SetActive(false);
            PlEmit();
            return;
        }
        PlDrawAim();
    }

    void PlDrawAim()
    {
        var cb = PlCueBall; if (cb == null) return;
        var d3 = new Vector3(plAimDir.x, 0, plAimDir.y);
        float back = 0.04f + plAimPow * 0.22f;
        plCue.gameObject.SetActive(true);
        plCue.localPosition = new Vector3(cb.p.x, PL_Y + PL_R + 0.012f, cb.p.y) - d3 * back;
        plCue.localRotation = Quaternion.LookRotation(d3, Vector3.up) * Quaternion.Euler(4f, 0, 0);
        // 조준선: 처음 닿는 곳(공 또는 쿠션)까지만
        float len = PlRayLen(cb.p, plAimDir);
        plGuide.gameObject.SetActive(true);
        plGuide.localScale = new Vector3(1f, 1f, len);
        plGuide.localPosition = new Vector3(cb.p.x, PL_Y + 0.003f, cb.p.y) + d3 * (len / 2f);
        plGuide.localRotation = Quaternion.LookRotation(d3, Vector3.up);
        if (Time.frameCount % 6 == 0) PlEmit();
    }

    float PlRayLen(Vector2 o, Vector2 d)
    {
        float best = 3f;
        for (int i = 1; i < plBalls.Count; i++)
        {
            var b = plBalls[i]; if (!b.inPlay) continue;
            var m = b.p - o; float t = Vector2.Dot(m, d); if (t <= 0f) continue;
            float h2 = m.sqrMagnitude - t * t, R2 = 4f * PL_R * PL_R;
            if (h2 > R2) continue;
            best = Mathf.Min(best, t - Mathf.Sqrt(R2 - h2));
        }
        float tx = d.x > 0 ? (PL_HX - PL_R - o.x) / d.x : d.x < 0 ? (-PL_HX + PL_R - o.x) / d.x : 9f;
        float tz = d.y > 0 ? (PL_HZ - PL_R - o.y) / d.y : d.y < 0 ? (-PL_HZ + PL_R - o.y) / d.y : 9f;
        return Mathf.Clamp(Mathf.Min(best, tx, tz), 0.02f, 3f);
    }

    void PlShoot(Vector2 dir, float pow)
    {
        var cb = PlCueBall;
        cb.v = dir * (0.25f + pow * (PL_MAXV - 0.25f));
        plShots++; plMoving = true; plPotThisShot = false; plScratch = false; plIdleT = 0f;
    }

    public void JsPoolExit()
    {
        if (!plMode) return;
        PoolTeardown();
        if (lobbyRoot) lobbyRoot.gameObject.SetActive(true);
        lbTargetGoal = plPrevTarget; lbYawGoal = plPrevYaw; lbPitchGoal = plPrevPitch; lbDistGoal = plPrevDist;
        lbTarget = lbTargetGoal; lbYaw = lbYawGoal; lbPitch = lbPitchGoal; lbDist = lbDistGoal;
    }

    void PoolTeardown()
    {
        plBalls.Clear();
        if (plRoot) Destroy(plRoot.gameObject);
        plRoot = null; plMode = false; plAiming = false;
    }

    void PlEmit()
    {
        Emit("pool_state", new JObject
        {
            ["pocketed"] = plPocketed, ["shots"] = plShots, ["left"] = PL_SHOTS - plShots,
            ["moving"] = plMoving, ["aiming"] = plAiming, ["power"] = Mathf.Round(plAimPow * 100f), ["scratches"] = plScratches,
        });
    }

    bool PlNearPocket(Vector2 p, out int pi)
    {
        pi = -1;
        for (int i = 0; i < plPockets.Length; i++)
        {
            float r = i == 1 || i == 4 ? PL_SIDE_R : PL_CORNER_R;
            if ((p - plPockets[i]).sqrMagnitude < r * r) { pi = i; return true; }
        }
        return false;
    }

    /// 구멍 입구 근처면 쿠션 대신 구멍으로 빠지게
    bool PlInMouth(Vector2 p)
    {
        bool cornerX = Mathf.Abs(p.x) > PL_HX - 0.075f, cornerZ = Mathf.Abs(p.y) > PL_HZ - 0.075f;
        if (cornerX && cornerZ) return true;
        return Mathf.Abs(p.x) < 0.058f && Mathf.Abs(p.y) > PL_HZ - 0.05f;
    }

    void PlStep(float h)
    {
        int n = plBalls.Count;
        for (int i = 0; i < n; i++)
        {
            var b = plBalls[i]; if (!b.inPlay) continue;
            float sp = b.v.magnitude;
            if (sp > 0f)
            {
                // 구름 마찰 + 약한 공기 저항
                float dec = (0.32f + 0.16f * sp) * h;
                b.v = sp <= dec ? Vector2.zero : b.v * ((sp - dec) / sp);
                b.p += b.v * h;
            }
            // 구멍
            if (PlNearPocket(b.p, out _) || Mathf.Abs(b.p.x) > PL_HX + 0.04f || Mathf.Abs(b.p.y) > PL_HZ + 0.04f) { PlPot(b); continue; }
            if (PlInMouth(b.p)) continue;
            // 쿠션
            const float E = 0.78f;
            if (b.p.x > PL_HX - PL_R) { b.p.x = PL_HX - PL_R; if (b.v.x > 0) { b.v.x = -b.v.x * E; b.v.y *= 0.95f; } }
            if (b.p.x < -PL_HX + PL_R) { b.p.x = -PL_HX + PL_R; if (b.v.x < 0) { b.v.x = -b.v.x * E; b.v.y *= 0.95f; } }
            if (b.p.y > PL_HZ - PL_R) { b.p.y = PL_HZ - PL_R; if (b.v.y > 0) { b.v.y = -b.v.y * E; b.v.x *= 0.95f; } }
            if (b.p.y < -PL_HZ + PL_R) { b.p.y = -PL_HZ + PL_R; if (b.v.y < 0) { b.v.y = -b.v.y * E; b.v.x *= 0.95f; } }
        }
        // 공끼리 (같은 질량 탄성 충돌)
        float D = PL_R * 2f;
        for (int i = 0; i < n; i++)
        {
            var a = plBalls[i]; if (!a.inPlay) continue;
            for (int j = i + 1; j < n; j++)
            {
                var c = plBalls[j]; if (!c.inPlay) continue;
                var d = c.p - a.p; float dd = d.sqrMagnitude;
                if (dd >= D * D || dd < 1e-10f) continue;
                float dist = Mathf.Sqrt(dd); var nrm = d / dist;
                float over = D - dist;
                a.p -= nrm * (over / 2f); c.p += nrm * (over / 2f);
                float rel = Vector2.Dot(a.v - c.v, nrm);
                if (rel <= 0f) continue;
                float imp = rel * (1f + 0.95f) / 2f;
                a.v -= nrm * imp; c.v += nrm * imp;
            }
        }
    }

    void PlPot(PlBall b)
    {
        b.inPlay = false; b.v = Vector2.zero; b.sink = 0.35f;
        if (b.n == 0) { plScratch = true; plScratches++; return; }
        plPocketed++; plPotThisShot = true;
        Emit("pool_pot", new JObject { ["pocketed"] = plPocketed, ["n"] = b.n });
        PlEmit();
    }

    /// 수구를 헤드 스팟 근처 빈 곳에 다시 놓기
    void PlRespotCue()
    {
        var cb = PlCueBall;
        var spot = new Vector2(-PL_HX / 2f, 0f);
        for (int k = 0; k < 40; k++)
        {
            var c = spot + new Vector2(-(k / 8) * 0.07f, ((k % 8) - 3.5f) * 0.07f * (k == 0 ? 0f : 1f));
            bool free = true;
            for (int i = 1; i < plBalls.Count; i++) if (plBalls[i].inPlay && (plBalls[i].p - c).sqrMagnitude < 4.4f * PL_R * PL_R) { free = false; break; }
            if (free) { spot = c; break; }
        }
        cb.p = spot; cb.v = Vector2.zero; cb.inPlay = true; cb.sink = 0f;
        cb.t.gameObject.SetActive(true);
    }

    void PoolTick(float dt)
    {
        if (!plMode || !plRoot) return;
        if (plMoving)
        {
            float h = 1f / 240f; int steps = Mathf.Clamp(Mathf.CeilToInt(Mathf.Min(dt, 0.05f) / h), 1, 14);
            for (int s = 0; s < steps; s++) PlStep(h);
            bool any = false;
            foreach (var b in plBalls) if (b.inPlay && b.v.sqrMagnitude > 1e-6f) { any = true; break; }
            plIdleT = any ? 0f : plIdleT + dt;
            if (plIdleT > 0.15f)
            {
                foreach (var b in plBalls) b.v = Vector2.zero;
                plMoving = false;
                if (plScratch) PlRespotCue();
                bool cleared = plPocketed >= 15;
                if (!plOver && (cleared || plShots >= PL_SHOTS))
                {
                    plOver = true;
                    PlEmit();
                    Emit("pool_over", new JObject { ["pocketed"] = plPocketed, ["shots"] = plShots, ["scratches"] = plScratches });
                }
                PlEmit();
            }
        }
        // 그리기 (구르는 느낌: 진행 방향 축으로 회전, 빠진 공은 가라앉으며 사라짐)
        foreach (var b in plBalls)
        {
            if (!b.t) continue;
            if (!b.inPlay)
            {
                if (b.sink > 0f) { b.sink -= dt; b.t.localPosition += Vector3.down * dt * 0.25f; b.t.localScale = Vector3.one * Mathf.Clamp01(b.sink / 0.35f); if (b.sink <= 0f) b.t.gameObject.SetActive(false); }
                continue;
            }
            b.t.localScale = Vector3.one;
            b.t.localPosition = new Vector3(b.p.x, PL_Y + PL_R, b.p.y);
            float sp = b.v.magnitude;
            if (sp > 1e-4f) b.t.Rotate(new Vector3(b.v.y, 0, -b.v.x) / sp, sp * dt / PL_R * Mathf.Rad2Deg, Space.World);
        }
        plEmitT -= dt;
        if (plEmitT <= 0f) { plEmitT = 0.4f; if (!plAiming) PlEmit(); }
    }
}
