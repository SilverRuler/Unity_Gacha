using System;
using Newtonsoft.Json.Linq;
using UnityEngine;
using static GachaConfig;

/// <summary>
/// ✂️ 대형 뽑기 "컷 바" (2026-12-07 개편, #18 보아 핸콕 · #19 알베도)
///  - 아주 큰 인형 1개가 천장 레일의 도르래(트롤리)에 줄로 매달려 좌우(알베도는 타원)로 오간다.
///  - 크레인 대신 천장 세로줄 전체를 차지하는 칼날 바. 가챠 시작 → 바가 좌↔우 끝까지 계속 왕복.
///  - 조작은 CUT 버튼 하나 (JsCut). 누르는 순간 바와 줄의 좌우 거리로 판정:
///      PERFECT(cutPerfect 안) = 줄 체력 2.5 깎기 → 3번이면 끊김
///      GOOD(cutGood 안)       = 1.25 깎기      → 5번이면 끊김
///      그 밖 = MISS
///  - 줄 색: 흰 → 회색 → 갈색 → 주황 → 빨강, 빨강에서 한 번 더 맞히면 끊겨 인형이 구덩이로 떨어진다 → GET.
///  - 한 판에 CUT cutCuts 번 (또는 40초). 다 쓰면 판 종료. 줄 체력은 판마다 새 줄로 초기화.
///  - 관전 프레임: CutMode 에서는 gantryX = 바 위치, gantryZ = 줄 체력 (서버 라이브 형식 그대로 재사용)
/// </summary>
public partial class CraneGame
{
    bool cutOn;
    float cutAx = 0.5f, cutAz = 0f, cutPeriod = 4.2f, cutRz = -0.25f, cutZf = 1f;
    // 🎯 12-07 WIN 구역 (투입구): 뒤쪽 45% (0~10 중 5.5~10) (z -1.84 ~ CUT_ZONE_Z). 앞쪽 60% 는 바닥 (y CUT_FLOOR_Y)
    const float CUT_ZONE_Z = -0.18f, CUT_BACK_Z = -1.84f, CUT_FRONT_Z = 1.84f, CUT_FLOOR_Y = -1.0f, CUT_PIT_Y = -1.5f;
    bool cutInZone;
    Transform cutLaser, cutLaserRing; Material cutLaserMat;
    float cutBarSec = 1.9f, cutPerfect = 0.07f, cutGood = 0.2f;
    int cutCuts = 6;
    const float CUT_RAIL_Y = 3.78f, CUT_DOLL_TOP_Y = 2.68f, CUT_BAR_Y = 3.15f, CUT_BAR_X = 1.6f;
    const float CUT_HP = 6f, CUT_DMG_PERFECT = 2.5f, CUT_DMG_GOOD = 1.25f, CUT_TURN_SEC = 40f;
    static readonly string[] CUT_ROPE_COLORS = { "#ffffff", "#9ca3af", "#92400e", "#f97316", "#ef4444" };

    float cutClock, cutBarT, cutBarX = -CUT_BAR_X, cutHp, cutCool, cutChop, cutEndTimer = -1f, cutTurnTimer, cutFlash;
    int cutLeft;
    bool cutDone;
    string cutPrizeId;
    Vector3 cutStubTopR;          // 끊긴 뒤 트롤리 위치 (Rapier)
    Transform cutRope, cutTrolley, cutBeam, cutBar, cutNotch;
    float cutHpServer;            // 서버에 저장된 줄 체력(시간 회복 반영) — 판이 바뀌어도 이어진다
    Material cutRopeMat, cutEdgeMat;

    bool CutMode => cutOn && IsPlush;

    void ConfigureCut(JObject o)
    {
        cutOn = false;
        if (o["cut"] is JObject c)
        {
            cutOn = true;
            cutAx = F(c["ax"], 0.5f); cutAz = F(c["az"], 0f); cutPeriod = Mathf.Max(1.5f, F(c["period"], 4.2f));
            cutRz = F(c["rz"], -0.25f); cutZf = F(c["zf"], 1f);
            cutBarSec = Mathf.Max(0.6f, F(c["barSec"], 1.9f));
            cutPerfect = F(c["perfect"], 0.07f); cutGood = Mathf.Max(cutPerfect, F(c["good"], 0.2f));
            cutCuts = Mathf.Clamp((int)F(c["cuts"], 6f), 1, 20);
        }
        cutClock = 0f;
        CutResetTurn();
    }

    void CutResetTurn()
    {
        cutDone = false; cutInZone = false; cutPrizeId = null; cutHp = cutHpServer; cutLeft = cutCuts; cutCool = 0f; cutChop = 0f;
        cutEndTimer = -1f; cutTurnTimer = 0f; // 칼날 바(cutBarT)는 판이 바뀌어도 멈추지 않는다 (연속 가챠)
    }

    /// 줄(트롤리) 위치 — 일정하지 않은 속도로 오간다 (Rapier x, z)
    Vector2 CutRopeXZ(float t)
    {
        float w = 2f * Mathf.PI / cutPeriod;
        float ph = w * t + 0.6f * Mathf.Sin(w * t * 0.37f + 1.3f);
        float amp = 0.7f + 0.3f * Mathf.Sin(t * 0.29f + 0.7f);
        // 앞뒤는 다른 주기로 (cutZf 배) → 좌우·앞뒤가 섞여 WIN 구역 위를 지나갔다 벗어났다 한다
        float amp2 = 0.75f + 0.25f * Mathf.Sin(t * 0.23f + 2.1f);
        float ph2 = ph * cutZf + 1.1f + 0.5f * Mathf.Sin(t * 0.21f);
        return new Vector2(cutAx * amp * Mathf.Sin(ph), cutRz + cutAz * amp2 * Mathf.Sin(ph2));
    }

    float CutLen(Prize p) => p.dims.z * PLUSH_MOUND_SCALE;
    static int CutStage(float hp) => Mathf.Clamp(Mathf.FloorToInt(hp / 1.2f), 0, 4);

    /// 매달린 인형 자세 (Rapier): 줄 끝(머리 위)이 트롤리 아래, 움직임 반대쪽으로 살짝 기운다
    void CutHangPose(Prize p, float t, out Vector3 posR, out Quaternion qR)
    {
        var a = CutRopeXZ(t); var b = CutRopeXZ(t - 0.12f);
        float vx = (a.x - b.x) / 0.12f, vz = (a.y - b.y) / 0.12f;
        float tiltZ = Mathf.Clamp(-vx * 7f, -12f, 12f), tiltX = Mathf.Clamp(vz * 7f, -10f, 10f);
        qR = Quaternion.AngleAxis(tiltZ, Vector3.forward) * Quaternion.AngleAxis(tiltX, Vector3.right) * Quaternion.AngleAxis(90f, Vector3.right);
        var top = new Vector3(a.x, CUT_DOLL_TOP_Y, a.y);
        posR = top - qR * new Vector3(0, 0, -CutLen(p) / 2f);
    }

    void CutFixed(float dt)
    {
        cutClock += dt;
        // 바: 좌 끝 → 우 끝 → 좌 끝 … 일정한 속도로 계속 왕복 (판 사이·대기 중에도 멈추지 않음 → 연속 가챠 때 처음 위치로 안 돌아감)
        cutBarT += dt;
        float u = Mathf.Repeat(cutBarT / cutBarSec, 2f);
        cutBarX = -CUT_BAR_X + 2f * CUT_BAR_X * (u < 1f ? u : 2f - u);
        foreach (var p in prizes.Values)
        {
            if (!p.rb || wonSet.Contains(p.id) || (cutDone && p.id == cutPrizeId)) continue;
            CutHangPose(p, cutClock, out var posR, out var qR);
            p.rb.isKinematic = true;
            p.rb.MovePosition(R(posR));
            p.rb.MoveRotation(RQ(qR).normalized);
        }
    }

    void CutApplyFreeze()
    {
        foreach (var p in prizes.Values)
            if (p.rb) p.rb.isKinematic = !(cutDone && p.id == cutPrizeId);
    }

    // 구 가위 방식 진입점 — 이제 CUT 은 JsCut 으로만
    void CutStartSnip() { JsCut(""); }

    /// 서버 줄 체력 (React → Unity). 내 판 진행 중에는 덮어쓰지 않는다
    public void JsCutHp(string s)
    {
        if (!float.TryParse(s, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v)) return;
        cutHpServer = Mathf.Clamp(v, 0f, CUT_HP);
        if (phase == "idle" && !cutDone) cutHp = cutHpServer;
    }

    /// 🔪 CUT 버튼 (React → Unity)
    public void JsCut(string _)
    {
        if (!CutMode || spectating || phase != "free_move" || cutDone || cutLeft <= 0 || cutCool > 0f || cutEndTimer >= 0f) return;
        cutCool = 0.3f; cutChop = 1f; cutLeft--;
        var rope = CutRopeXZ(cutClock);
        float dx = Mathf.Abs(cutBarX - rope.x);
        string grade = dx < cutPerfect ? "perfect" : dx < cutGood ? "good" : "miss";
        Prize target = null;
        foreach (var p in prizes.Values) if (p.rb && !wonSet.Contains(p.id)) { target = p; break; }
        if (target == null) grade = "miss";
        if (grade == "perfect") { cutHp += CUT_DMG_PERFECT; cutFlash = 1f; Tone(1320, 0.08f, "square", 0.07f); Tone(1980, 0.1f, "triangle", 0.05f); Shake(0.12f); }
        else if (grade == "good") { cutHp += CUT_DMG_GOOD; cutFlash = 0.6f; Tone(880, 0.08f, "square", 0.06f); Shake(0.07f); }
        else
        {
            Tone(260, 0.1f, "triangle", 0.05f);
            if (target != null && dx < cutGood * 2f) Effect("near_near");
        }

        bool snapped = target != null && cutHp >= CUT_HP - 0.01f;
        cutHpServer = snapped ? 0f : cutHp; // 서버 반영 전까지도 색이 되돌아가지 않게
        if (snapped)
        {
            cutDone = true; cutPrizeId = target.id;
            cutStubTopR = new Vector3(rope.x, CUT_RAIL_Y, rope.y);
            var b = CutRopeXZ(cutClock - 0.05f);
            target.rb.isKinematic = false;
            target.rb.WakeUp();
            // 레이저가 가리킨 곳(몸 가운데 바로 아래)으로 똑바로 떨어진다
            var cR = R(target.rb.position);
            cutInZone = cR.z < CUT_ZONE_Z && Mathf.Abs(cR.x) < 1.7f;
            target.rb.linearVelocity = R(new Vector3(0f, -0.3f, 0f));
            target.rb.angularVelocity = Vector3.zero;
            if (cutInZone) { Tone(1320, 0.09f, "square", 0.07f); Tone(1760, 0.14f, "triangle", 0.06f); Tone(2350, 0.18f, "sine", 0.05f); }
            else { Tone(330, 0.16f, "triangle", 0.06f); Tone(220, 0.22f, "triangle", 0.05f); }
            Shake(0.25f);
            cutEndTimer = cutInZone ? 0.6f : 1.4f;
        }
        else if (cutLeft <= 0) cutEndTimer = 0.45f;
        if (embedded) Emit("cut", new JObject { ["grade"] = grade, ["hp"] = Math.Round(cutHp, 2), ["max"] = CUT_HP, ["stage"] = CutStage(cutHp), ["left"] = cutLeft, ["total"] = cutCuts, ["snapped"] = snapped, ["inZone"] = cutInZone, ["dx"] = Math.Round(dx, 3) });
#if UNITY_EDITOR
        if (simMode) Debug.Log($"[CUT] {grade} dx={dx:F3} hp={cutHp} left={cutLeft} snapped={snapped}");
#endif
    }

    void CutEmitState()
    {
        if (embedded) Emit("cut", new JObject { ["grade"] = "", ["hp"] = Math.Round(cutHp, 2), ["max"] = CUT_HP, ["stage"] = CutStage(cutHp), ["left"] = cutLeft, ["total"] = cutCuts, ["snapped"] = cutDone, ["dx"] = -1 });
    }

    /// cut 전용 단계 처리. 처리했으면 true
    bool CutPhase(float dt)
    {
        if (phase == "descending" || phase == "closing") { phaseTimer = 0; settleQuietTime = 0; SetPhase("settling"); return true; }
        if (phase != "free_move") return false;
        cutCool = Mathf.Max(0f, cutCool - dt);
        if (cutTurnTimer == 0f) CutEmitState();
        cutTurnTimer += dt;
        if (cutEndTimer < 0f && cutTurnTimer > CUT_TURN_SEC) { cutLeft = 0; cutEndTimer = 0.2f; CutEmitState(); }
        if (cutEndTimer >= 0f)
        {
            cutEndTimer -= dt;
            if (cutEndTimer < 0f)
            {
                ResetFreeMove();
                phaseTimer = 0; settleQuietTime = 0;
                SetPhase("settling");
            }
        }
        return true;
    }

    // 끊긴 인형이 매달렸던 높이보다 0.8 이상 떨어지면 (구덩이로 들어가면) GET
    // WIN 구역 위에서 끊긴 경우만 (구역 밖이면 앞쪽 바닥에 떨어지고, 다음 판에 새 줄로 다시 매달린다)
    bool CutWon(Prize p, Vector3 pp) => CutMode && cutDone && cutInZone && p.id == cutPrizeId && pp.y < CUT_DOLL_TOP_Y - CutLen(p) / 2f - 0.6f;

    // ---- 무대 / 컷 바 ----
    void BuildCutStage(Transform phys)
    {
        // 앞쪽 60% = 바닥 (여기 떨어지면 꽝), 뒤쪽 40% = WIN 구역 구덩이 (투입구)
        float fd = CUT_FRONT_Z - CUT_ZONE_Z, zd = CUT_ZONE_Z - CUT_BACK_Z;
        var floorMat = Std("#334155", 0.1f, 0.7f);
        V(stageVis, MeshGen.BoxSingle(3.5f, 0.08f, fd), floorMat, new Vector3(0, CUT_FLOOR_Y - 0.04f, CUT_ZONE_Z + fd / 2f), name: "Cut Front Floor");
        BoxCol(phys, new Vector3(0, CUT_FLOOR_Y - 0.1f, CUT_ZONE_Z + fd / 2f), new Vector3(1.75f, 0.1f, fd / 2f), null, 0.6f, 0f, L_ENV, "Cut Front Floor");
        var zoneMat = Std("#052e16", 0.1f, 0.6f, "#16a34a", 0.35f);
        V(stageVis, MeshGen.BoxSingle(3.5f, 0.02f, zd), zoneMat, new Vector3(0, CUT_PIT_Y, CUT_BACK_Z + zd / 2f), name: "Win Zone Pit");
        var edge = Std("#4ade80", 0f, 0.3f, "#22c55e", 2.2f);
        V(stageVis, MeshGen.BoxSingle(3.5f, 0.05f, 0.06f), edge, new Vector3(0, CUT_FLOOR_Y + 0.02f, CUT_ZONE_Z), name: "Win Zone Edge");
        foreach (var sx in new[] { -1.72f, 1.72f })
            V(stageVis, MeshGen.BoxSingle(0.05f, 0.05f, zd), edge, new Vector3(sx, CUT_FLOOR_Y + 0.02f, CUT_BACK_Z + zd / 2f), name: "Win Zone Side");
        V(stageVis, MeshGen.BoxSingle(3.5f, 0.05f, 0.06f), edge, new Vector3(0, CUT_FLOOR_Y + 0.02f, CUT_BACK_Z + 0.03f), name: "Win Zone Back");
        Sign(winSignUrl, new Vector3(0, CUT_PIT_Y + 0.08f, CUT_BACK_Z + zd / 2f), "#14532d");

        // 🔴 낙하 지점 레이저 (인형 몸 가운데 바로 아래 → 바닥). WIN 구역 위면 초록, 밖이면 빨강
        cutLaserMat = new Material(matNeon) { color = Hex("#ef4444") };
        cutLaserMat.SetColor("_EmissionColor", Hex("#ef4444") * 2.2f);
        cutLaser = V(stageVis, MeshGen.Cylinder(0.014f, 0.014f, 1f, 8), cutLaserMat, Vector3.zero, name: "Cut Laser").transform;
        cutLaserRing = V(stageVis, MeshGen.Ring(0.16f, 0.24f, 28), cutLaserMat, Vector3.zero, ThreeEuler(-Mathf.PI / 2, 0, 0), name: "Cut Laser Ring").transform;

        // 천장 레일 (트롤리가 오가는 빔) + 줄
        var chrome = Chrome();
        cutBeam = V(stageVis, MeshGen.BoxSingle(3.4f, 0.07f, 0.09f), chrome, new Vector3(0, CUT_RAIL_Y + 0.07f, cutRz), name: "Cut Rail").transform;
        cutTrolley = V(stageVis, MeshGen.BoxSingle(0.22f, 0.1f, 0.16f), Std("#fde047", 0.4f, 0.35f, "#facc15", 0.6f), new Vector3(0, CUT_RAIL_Y, cutRz), name: "Cut Trolley").transform;
        cutRopeMat = Std("#ffffff", 0f, 0.7f, "#ffffff", 0.15f);
        cutRope = V(stageVis, MeshGen.Cylinder(0.02f, 0.02f, 1f, 10), cutRopeMat, new Vector3(0, (CUT_RAIL_Y + CUT_DOLL_TOP_Y) / 2f, cutRz), name: "Cut Rope").transform;

        // 🔪 컷 바: 천장 세로줄 하나 전체 (앞뒤 끝까지), 좌우로 왕복
        var root = new GameObject("Cut Bar").transform;
        root.SetParent(stageVis, false);
        root.localPosition = new Vector3(-CUT_BAR_X, CUT_BAR_Y, 0);
        var body = Std("#334155", 0.85f, 0.25f);
        cutEdgeMat = Std("#f43f5e", 0f, 0.3f, "#f43f5e", 1.6f);
        // 정면에서 보면 세로로 선 칼날판 (높이 0.5) — 아래 끝이 빛나는 칼날
        V(root, MeshGen.BoxSingle(0.1f, 0.5f, 3.66f), body, new Vector3(0, 0.05f, 0), name: "Bar Body");
        V(root, MeshGen.BoxSingle(0.13f, 0.06f, 3.66f), cutEdgeMat, new Vector3(0, -0.22f, 0), name: "Bar Edge");
        // 🎯 줄이 지나가는 깊이에 붙은 노란 표식 — 이 표식이 줄에 닿는 순간이 CUT 타이밍 (앞쪽 끝을 보면 원근 때문에 어긋남)
        var notch = Std("#fde047", 0f, 0.3f, "#facc15", 2.2f);
        cutNotch = V(root, MeshGen.BoxSingle(0.16f, 0.62f, 0.2f), notch, new Vector3(0, 0.02f, cutRz), name: "Bar Notch").transform;
        foreach (var sz in new[] { -1.84f, 1.84f })
            V(root, MeshGen.BoxSingle(0.2f, 0.14f, 0.1f), Std("#facc15", 0.5f, 0.3f, "#eab308", 0.4f), new Vector3(0, 0.33f, sz), name: "Bar Shoe");
        cutBar = root;
    }

    /// 크레인은 쓰지 않는다 — 헤드/집게 몸체를 숨기고 충돌도 끈다
    void BuildCutHead()
    {
        if (!CutMode || !headRb) return;
        foreach (var rb in new[] { headRb, gimbalRb, carrierRb })
        {
            if (!rb) continue;
            foreach (var r in rb.GetComponentsInChildren<Renderer>(true)) r.enabled = false;
            foreach (var c in rb.GetComponentsInChildren<Collider>(true)) c.enabled = false;
        }
    }

    void UpdateCut()
    {
        if (!CutMode) return;
        foreach (var t in new[] { cable, trolley, gantryBeam, aimRing, aimBeam })
            if (t && t.gameObject.activeSelf) t.gameObject.SetActive(false);

        bool spec = spectating && spectateFrame != null;
        float barX = spec ? F(spectateFrame["gantryX"], -CUT_BAR_X) : cutBarX;
        float hp = spec ? F(spectateFrame["gantryZ"], 0f) : cutHp;
        bool done = spec ? hp >= CUT_HP - 0.01f : cutDone;

        // 바 (CUT 누르면 살짝 내려찍고 칼날이 번쩍)
        cutChop = Mathf.MoveTowards(cutChop, 0f, Time.deltaTime * 5f);
        cutFlash = Mathf.MoveTowards(cutFlash, 0f, Time.deltaTime * 2.5f);
        if (cutBar) cutBar.localPosition = new Vector3(Mathf.Clamp(barX, -CUT_BAR_X, CUT_BAR_X), CUT_BAR_Y - 0.12f * Mathf.Sin(cutChop * Mathf.PI), 0);
        if (cutEdgeMat)
        {
            var ec = Color.Lerp(Hex("#f43f5e"), Color.white, Mathf.Max(cutChop, cutFlash));
            cutEdgeMat.color = ec;
            cutEdgeMat.SetColor("_EmissionColor", ec * (1.6f + 2.5f * cutFlash));
        }

        // 줄 색: 흰 → 회색 → 갈색 → 주황 → 빨강 (빨강은 깜빡)
        if (cutRopeMat)
        {
            int st = CutStage(hp);
            var c = Hex(CUT_ROPE_COLORS[st]);
            float glow = st == 4 ? 0.6f + 0.5f * Mathf.Sin(Time.time * 9f) : st == 0 ? 0.15f : 0.25f;
            cutRopeMat.color = c;
            cutRopeMat.SetColor("_EmissionColor", c * glow);
        }

        // 줄: 매달린 인형의 머리 위 점 ↔ 트롤리 (관전 중에도 실제 인형 위치를 따라감)
        Vector3 top = Vector3.zero, rail; bool hanging = false;
        foreach (var p in prizes.Values)
        {
            if (!p.rb || wonSet.Contains(p.id) || (done && (spec || p.id == cutPrizeId))) continue;
            var lp = R(new Vector3(0, 0, -CutLen(p) / 2f));
            top = R(p.rb.transform.TransformPoint(lp));
            hanging = true; break;
        }
        if (hanging) rail = new Vector3(top.x, CUT_RAIL_Y, top.z);
        else { rail = cutDone ? cutStubTopR : new Vector3(cutTrolley ? cutTrolley.localPosition.x : 0, CUT_RAIL_Y, cutRz); top = rail + Vector3.down * 0.25f; }
        CutUpdateLaser(hanging);
        if (cutTrolley) cutTrolley.localPosition = rail;
        if (cutNotch) cutNotch.localPosition = new Vector3(0, 0.02f, rail.z);
        if (cutBeam) cutBeam.localPosition = new Vector3(0, CUT_RAIL_Y + 0.07f, rail.z);
        if (cutRope)
        {
            var d = top - rail;
            cutRope.localPosition = (top + rail) / 2f;
            cutRope.localRotation = Quaternion.FromToRotation(Vector3.up, d.normalized);
            cutRope.localScale = new Vector3(1f, Mathf.Max(0.01f, d.magnitude), 1f);
        }
    }

    void CutUpdateLaser(bool show)
    {
        if (!cutLaser || !cutLaserRing) return;
        Prize hp = null;
        if (show) foreach (var p in prizes.Values) if (p.rb && !wonSet.Contains(p.id)) { hp = p; break; }
        bool on = hp != null;
        if (cutLaser.gameObject.activeSelf != on) { cutLaser.gameObject.SetActive(on); cutLaserRing.gameObject.SetActive(on); }
        if (!on) return;
        var c = R(hp.rb.transform.position);
        bool inZone = c.z < CUT_ZONE_Z && Mathf.Abs(c.x) < 1.7f;
        float groundY = inZone ? CUT_PIT_Y + 0.03f : CUT_FLOOR_Y + 0.01f;
        float startY = c.y - CutLen(hp) / 2f + 0.05f;
        float len = Mathf.Max(0.05f, startY - groundY);
        cutLaser.localPosition = new Vector3(c.x, groundY + len / 2f, c.z);
        cutLaser.localScale = new Vector3(1f, len, 1f);
        cutLaserRing.localPosition = new Vector3(c.x, groundY, c.z);
        float pulse = 1f + 0.12f * Mathf.Sin(Time.time * 8f);
        cutLaserRing.localScale = new Vector3(pulse, pulse, pulse);
        var col = Hex(inZone ? "#22c55e" : "#ef4444");
        cutLaserMat.color = col;
        cutLaserMat.SetColor("_EmissionColor", col * 2.2f);
    }

    /// 관전용 라이브 프레임: 바 위치 / 줄 체력을 gantryX / gantryZ 칸에 싣는다
    void CutLiveFrame(JObject o)
    {
        if (!CutMode) return;
        o["gantryX"] = Math.Round(cutBarX, 3);
        o["gantryZ"] = Math.Round(cutHp, 2);
    }
}
