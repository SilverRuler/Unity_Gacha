using Newtonsoft.Json.Linq;
using UnityEngine;
using static GachaConfig;

/// <summary>
/// 신규 특수 기계 (2026-12-03)
///  - #16 회전판 크레인: 인형 기계(4집게)와 같은 흐름 + 오른쪽 필드의 원판이 천천히 회전.
///      조준(free_move) 중에는 원판 위 상품을 원판 각도에 맞춰 커네마틱으로 같이 돌리고(타이밍 게임),
///      하강부터는 물리로 전환되어 원판 마찰로 같이 실려 간다. 대기 중에는 멈춰 서버 저장 위치와 어긋나지 않게 한다.
///  - #17 기믹 크레인: 상품 JSON 의 "gimmick" (heavy / slippery / ball / dice / roly, 예전 tower) 에 따라 콜라이더·무게·마찰·모양이 다르다.
/// </summary>
public partial class CraneGame
{
    // ---- 회전판 ----
    bool ttOn;
    Vector3 ttCenterR;            // Rapier 좌표 (y 는 원판 윗면)
    float ttRadius = 1.18f, ttSpeed = 0.42f;
    float ttAngle;                // 원판 각도 (rad, Unity Y축 기준)
    float ttSpeedCur;             // 현재 각속도 (가감속)
    float ttAimRad;               // 이번 턴 조준 중에 돈 각도 (커네마틱 상품 회전용)
    Rigidbody ttRb;

    void ConfigureSpecial(JObject o)
    {
        ttOn = false;
        if (o["turntable"] is JObject t)
        {
            ttOn = true;
            ttCenterR = new Vector3(F(t["cx"], 0.56f), F(t["top"], 0.05f), F(t["cz"], -0.12f));
            ttRadius = F(t["r"], 1.18f);
            ttSpeed = F(t["speed"], 0.42f);
        }
        ttAngle = 0f; ttSpeedCur = 0f; ttAimRad = 0f;
    }

    void BuildTurntable()
    {
        ttRb = null;
        if (!ttOn || !IsPlush) return;
        const float thick = 0.04f;
        var g = new GameObject("Turntable") { layer = L_STAGE };
        g.transform.SetParent(stageRoot, false);
        g.transform.position = R(new Vector3(ttCenterR.x, ttCenterR.y - thick / 2f, ttCenterR.z));
        ttRb = g.AddComponent<Rigidbody>();
        ttRb.isKinematic = true;
        ttRb.interpolation = RigidbodyInterpolation.Interpolate;

        var cc = new GameObject("Disc Collider") { layer = L_STAGE };
        cc.transform.SetParent(g.transform, false);
        cc.transform.localScale = new Vector3(ttRadius * 2f, thick, ttRadius * 2f);
        var mc = cc.AddComponent<MeshCollider>();
        mc.sharedMesh = MeshGen.ColliderCylinder; mc.convex = true; mc.sharedMaterial = PM(0.85f, 0f);

        // 비주얼 (원판 자식 → 같이 회전): 보라 원판 + 방사형 줄무늬 + 테두리 네온 + 가운데 허브
        var disc = Std("#6d28d9", 0.2f, 0.45f, "#4c1d95", 0.25f);
        var stripe = Std("#c4b5fd", 0f, 0.5f, "#a78bfa", 0.7f);
        var rim = Std("#f0abfc", 0f, 0.4f, "#e879f9", 1.6f);
        var hub = Std("#fde047", 0.3f, 0.3f, "#facc15", 1.2f);
        V(g.transform, MeshGen.Cylinder(ttRadius, ttRadius, thick, 64), disc, Vector3.zero, name: "Disc");
        for (int i = 0; i < 6; i++)
        {
            var rot = Quaternion.Euler(0, i * 30f, 0);
            V(g.transform, MeshGen.BoxSingle(ttRadius * 2f - 0.08f, 0.006f, 0.05f), stripe, new Vector3(0, thick / 2f + 0.002f, 0), rot, name: "Stripe");
        }
        V(g.transform, MeshGen.Torus(ttRadius, 0.018f, 8, 72), rim, new Vector3(0, thick / 2f, 0), Quaternion.Euler(90f, 0, 0), name: "Rim");
        V(g.transform, MeshGen.Cylinder(0.12f, 0.12f, thick + 0.03f, 24), hub, Vector3.zero, name: "Hub");
        // 원판 아래 받침 (고정)
        V(stageVis, MeshGen.Cylinder(ttRadius + 0.05f, ttRadius + 0.05f, 0.02f, 64), Std("#1e1b4b", 0.4f, 0.4f), new Vector3(ttCenterR.x, 0.005f, ttCenterR.z), name: "Turntable Base");
    }

    bool TtOnDisc(Vector3 posR)
    {
        var d = new Vector2(posR.x - ttCenterR.x, posR.z - ttCenterR.z);
        return d.magnitude < ttRadius - 0.04f && posR.y < ttCenterR.y + 0.7f && posR.y > ttCenterR.y - 0.1f;
    }

    /// 조준 중 원판 위 상품의 커네마틱 자세 (턴 시작 자세를 원판 중심으로 ttAimRad 만큼 회전)
    bool TtAimPose(Prize p, out Vector3 pu, out Quaternion qu)
    {
        pu = R(p.startPosR); qu = RQ(p.startRotR).normalized;
        if (!ttOn || !ttRb || !TtOnDisc(p.startPosR)) return false;
        var c = R(ttCenterR);
        var q = Quaternion.Euler(0f, ttAimRad * Mathf.Rad2Deg, 0f);
        pu = c + q * (pu - c);
        qu = (q * qu).normalized;
        return true;
    }

    void TurntableStep(float dt)
    {
        if (!ttOn || !ttRb) return;
        bool aiming = AimPhases.Contains(phase);
        // 조준~놓기까지 회전, 안정화(settling)부터 감속 정지 → 끝난 자리가 서버에 저장된다. 관전/리플레이 중에는 계속 회전.
        bool run = spectating || (aiming && phase != "idle") || (AutoPhases.Contains(phase) && phase != "settling");
        ttSpeedCur = Mathf.MoveTowards(ttSpeedCur, run ? ttSpeed : 0f, ttSpeed * 2.2f * dt);
        if (ttSpeedCur <= 0f) return;
        float step = ttSpeedCur * dt;
        ttAngle += step;
        ttRb.MoveRotation(Quaternion.Euler(0f, ttAngle * Mathf.Rad2Deg, 0f));
        if (aiming && !spectating)
        {
            ttAimRad += step;
            foreach (var p in prizes.Values)
            {
                if (!p.rb || !p.rb.isKinematic || p.startRotR == default) continue;
                if (TtAimPose(p, out var pu, out var qu)) { p.rb.MovePosition(pu); p.rb.MoveRotation(qu); }
            }
        }
    }

    // ---- 기믹 상품 ----
    /// heavy: 강철 상자(아주 무거움) · slippery: 얼음 상자(마찰 거의 없음) · ball: 굴러가는 공 · tower: 쌓인 블록
    void BuildGimmickPrize(GameObject g, Transform vis, Rigidbody rb, string gm, Vector3 dims)
    {
        switch (gm)
        {
            case "ball":
            {
                float r = dims.x * 0.5f;
                var sc = g.AddComponent<SphereCollider>();
                sc.radius = r; sc.sharedMaterial = PM(0.32f, 0.62f);   // 2026-12-04: 덜 잡히고 통통 튐
                rb.mass = 0.30f;
                rb.linearDamping = 0.06f; rb.angularDamping = 0.18f;
                rb.centerOfMass = Vector3.zero;
                V(vis, MeshGen.Sphere(r, 28, 18), Std("#22c55e", 0.05f, 0.35f), Vector3.zero, name: "Ball");
                V(vis, MeshGen.Torus(r * 1.002f, 0.022f, 8, 40), Std("#fef08a", 0f, 0.4f, "#facc15", 0.9f), Vector3.zero, name: "Ball Band");
                V(vis, MeshGen.Torus(r * 1.002f, 0.022f, 8, 40), Std("#f0fdf4", 0f, 0.4f), Vector3.zero, Quaternion.Euler(90f, 0, 0), name: "Ball Band 2");
                break;
            }
            case "heavy":
            {
                var bc = g.AddComponent<BoxCollider>();
                bc.size = dims; bc.sharedMaterial = PM(0.45f, 0f);
                rb.mass = 2.6f;   // 2026-12-04 2.1→2.6: 인형(약 0.3~0.5)보다 훨씬 무거움 → 4집게가 들다가 자주 놓침
                rb.centerOfMass = new Vector3(0f, -dims.y * 0.2f, 0f);
                rb.linearDamping = 0.3f; rb.angularDamping = 0.6f;
                V(vis, MeshGen.BoxSingle(dims.x, dims.y, dims.z), Std("#475569", 0.85f, 0.32f), Vector3.zero, name: "Steel Box");
                var stripe = Std("#facc15", 0.1f, 0.5f, "#ca8a04", 0.35f);
                var dark = Std("#111827", 0.2f, 0.6f);
                for (int i = -2; i <= 2; i++)
                    V(vis, MeshGen.BoxSingle(dims.x + 0.004f, 0.045f, 0.06f), i % 2 == 0 ? stripe : dark, new Vector3(0, -dims.y * 0.32f, i * 0.1f), Quaternion.Euler(0, 0, 0), name: "Hazard");
                V(vis, MeshGen.BoxSingle(dims.x * 0.5f, 0.03f, dims.z * 0.5f), stripe, new Vector3(0, dims.y * 0.5f + 0.012f, 0), name: "Heavy Plate");
                break;
            }
            case "slippery":
            {
                var bc = g.AddComponent<BoxCollider>();
                bc.size = dims; bc.sharedMaterial = PM(0.02f, 0f);   // 2026-12-04 0.04→0.02 (납작한 얼음판)
                rb.mass = 0.42f;
                rb.centerOfMass = Vector3.zero;
                rb.linearDamping = 0.08f; rb.angularDamping = 0.3f;
                var ice = Trans("#a5f3fc", 0.78f);
                ice.SetFloat("_Glossiness", 0.95f);
                V(vis, MeshGen.BoxSingle(dims.x, dims.y, dims.z), ice, Vector3.zero, name: "Ice Box");
                V(vis, MeshGen.BoxSingle(dims.x * 0.55f, dims.y * 0.55f, dims.z * 0.55f), Std("#e0f2fe", 0f, 0.2f, "#38bdf8", 0.9f), Vector3.zero, name: "Ice Core");
                break;
            }
            case "dice":
            {
                // 2026-12-04 꼬마 주사위: 아주 작고 가벼워 4집게 사이로 빠져나가기 쉽다
                var bc = g.AddComponent<BoxCollider>();
                bc.size = dims; bc.sharedMaterial = PM(0.22f, 0.25f);
                rb.mass = 0.2f;
                rb.centerOfMass = Vector3.zero;
                rb.linearDamping = 0.1f; rb.angularDamping = 0.25f;
                V(vis, MeshGen.BoxSingle(dims.x, dims.y, dims.z), Std("#f8fafc", 0.05f, 0.55f), Vector3.zero, name: "Dice");
                var pip = Std("#dc2626", 0f, 0.4f, "#b91c1c", 0.4f);
                float hx = dims.x * 0.5f + 0.003f, q = dims.x * 0.24f, pr = dims.x * 0.09f;
                V(vis, MeshGen.Sphere(pr, 10, 8), pip, new Vector3(0, hx, 0), name: "Pip");                       // 윗면 1
                V(vis, MeshGen.Sphere(pr, 10, 8), pip, new Vector3(hx, q, q), name: "Pip");                       // 옆면 2
                V(vis, MeshGen.Sphere(pr, 10, 8), pip, new Vector3(hx, -q, -q), name: "Pip");
                V(vis, MeshGen.Sphere(pr, 10, 8), pip, new Vector3(-q, q, hx), name: "Pip");                      // 앞면 3
                V(vis, MeshGen.Sphere(pr, 10, 8), pip, new Vector3(0, 0, hx), name: "Pip");
                V(vis, MeshGen.Sphere(pr, 10, 8), pip, new Vector3(q, -q, hx), name: "Pip");
                break;
            }
            case "roly":
            {
                // 2026-12-04 오뚝이: 둥근 캡슐 몸통 + 아주 낮은 무게중심 → 집게가 미끄러지고 놓치면 다시 일어선다
                var cc = g.AddComponent<CapsuleCollider>();
                cc.radius = dims.x * 0.5f; cc.height = dims.y; cc.direction = 1;
                cc.sharedMaterial = PM(0.2f, 0.1f);
                rb.mass = 0.85f;
                rb.centerOfMass = new Vector3(0f, -dims.y * 0.34f, 0f);
                rb.linearDamping = 0.25f; rb.angularDamping = 0.15f;
                float r = dims.x * 0.5f;
                var body = Std("#ef4444", 0.1f, 0.5f, "#b91c1c", 0.2f);
                V(vis, MeshGen.Sphere(r, 24, 16), body, new Vector3(0, -dims.y * 0.5f + r, 0), name: "Roly Body");
                V(vis, MeshGen.Cylinder(r, r, Mathf.Max(0.01f, dims.y - r * 2f), 24), body, new Vector3(0, 0, 0), name: "Roly Mid");
                V(vis, MeshGen.Sphere(r * 0.86f, 24, 16), Std("#fde68a", 0f, 0.6f), new Vector3(0, dims.y * 0.5f - r * 0.86f, 0), name: "Roly Face");
                var eye = Std("#111827", 0f, 0.4f);
                V(vis, MeshGen.Sphere(0.022f, 8, 6), eye, new Vector3(-0.055f, dims.y * 0.5f - r * 0.8f, r * 0.8f), name: "Eye");
                V(vis, MeshGen.Sphere(0.022f, 8, 6), eye, new Vector3(0.055f, dims.y * 0.5f - r * 0.8f, r * 0.8f), name: "Eye");
                break;
            }
            default: // tower
            {
                var bc = g.AddComponent<BoxCollider>();
                bc.size = dims; bc.sharedMaterial = PM(0.3f, 0f);   // 블록끼리 잘 미끄러져 두 개를 한 번에 들기 어렵게
                rb.mass = 0.62f;
                rb.centerOfMass = Vector3.zero;
                rb.linearDamping = 0.2f; rb.angularDamping = 0.4f;
                bool top = (int?)rb.GetComponent<PrizeData>()?.json?["seat"] == 4;
                var body = Std(top ? "#ef4444" : "#f59e0b", 0.05f, 0.4f);
                V(vis, MeshGen.BoxSingle(dims.x, dims.y, dims.z), body, Vector3.zero, name: "Tower Block");
                var edge = Std("#fff7ed", 0f, 0.4f, "#fdba74", 0.6f);
                V(vis, MeshGen.BoxSingle(dims.x + 0.006f, 0.03f, dims.z + 0.006f), edge, new Vector3(0, dims.y * 0.5f - 0.015f, 0), name: "Tower Edge");
                break;
            }
        }
    }
}
