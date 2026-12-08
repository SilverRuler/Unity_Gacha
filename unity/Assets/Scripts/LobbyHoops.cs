using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;

/// <summary>
/// 🏀 로비 농구 슈팅 머신 (2026-12-06)
///  - JsHoopsStart {} → 로비를 숨기고 (멀리 떨어진 z=200) 농구 기계 앞으로. 3초 카운트다운 후 30초.
///  - JsHoopsShoot "dx|dy" : 위로 튕기는(플릭) 방향·길이 (화면 높이 기준). 똑바로 위로, 알맞은 세기면 골.
///  - JsHoopsExit
///  Emit: hoops_state {score, made, shots, left, phase} · hoops_over {score, made, shots}
///  공은 Unity 물리(Rigidbody). 골 판정: 공 중심이 림 높이를 위→아래로 지날 때 림 안쪽이면 득점.
/// </summary>
public partial class CraneGame
{
    static readonly Vector3 HP_O = new Vector3(0f, 0f, 200f);
    const float HP_RIM_R = 0.3f, HP_BALL_R = 0.1f, HP_RIM_Y = 1.95f, HP_RIM_Z = 2.5f, HP_GAME = 30f;
    const float HP_IDEAL = 0.3f; // 알맞은 플릭 길이 (화면 높이의 30%)
    bool hpMode, hpOver;
    Transform hpRoot;
    float hpT, hpCool, hpEmitT;
    double hpStartReal; // 12-08 실제 시각 기준 (다른 탭에 가도 시간이 흐름)
    int hpScore, hpMade, hpShots;
    PhysicsMaterial hpBallMat, hpRimMat;
    Material hpBallVis;
    class HpBall { public Rigidbody rb; public float prevY; public bool scored; public float life; }
    readonly List<HpBall> hpBalls = new List<HpBall>();
    Vector3 hpPrevTarget; float hpPrevYaw, hpPrevPitch, hpPrevDist;
    Light hpGoalLight; float hpFlash;

    Vector3 HpRim => HP_O + new Vector3(0, HP_RIM_Y, HP_RIM_Z);
    Vector3 HpLaunch => HP_O + new Vector3(0, 1.05f, 0.3f);

    GameObject HpBox(Transform p, Vector3 size, Vector3 pos, Quaternion rot, Material m, bool collider, string name, PhysicsMaterial pm = null)
    {
        var g = V(p, MeshGen.BoxSingle(size.x, size.y, size.z), m, pos, rot, name: name);
        if (collider) { var c = g.AddComponent<BoxCollider>(); c.size = size; if (pm) c.sharedMaterial = pm; }
        return g;
    }

    public void JsHoopsStart(string json)
    {
        if (!lobbyMode) return;
        if (roomMode) JsRoomExit();
        HoopsTeardown();
        hpMode = true; hpOver = false; hpT = -3f; hpStartReal = Time.realtimeSinceStartupAsDouble; hpScore = hpMade = hpShots = 0; hpCool = 0f; hpEmitT = 0f;
        hpPrevTarget = lbTargetGoal; hpPrevYaw = lbYawGoal; hpPrevPitch = lbPitchGoal; hpPrevDist = lbDistGoal;
        if (lobbyRoot) lobbyRoot.gameObject.SetActive(false);
        hpBallMat = new PhysicsMaterial("Ball") { bounciness = 0.62f, dynamicFriction = 0.4f, staticFriction = 0.4f, bounceCombine = PhysicsMaterialCombine.Maximum };
        hpRimMat = new PhysicsMaterial("Rim") { bounciness = 0.45f, dynamicFriction = 0.3f, staticFriction = 0.3f };
        hpBallVis = Std("#ea580c", 0.05f, 0.6f);

        hpRoot = new GameObject("Hoops Arena").transform;
        hpRoot.position = HP_O;
        var r = hpRoot;
        V(r, MeshGen.BoxSingle(8f, 0.1f, 8f), Std("#1c1917", 0f, 0.85f), new Vector3(0, -0.05f, 1.5f), name: "Floor");
        V(r, MeshGen.BoxSingle(8f, 4.5f, 0.2f), Std("#1e1b4b", 0.1f, 0.8f), new Vector3(0, 2.25f, 3.6f), name: "Back Wall");
        // 기계 몸체
        var body = Std("#7c2d12", 0.3f, 0.45f);
        var trim = Std("#f97316", 0.2f, 0.4f, "#f97316", 1.4f);
        var net = Trans("#e0f2fe", 0.12f);
        HpBox(r, new Vector3(1.6f, 0.7f, 0.5f), new Vector3(0, 0.35f, 0.15f), Quaternion.identity, body, true, "Front Base");
        HpBox(r, new Vector3(1.62f, 0.05f, 0.52f), new Vector3(0, 0.72f, 0.15f), Quaternion.identity, trim, false, "Front Trim");
        // 경사로 (뒤가 높아 공이 앞으로 굴러옴)
        float rampLen = 2.9f;
        HpBox(r, new Vector3(1.5f, 0.06f, rampLen), new Vector3(0, 0.62f, 1.85f), Quaternion.Euler(-5f, 0, 0), Std("#16a34a", 0f, 0.7f), true, "Ramp", hpBallMat);
        HpBox(r, new Vector3(1.5f, 0.18f, 0.06f), new Vector3(0, 0.78f, 0.42f), Quaternion.identity, trim, true, "Stopper");
        foreach (float s in new[] { -1f, 1f })
        {
            HpBox(r, new Vector3(0.06f, 2.6f, 3.0f), new Vector3(s * 0.78f, 1.95f, 1.9f), Quaternion.identity, net, true, "Side Net");
            HpBox(r, new Vector3(0.08f, 2.7f, 0.08f), new Vector3(s * 0.8f, 1.95f, 0.42f), Quaternion.identity, trim, false, "Post");
        }
        HpBox(r, new Vector3(1.6f, 0.06f, 3.0f), new Vector3(0, 3.25f, 1.9f), Quaternion.identity, net, true, "Roof Net");
        HpBox(r, new Vector3(1.6f, 2.7f, 0.06f), new Vector3(0, 1.95f, 3.38f), Quaternion.identity, body, true, "Back Panel");
        // 백보드 + 림 + 그물
        HpBox(r, new Vector3(1.3f, 0.85f, 0.05f), new Vector3(0, HP_RIM_Y + 0.28f, HP_RIM_Z + HP_RIM_R + 0.08f), Quaternion.identity, Std("#f8fafc", 0.1f, 0.3f), true, "Backboard", hpRimMat);
        V(r, MeshGen.BoxSingle(0.42f, 0.3f, 0.01f), Std("#ef4444", 0f, 0.5f, "#ef4444", 0.6f), new Vector3(0, HP_RIM_Y + 0.16f, HP_RIM_Z + HP_RIM_R + 0.05f), name: "Box");
        V(r, MeshGen.Torus(HP_RIM_R, 0.016f, 8, 32), Std("#f97316", 0.6f, 0.3f, "#ea580c", 0.6f), new Vector3(0, HP_RIM_Y, HP_RIM_Z), Quaternion.Euler(90f, 0, 0), name: "Rim");
        for (int i = 0; i < 16; i++)
        {
            float a = i * Mathf.PI * 2f / 16f;
            var rc = new GameObject("Rim Col"); rc.transform.SetParent(r, false);
            rc.transform.localPosition = new Vector3(Mathf.Cos(a) * HP_RIM_R, HP_RIM_Y, HP_RIM_Z + Mathf.Sin(a) * HP_RIM_R);
            var sc = rc.AddComponent<SphereCollider>(); sc.radius = 0.018f; sc.sharedMaterial = hpRimMat;
        }
        V(r, MeshGen.Cylinder(HP_RIM_R, HP_RIM_R * 0.65f, 0.34f, 16), Trans("#f8fafc", 0.35f), new Vector3(0, HP_RIM_Y - 0.17f, HP_RIM_Z), name: "Net");
        HpBox(r, new Vector3(0.08f, 0.08f, HP_RIM_R + 0.1f), new Vector3(0, HP_RIM_Y, HP_RIM_Z + HP_RIM_R / 2f + 0.06f), Quaternion.identity, Std("#94a3b8", 0.8f, 0.3f), false, "Rim Arm");
        // 조명
        var key = new GameObject("Hoops Key").AddComponent<Light>();
        key.transform.SetParent(r, false); key.type = LightType.Directional; key.intensity = 0.9f; key.color = Hex("#fff7ed");
        key.transform.rotation = Quaternion.Euler(50f, -20f, 0f);
        hpGoalLight = new GameObject("Hoops Goal").AddComponent<Light>();
        hpGoalLight.transform.SetParent(r, false); hpGoalLight.type = LightType.Point; hpGoalLight.range = 4f; hpGoalLight.intensity = 0f;
        hpGoalLight.transform.localPosition = new Vector3(0, HP_RIM_Y + 0.6f, HP_RIM_Z - 0.4f);
        // 카메라: 슛하는 사람 눈높이 뒤
        bool portrait = (float)Screen.width / Mathf.Max(1, Screen.height) < 1f;
        lbTarget = lbTargetGoal = HP_O + new Vector3(0, 1.55f, 1.5f);
        lbYaw = lbYawGoal = 0f;
        lbPitch = lbPitchGoal = 8f;
        lbDist = lbDistGoal = portrait ? 3.3f : 2.5f;
        lbFocusKey = null; lbFollow = false;
        HpEmit();
    }

    public void JsHoopsShoot(string s)
    {
        if (!hpMode || hpOver || hpT < 0f || hpT >= HP_GAME || hpCool > 0f) return;
        var p = (s ?? "").Split('|');
        if (p.Length < 2) return;
        float.TryParse(p[0], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out float dx);
        float.TryParse(p[1], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out float dy);
        if (dy < 0.05f) return; // 위로 튕겨야 슛
        hpCool = 0.35f;
        hpShots++;
        // 알맞은 세기로 똑바로 던지면 림 가운데로 들어가는 속도를 구하고, 플릭 오차만큼 어긋나게
        var from = HpLaunch;
        var to = HpRim + new Vector3(0, 0.03f, 0.02f);
        float D = to.z - from.z, H = to.y - from.y, th = 54f * Mathf.Deg2Rad, gg = -Physics.gravity.y;
        float v = Mathf.Sqrt(gg * D * D / (2f * Mathf.Cos(th) * Mathf.Cos(th) * (D * Mathf.Tan(th) - H)));
        float len = Mathf.Sqrt(dx * dx + dy * dy);
        float pw = Mathf.Clamp(len / HP_IDEAL, 0.6f, 1.5f);
        float speed = v * (1f + (pw - 1f) * 0.09f); // 12-06 쉽게: 세기 오차 영향 줄임
        float yawOff = Mathf.Clamp(Mathf.Atan2(dx, dy) * Mathf.Rad2Deg * 0.18f, -10f, 10f); // 12-06 쉽게: 좌우 오차 영향 줄임
        var dir = Quaternion.Euler(0, yawOff, 0) * new Vector3(0, Mathf.Sin(th), Mathf.Cos(th));
        var g = V(hpRoot, MeshGen.Sphere(HP_BALL_R, 16, 12), hpBallVis, hpRoot.InverseTransformPoint(from), name: "Ball");
        var col = g.AddComponent<SphereCollider>(); col.radius = HP_BALL_R; col.sharedMaterial = hpBallMat;
        var rb = g.AddComponent<Rigidbody>();
        rb.mass = 0.3f; rb.interpolation = RigidbodyInterpolation.Interpolate;
        rb.collisionDetectionMode = CollisionDetectionMode.ContinuousDynamic;
        rb.linearVelocity = dir * speed;
        rb.angularVelocity = new Vector3(-8f, 0, 0);
        hpBalls.Add(new HpBall { rb = rb, prevY = from.y, life = 0f });
        HpEmit();
    }

    public void JsHoopsExit()
    {
        if (!hpMode) return;
        HoopsTeardown();
        if (lobbyRoot) lobbyRoot.gameObject.SetActive(true);
        lbTargetGoal = hpPrevTarget; lbYawGoal = hpPrevYaw; lbPitchGoal = hpPrevPitch; lbDistGoal = hpPrevDist;
        lbTarget = lbTargetGoal; lbYaw = lbYawGoal; lbPitch = lbPitchGoal; lbDist = lbDistGoal;
    }

    void HoopsTeardown()
    {
        foreach (var b in hpBalls) if (b.rb) Destroy(b.rb.gameObject);
        hpBalls.Clear();
        if (hpRoot) Destroy(hpRoot.gameObject);
        hpRoot = null; hpMode = false;
    }

    void HpEmit()
    {
        Emit("hoops_state", new JObject
        {
            ["score"] = hpScore, ["made"] = hpMade, ["shots"] = hpShots,
            ["left"] = Mathf.Round(Mathf.Clamp(HP_GAME - hpT, 0f, HP_GAME) * 10f) / 10f,
            ["count"] = hpT < 0f ? Mathf.CeilToInt(-hpT) : 0,
            ["bonus"] = hpT >= HP_GAME - 10f,
        });
    }

    void HoopsTick(float dt)
    {
        if (!hpMode || !hpRoot) return;
        if (!hpOver)
        {
            hpT = (float)(Time.realtimeSinceStartupAsDouble - hpStartReal) - 3f; // 탭 전환으로 프레임이 멈춰도 실제 시간으로 계산
            hpCool -= dt;
            hpEmitT -= dt;
            if (hpEmitT <= 0f) { hpEmitT = 0.25f; HpEmit(); }
            if (hpT >= HP_GAME + 1.5f) // 마지막 공이 들어갈 시간
            {
                hpOver = true;
                HpEmit();
                Emit("hoops_over", new JObject { ["score"] = hpScore, ["made"] = hpMade, ["shots"] = hpShots });
            }
        }
        var rim = HpRim;
        for (int i = hpBalls.Count - 1; i >= 0; i--)
        {
            var b = hpBalls[i];
            if (!b.rb) { hpBalls.RemoveAt(i); continue; }
            b.life += dt;
            var p = b.rb.position;
            if (!b.scored && b.prevY > rim.y && p.y <= rim.y && b.rb.linearVelocity.y < 0f)
            {
                var hz = new Vector2(p.x - rim.x, p.z - rim.z);
                if (hz.magnitude < HP_RIM_R - 0.01f)
                {
                    b.scored = true;
                    hpMade++;
                    hpScore += hpT >= HP_GAME - 10f && hpT <= HP_GAME + 1.5f ? 3 : 2;
                    hpFlash = 0.8f;
                    HpEmit();
                    Emit("hoops_goal", new JObject { ["score"] = hpScore });
                }
            }
            b.prevY = p.y;
            if (b.life > 6f || p.y < HP_O.y - 1f) { Destroy(b.rb.gameObject); hpBalls.RemoveAt(i); }
        }
        if (hpGoalLight)
        {
            hpFlash = Mathf.Max(0f, hpFlash - dt);
            hpGoalLight.intensity = hpFlash * 5f;
            hpGoalLight.color = Color.HSVToRGB(Mathf.Repeat(Time.time * 1.3f, 1f), 0.7f, 1f);
        }
    }
}
