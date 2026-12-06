using Newtonsoft.Json.Linq;
using UnityEngine;

/// <summary>
/// 🏒 로비 에어하키 (2026-12-05)
///  - JsHockeyStart {mode:'ai'|'pvp', side:1|2, me, opp, meColor, oppColor} → 로비를 숨기고 테이블 앞으로
///  - JsHockeyInput "nx|ny" (0~1 화면 좌표) → 내 말렛 목표 위치
///  - JsHockeyRemote {opp:{x,z}, puck:{x,z,vx,vz,seq}, score:[a,b], lag} (pvp)
///  - JsHockeyExit
///  Emit: hockey_state {p, puck?, goal?} (pvp, 15회/초) · hockey_score {score:[a,b]} · hockey_over {score} (ai)
/// 좌표: 테이블 가운데 원점, x = 폭(±HK_W), z = 길이(±HK_L). 1P 는 -z 골대를 지키고 2P 는 +z.
/// 퍽은 "퍽이 있는 진영의 주인"이 계산 → 내가 치는 순간은 지연 없음. 중앙선을 넘으면 상대에게 넘긴다.
/// </summary>
public partial class CraneGame
{
    const float HK_W = 0.52f, HK_L = 0.95f, HK_GOAL = 0.17f, HK_PR = 0.042f, HK_MR = 0.068f, HK_Y = 0.78f;
    const int HK_TARGET = 3;
    const float HK_PUCK_SPEED = 0.7f;   // 12-06 퍽 움직임 30% 느리게 (양쪽 화면이 같은 값을 써야 함)
    bool hkMode, hkAi, hkOwner;
    int hkSide = 1, hkPuckSeq, hkSeenSeq, hkGoalN;
    int[] hkScore = { 0, 0 };
    Transform hkRoot, hkPuckT, hkMeT, hkOppT; Light hkGoalLight;
    Vector2 hkPuck, hkPuckV, hkMe, hkMeV, hkMeTarget, hkOpp, hkOppV, hkOppTarget;
    float hkEmitT, hkFreeze, hkLastReset = -10f, hkGoalFlash;
    bool hkOver; int hkPendingGoal;
    Vector2 hkAiAim; float hkAiThink;
    Vector3 hkPrevTarget; float hkPrevYaw, hkPrevPitch, hkPrevDist;
    float HkSign => hkSide == 1 ? -1f : 1f;   // 내 진영: z * HkSign > 0

    /// 테이블 모형 (로비 부스·경기장 공용). 긴 쪽 = 로컬 x, 높이 0.82
    void BuildHockeyTableModel(Transform t, float len, float wid, string accent)
    {
        var body = Std("#1e293b", 0.3f, 0.5f);
        V(t, MeshGen.BoxSingle(len, 0.72f, wid), body, new Vector3(0, 0.36f, 0), name: "Hockey Body");
        V(t, MeshGen.BoxSingle(len, 0.06f, wid), Std("#e0f2fe", 0.1f, 0.15f), new Vector3(0, 0.75f, 0), name: "Hockey Surface");
        var rail = Std(accent, 0.2f, 0.4f, accent, 1.2f);
        foreach (float s in new[] { -1f, 1f })
        {
            V(t, MeshGen.BoxSingle(len + 0.06f, 0.08f, 0.04f), rail, new Vector3(0, 0.82f, s * (wid / 2f + 0.01f)), name: "Rail");
            V(t, MeshGen.BoxSingle(0.04f, 0.08f, (wid - 0.36f) / 2f), rail, new Vector3(s * (len / 2f + 0.01f), 0.82f, (wid + 0.36f) / 4f), name: "Rail End");
            V(t, MeshGen.BoxSingle(0.04f, 0.08f, (wid - 0.36f) / 2f), rail, new Vector3(s * (len / 2f + 0.01f), 0.82f, -(wid + 0.36f) / 4f), name: "Rail End");
            V(t, MeshGen.BoxSingle(0.06f, 0.02f, 0.36f), Std("#020617", 0f, 0.9f), new Vector3(s * (len / 2f - 0.02f), 0.781f, 0), name: "Goal Slot");
        }
        V(t, MeshGen.BoxSingle(0.012f, 0.002f, wid), Std("#ef4444", 0f, 0.5f, "#ef4444", 0.6f), new Vector3(0, 0.781f, 0), name: "Center Line");
        V(t, MeshGen.Ring(0.14f, 0.152f, 32), Std("#3b82f6", 0f, 0.5f, "#3b82f6", 0.6f), new Vector3(0, 0.782f, 0), Quaternion.Euler(90f, 0, 0), name: "Center Ring");
        foreach (float leg in new[] { -1f, 1f })
            V(t, MeshGen.BoxSingle(0.1f, 0.06f, wid * 0.9f), Std("#0f172a", 0.4f, 0.4f), new Vector3(leg * len * 0.4f, 0.03f, 0), name: "Foot");
    }

    public void JsHockeyStart(string json)
    {
        if (!lobbyMode) return;
        JObject o; try { o = JObject.Parse(json); } catch { return; }
        if (roomMode) JsRoomExit();
        HockeyTeardown();
        hkMode = true; hkOver = false;
        hkAi = (string)o["mode"] != "pvp";
        hkSide = hkAi ? 1 : ((int?)o["side"] ?? 1);
        hkScore = new[] { 0, 0 }; hkGoalN = 0; hkPuckSeq = 0; hkSeenSeq = 0; hkPendingGoal = 0;
        hkPrevTarget = lbTargetGoal; hkPrevYaw = lbYawGoal; hkPrevPitch = lbPitchGoal; hkPrevDist = lbDistGoal;
        if (lobbyRoot) lobbyRoot.gameObject.SetActive(false);

        hkRoot = new GameObject("Hockey Arena").transform;
        var r = hkRoot;
        V(r, MeshGen.BoxSingle(14f, 0.1f, 14f), Std("#120c2e", 0f, 0.85f), new Vector3(0, -0.05f, 0), name: "Floor");
        V(r, MeshGen.Ring(1.6f, 1.66f, 48), Std("#22d3ee", 0f, 0.4f, "#06b6d4", 1.4f), new Vector3(0, 0.005f, 0), Quaternion.Euler(90f, 0, 0), name: "Floor Ring");
        // 테이블: 경기 좌표 z = 길이 → 모형(긴 쪽 = x)을 90도 돌려 놓는다
        var tbl = new GameObject("Table").transform; tbl.SetParent(r, false); tbl.rotation = Quaternion.Euler(0, 90f, 0);
        BuildHockeyTableModel(tbl, HK_L * 2f, HK_W * 2f, "#22d3ee");
        string meCol = (string)o["meColor"] ?? "#ef4444", oppCol = (string)o["oppColor"] ?? "#3b82f6";
        hkPuckT = V(r, MeshGen.Cylinder(HK_PR, HK_PR, 0.012f, 20), Std("#0f172a", 0.2f, 0.3f), Vector3.zero, name: "Puck").transform;
        V(hkPuckT, MeshGen.Cylinder(HK_PR * 0.6f, HK_PR * 0.6f, 0.013f, 16), Std("#facc15", 0.1f, 0.3f, "#facc15", 1.2f), Vector3.zero, name: "Puck Top");
        hkMeT = BuildMallet(r, meCol);
        hkOppT = BuildMallet(r, oppCol);
        // 조명
        var key = new GameObject("Hockey Key").AddComponent<Light>();
        key.transform.SetParent(r, false); key.type = LightType.Directional; key.intensity = 0.8f; key.color = Hex("#fff7ed");
        key.transform.rotation = Quaternion.Euler(60f, 30f, 0f);
        var top = new GameObject("Hockey Top").AddComponent<Light>();
        top.transform.SetParent(r, false); top.type = LightType.Point; top.intensity = 2.2f; top.range = 4f; top.color = Hex("#e0f2fe");
        top.transform.position = new Vector3(0, 2.2f, 0);
        hkGoalLight = new GameObject("Hockey Goal Light").AddComponent<Light>();
        hkGoalLight.transform.SetParent(r, false); hkGoalLight.type = LightType.Point; hkGoalLight.range = 4f; hkGoalLight.intensity = 0f;
        hkGoalLight.transform.position = new Vector3(0, 1.4f, 0);

        hkMe = hkMeTarget = new Vector2(0, HkSign * 0.75f);
        hkAiAim = new Vector2(0, 0.75f); hkAiThink = 0f;
        hkOpp = hkOppTarget = new Vector2(0, -HkSign * 0.75f);
        hkMeV = hkOppV = Vector2.zero;
        // 첫 서브: 1P 진영
        HkReset(1);
        // 카메라: 내 골대 뒤에서 테이블을 내려다봄
        bool portrait = (float)Screen.width / Mathf.Max(1, Screen.height) < 1f;
        lbTarget = lbTargetGoal = new Vector3(0, HK_Y, HkSign * 0.12f);
        lbYaw = lbYawGoal = hkSide == 1 ? 0f : 180f;
        lbPitch = lbPitchGoal = portrait ? 68f : 52f;
        lbDist = lbDistGoal = portrait ? 3.3f : 2.35f;
        lbFocusKey = null; lbFollow = false;
        hkFreeze = 1.2f;
        Emit("hockey_ready", new JObject { ["side"] = hkSide });
    }

    Transform BuildMallet(Transform r, string col)
    {
        var m = new GameObject("Mallet").transform; m.SetParent(r, false);
        V(m, MeshGen.Cylinder(HK_MR, HK_MR, 0.025f, 24), Std(col, 0.2f, 0.35f), new Vector3(0, 0.0125f, 0), name: "Mallet Base");
        V(m, MeshGen.Cylinder(HK_MR * 0.55f, HK_MR * 0.7f, 0.035f, 20), Std(col, 0.2f, 0.35f, col, 0.4f), new Vector3(0, 0.042f, 0), name: "Mallet Mid");
        V(m, MeshGen.Sphere(HK_MR * 0.45f, 14, 10), Std("#f8fafc", 0.1f, 0.3f), new Vector3(0, 0.075f, 0), name: "Mallet Knob");
        return m;
    }

    /// conceder = 이번에 퍽을 받을 쪽(1|2): 그 진영 가운데에 멈춘 퍽
    void HkReset(int conceder)
    {
        float s = conceder == 1 ? -1f : 1f;
        hkPuck = new Vector2(0, s * 0.42f); hkPuckV = Vector2.zero;
        hkOwner = hkAi || conceder == hkSide;
        if (hkOwner) { hkPuckSeq++; hkEmitT = 0f; }
        hkFreeze = 1.0f; hkLastReset = Time.time;
    }

    public void JsHockeyInput(string s)
    {
        if (!hkMode || !cam) return;
        var p = (s ?? "").Split('|');
        if (p.Length < 2) return;
        float.TryParse(p[0], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out float nx);
        float.TryParse(p[1], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out float ny);
        var ray = cam.ScreenPointToRay(new Vector3(nx * Screen.width, (1f - ny) * Screen.height, 0f));
        var plane = new Plane(Vector3.up, new Vector3(0, HK_Y, 0));
        if (!plane.Raycast(ray, out float d)) return;
        var h = ray.GetPoint(d);
        hkMeTarget = HkClampMine(new Vector2(h.x, h.z));
    }

    Vector2 HkClampMine(Vector2 p)
    {
        float x = Mathf.Clamp(p.x, -HK_W + HK_MR, HK_W - HK_MR);
        float a = HK_MR, b = HK_L - HK_MR;   // 내 진영 |z| 범위
        float z = HkSign > 0 ? Mathf.Clamp(p.y, a, b) : Mathf.Clamp(p.y, -b, -a);
        return new Vector2(x, z);
    }

    public void JsHockeyRemote(string json)
    {
        if (!hkMode || hkAi) return;
        JObject o; try { o = JObject.Parse(json); } catch { return; }
        if (o["opp"] is JObject op) hkOppTarget = new Vector2(F(op["x"], 0f), F(op["z"], 0f));
        if (o["score"] is JArray sc && sc.Count == 2)
        {
            int a = (int)sc[0], b = (int)sc[1];
            if (a != hkScore[0] || b != hkScore[1])
            {
                int conceder = a > hkScore[0] ? 2 : 1;   // 1P 점수가 올랐으면 2P 가 먹힘
                hkScore[0] = a; hkScore[1] = b;
                hkGoalFlash = 1.2f;
                if (Time.time - hkLastReset > 1.5f) HkReset(conceder);
            }
        }
        if (o["puck"] is JObject pk)
        {
            int seq = (int?)pk["seq"] ?? 0;
            if (seq > hkSeenSeq && seq >= hkPuckSeq)
            {
                hkSeenSeq = seq;
                hkPuck = new Vector2(F(pk["x"], 0f), F(pk["z"], 0f));
                hkPuckV = new Vector2(F(pk["vx"], 0f), F(pk["vz"], 0f));
                float lag = Mathf.Clamp(F(o["lag"], 0.08f), 0f, 0.3f);
                if (hkPuck.y * HkSign > 0f)
                {
                    hkOwner = true; hkPuckSeq = seq;
                    for (float t = 0f; t < lag; t += 1f / 120f) HkStepPuck(1f / 120f, true);
                }
                else { hkOwner = false; for (float t = 0f; t < lag; t += 1f / 120f) HkStepPuck(1f / 120f, false); }
            }
        }
    }

    public void JsHockeyExit()
    {
        if (!hkMode) return;
        HockeyTeardown();
        if (lobbyRoot) lobbyRoot.gameObject.SetActive(true);
        lbTargetGoal = hkPrevTarget; lbYawGoal = hkPrevYaw; lbPitchGoal = hkPrevPitch; lbDistGoal = hkPrevDist;
        lbTarget = lbTargetGoal; lbYaw = lbYawGoal; lbPitch = lbPitchGoal; lbDist = lbDistGoal;
    }

    void HockeyTeardown()
    {
        if (hkRoot) Destroy(hkRoot.gameObject);
        hkRoot = null; hkMode = false;
    }

    // ── 물리 ──
    void HkMallet(ref Vector2 m, Vector2 mv)
    {
        var d = hkPuck - m; float dist = d.magnitude, minD = HK_PR + HK_MR;
        if (dist >= minD || dist < 1e-5f) return;
        var n = d / dist;
        hkPuck = m + n * minD;
        float vn = Vector2.Dot(hkPuckV - mv, n);
        if (vn < 0f) hkPuckV -= (1f + 0.85f) * vn * n;
        if (hkPuckV.magnitude > 5.5f) hkPuckV = hkPuckV.normalized * 5.5f;
    }

    /// full = 골·말렛까지 계산 (내가 담당일 때). false = 화면 표시용 예측(벽만)
    void HkStepPuck(float h, bool full)
    {
        hkPuck += hkPuckV * (h * HK_PUCK_SPEED);
        hkPuckV *= Mathf.Exp(-0.22f * h);
        if (Mathf.Abs(hkPuck.x) > HK_W - HK_PR) { hkPuck.x = Mathf.Sign(hkPuck.x) * (HK_W - HK_PR); hkPuckV.x = -hkPuckV.x * 0.9f; }
        bool inMouth = Mathf.Abs(hkPuck.x) < HK_GOAL - HK_PR * 0.3f;
        if (Mathf.Abs(hkPuck.y) > HK_L - HK_PR)
        {
            if (inMouth)
            {
                if (full && Mathf.Abs(hkPuck.y) > HK_L + HK_PR) HkGoalAt(hkPuck.y > 0 ? 2 : 1);
                else if (!full) hkPuck.y = Mathf.Clamp(hkPuck.y, -HK_L - HK_PR, HK_L + HK_PR);
            }
            else { hkPuck.y = Mathf.Sign(hkPuck.y) * (HK_L - HK_PR); hkPuckV.y = -hkPuckV.y * 0.9f; }
        }
        if (full)
        {
            HkMallet(ref hkMe, hkMeV);
            HkMallet(ref hkOpp, hkOppV);
        }
    }

    /// 퍽이 side(1|2) 골대에 들어감 = side 가 실점
    void HkGoalAt(int side)
    {
        hkGoalFlash = 1.2f;
        if (hkAi)
        {
            hkScore[side == 1 ? 1 : 0]++;
            Emit("hockey_score", new JObject { ["score"] = new JArray(hkScore[0], hkScore[1]) });
            if (hkScore[0] >= HK_TARGET || hkScore[1] >= HK_TARGET)
            {
                hkOver = true;
                Emit("hockey_over", new JObject { ["score"] = new JArray(hkScore[0], hkScore[1]) });
            }
            HkReset(side);
            return;
        }
        if (side != hkSide) return; // 상대 골은 상대가 판정 (여기 올 일 없음)
        hkGoalN++;
        hkPendingGoal = hkGoalN;
        HkReset(side);
        HockeyEmit(true);
    }

    void HockeyEmit(bool force)
    {
        if (hkAi) return;
        var o = new JObject { ["p"] = new JObject { ["x"] = R3(hkMe.x), ["z"] = R3(hkMe.y) } };
        if (hkOwner) o["puck"] = new JObject { ["x"] = R3(hkPuck.x), ["z"] = R3(hkPuck.y), ["vx"] = R3(hkPuckV.x), ["vz"] = R3(hkPuckV.y), ["seq"] = hkPuckSeq };
        if (hkPendingGoal > 0) o["goal"] = hkPendingGoal;
        Emit("hockey_state", o);
        hkEmitT = 1f / 15f;
    }

    /// React 가 실점 보고를 받았다고 알려주면 (점수가 반영되면) 더는 안 보냄
    public void JsHockeyGoalAck(string n) { if (int.TryParse(n, out int k) && k >= hkPendingGoal) hkPendingGoal = 0; }

    void HockeyTick(float dt)
    {
        if (!hkMode || !hkRoot) return;
        const int N = 4; float h = dt / N;
        for (int i = 0; i < N; i++)
        {
            // 내 말렛: 목표 쪽으로 (최고 속도 제한 → 휘두르는 속도가 그대로 힘이 됨)
            var prev = hkMe;
            hkMe = Vector2.MoveTowards(hkMe, hkMeTarget, 7f * h);
            hkMeV = (hkMe - prev) / h;
            // 상대 말렛
            var op = hkOpp;
            if (hkAi) hkOpp = Vector2.MoveTowards(hkOpp, hkAiAim, 0.95f * h);
            else hkOpp = Vector2.Lerp(hkOpp, hkOppTarget, 1f - Mathf.Exp(-h * 20f));
            hkOppV = (hkOpp - op) / h;
            if (hkOver) continue;
            if (hkFreeze > 0f) { hkFreeze -= h; continue; }
            bool full = hkAi || hkOwner;
            HkStepPuck(h, full);
            if (!hkAi && hkOwner && hkPuck.y * HkSign < -HK_PR)
            {
                // 중앙선을 넘어감 → 상대에게 넘김
                hkOwner = false; hkPuckSeq++;
                HockeyEmit(true);
            }
        }
        if (hkAi)
        {
            // 12-06 AI 쉽게: 0.22초마다만 판단을 바꾸고(반응 지연), 목표에 오차를 섞는다
            hkAiThink -= dt;
            if (hkAiThink <= 0f) { hkAiThink = 0.3f; var aim = HkAiTarget() + Random.insideUnitCircle * 0.09f; hkAiAim = new Vector2(Mathf.Clamp(aim.x, -HK_W + HK_MR, HK_W - HK_MR), Mathf.Clamp(aim.y, HK_MR, HK_L - HK_MR)); }
        }
        if (!hkAi) { hkEmitT -= dt; if (hkEmitT <= 0f) HockeyEmit(false); }
        // 그리기
        float y = HK_Y + 0.006f;
        hkPuckT.localPosition = new Vector3(hkPuck.x, y, hkPuck.y);
        hkMeT.localPosition = new Vector3(hkMe.x, HK_Y, hkMe.y);
        hkOppT.localPosition = new Vector3(hkOpp.x, HK_Y, hkOpp.y);
        if (hkGoalLight)
        {
            hkGoalFlash = Mathf.Max(0f, hkGoalFlash - dt);
            hkGoalLight.intensity = hkGoalFlash > 0f ? 5f * hkGoalFlash : 0f;
            hkGoalLight.color = Color.HSVToRGB(Mathf.Repeat(Time.time * 1.5f, 1f), 0.8f, 1f);
        }
    }

    Vector2 HkAiTarget()
    {
        // AI = 2P (+z 진영). 퍽이 자기 진영에 있으면 퍽 뒤쪽에서 들이받고, 아니면 골대 앞을 지킨다
        Vector2 home = new Vector2(Mathf.Clamp(hkPuck.x * 0.35f, -HK_GOAL * 0.7f, HK_GOAL * 0.7f), HK_L - 0.2f);
        Vector2 tgt = home;
        if (hkPuck.y > 0.12f && hkPuckV.magnitude < 1.0f)
            tgt = hkPuck + new Vector2(-hkPuck.x * 0.15f, 0.07f);
        float x = Mathf.Clamp(tgt.x, -HK_W + HK_MR, HK_W - HK_MR);
        float z = Mathf.Clamp(tgt.y, HK_MR, HK_L - HK_MR);
        return new Vector2(x, z);
    }
}
