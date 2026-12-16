using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;

/// <summary>
/// 🎱 로비 당구(포켓볼) 챌린지 (Unity 3D Rigidbody + PhysicsMaterial + 회전/슬립/포켓 낙하 물리)
///  - JsPoolStart {} → 로비를 숨기고 (멀리 떨어진 x=300) 당구대 위에서 내려다봄. 공 15개 삼각 배치, 큐 10번.
///  - JsPoolPointer "nx|ny|phase" (phase 0 누름 · 1 끌기 · 2 뗌): 누른 채 수구 뒤로 당기면 큐·조준선, 당긴 거리 = 세기, 떼면 샷.
///  - JsPoolExit
///  Emit: pool_state {pocketed, shots, left, moving, aiming} · pool_pot {pocketed, n} · pool_over {pocketed, shots, scratches}
/// </summary>
public partial class CraneGame
{
    static readonly Vector3 PL_O = new Vector3(300f, 0f, 0f);
    const float PL_HX = 1.1f, PL_HZ = 0.55f;          // 시각 테이블 면 반폭 (긴 쪽 = x)
    const float PL_PLAY_X = 1.076f, PL_PLAY_Z = 0.526f; // 고무 쿠션 내측 반사면 반폭
    const float PL_R = 0.03f;                           // 공 반지름 (30mm 스케일)
    const float PL_Y = 0.82f;                           // 슬레이트 윗면 높이
    const int PL_SHOTS = 10;
    const float PL_MAXV = 4.8f;                         // 최대 샷 속도 m/s (시원한 브레이크샷)
    const float PL_PULL = 0.55f;                        // 이만큼 당기면 최대 세기
    static readonly string[] PL_COLORS = { "#f8fafc", "#facc15", "#2563eb", "#dc2626", "#7c3aed", "#f97316", "#16a34a", "#7f1d1d", "#111827", "#fde047", "#60a5fa", "#f87171", "#a78bfa", "#fdba74", "#4ade80", "#b45309" };

    bool plMode, plOver, plMoving, plAiming, plPotThisShot, plScratch, plSavedPhysics;
    Transform plRoot, plCue, plGuide;
    int plShots, plPocketed, plScratches;
    float plEmitT, plIdleT, plMoveElapsed;
    double plStartReal;
    float plSavedBounceThresh, plSavedFixedDt;
    int plSavedSolverIter, plSavedSolverVel;
    Vector3 plPrevTarget; float plPrevYaw, plPrevPitch, plPrevDist;
    Vector2 plAimDir; float plAimPow;
    PhysicsMaterial plBallMat, plCushMat, plFeltMat, plLeatherMat;
    class PlBall
    {
        public int n;
        public Rigidbody rb;
        public SphereCollider col;
        public Transform t;
        public bool inPlay = true;
        public float sink;
    }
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

    void AddPoolBoxCollider(Transform parent, string name, Vector3 pos, Vector3 size, PhysicsMaterial mat)
    {
        var go = new GameObject(name);
        go.transform.SetParent(parent, false);
        go.transform.localPosition = pos;
        var bc = go.AddComponent<BoxCollider>();
        bc.size = size;
        bc.sharedMaterial = mat;
    }

    void AddPoolJawSphere(Transform parent, Vector3 pos, float radius, PhysicsMaterial mat)
    {
        var go = new GameObject("JawKnuckle");
        go.transform.SetParent(parent, false);
        go.transform.localPosition = pos;
        var sc = go.AddComponent<SphereCollider>();
        sc.radius = radius;
        sc.sharedMaterial = mat;
    }

    void BuildPoolPhysicsColliders(Transform r)
    {
        var colRoot = new GameObject("Pool Physics").transform;
        colRoot.SetParent(r, false);

        // 당구공·고무쿠션·워스티드 천·포켓 가죽 재질
        plBallMat = new PhysicsMaterial("PoolBallMat")
        {
            bounciness = 0.94f,
            dynamicFriction = 0.02f,
            staticFriction = 0.02f,
            bounceCombine = PhysicsMaterialCombine.Maximum,
            frictionCombine = PhysicsMaterialCombine.Minimum,
        };
        plCushMat = new PhysicsMaterial("PoolCushionMat")
        {
            bounciness = 0.82f,
            dynamicFriction = 0.05f,
            staticFriction = 0.05f,
            bounceCombine = PhysicsMaterialCombine.Maximum,
            frictionCombine = PhysicsMaterialCombine.Minimum,
        };
        // 천 바닥 PhysX 마찰은 0으로 두어 PoolFixedUpdate 의 순수 당구 슬립/롤링 물리와 이중 감속 충돌을 방지
        plFeltMat = new PhysicsMaterial("PoolFeltMat")
        {
            bounciness = 0f,
            dynamicFriction = 0f,
            staticFriction = 0f,
            bounceCombine = PhysicsMaterialCombine.Minimum,
            frictionCombine = PhysicsMaterialCombine.Minimum,
        };
        plLeatherMat = new PhysicsMaterial("PoolLeatherMat")
        {
            bounciness = 0f,
            dynamicFriction = 0.35f,
            staticFriction = 0.35f,
            bounceCombine = PhysicsMaterialCombine.Minimum,
            frictionCombine = PhysicsMaterialCombine.Maximum,
        };

        // 1) 슬레이트 상판 (6개 포켓 구멍 자리는 비워두어 실제로 중력으로 빠짐)
        AddPoolBoxCollider(colRoot, "SlateCenter", new Vector3(0f, 0.80f, 0f), new Vector3(2.00f, 0.04f, 0.97f), plFeltMat);
        foreach (float sx in new[] { -1f, 1f })
            AddPoolBoxCollider(colRoot, "SlateEndApron", new Vector3(sx * 1.055f, 0.80f, 0f), new Vector3(0.11f, 0.04f, 0.90f), plFeltMat);
        foreach (float sx in new[] { -1f, 1f })
            foreach (float sz in new[] { -1f, 1f })
                AddPoolBoxCollider(colRoot, "SlateSideApron", new Vector3(sx * 0.535f, 0.80f, sz * 0.5175f), new Vector3(0.93f, 0.04f, 0.065f), plFeltMat);

        // 2) 고무 쿠션 벽 (내측 면이 정확히 ±PL_PLAY_X / ±PL_PLAY_Z 에 일치)
        foreach (float sx in new[] { -1f, 1f })
            AddPoolBoxCollider(colRoot, "CushionEnd", new Vector3(sx * (PL_PLAY_X + 0.032f), PL_Y + 0.04f, 0f), new Vector3(0.064f, 0.12f, 0.91f), plCushMat);

        foreach (float sx in new[] { -1f, 1f })
            foreach (float sz in new[] { -1f, 1f })
                AddPoolBoxCollider(colRoot, "CushionRail", new Vector3(sx * 0.534f, PL_Y + 0.04f, sz * (PL_PLAY_Z + 0.032f)), new Vector3(0.936f, 0.12f, 0.064f), plCushMat);

        // 3) 포켓 입구 둥근 고무 턱(Knuckle)
        foreach (float sz in new[] { -1f, 1f })
        {
            foreach (float sx in new[] { -1f, 1f })
                AddPoolJawSphere(colRoot, new Vector3(sx * 0.068f, PL_Y + PL_R, sz * (PL_PLAY_Z + 0.024f)), 0.018f, plCushMat);
            foreach (float sx in new[] { -1f, 1f })
            {
                AddPoolJawSphere(colRoot, new Vector3(sx * 1.004f, PL_Y + PL_R, sz * (PL_PLAY_Z + 0.022f)), 0.018f, plCushMat);
                AddPoolJawSphere(colRoot, new Vector3(sx * (PL_PLAY_X + 0.022f), PL_Y + PL_R, sz * 0.452f), 0.018f, plCushMat);
            }
        }

        // 4) 포켓 외곽 가죽 가드 & 하단 바스켓 (무탄성 가죽 재질 + 포켓 판정선 바깥에 배치해 튕겨 나오지 않음)
        foreach (float sx in new[] { -1f, 1f })
            AddPoolBoxCollider(colRoot, "OuterGuardX", new Vector3(sx * (PL_HX + 0.11f), PL_Y + 0.04f, 0f), new Vector3(0.04f, 0.18f, PL_HZ * 2f + 0.28f), plLeatherMat);
        foreach (float sz in new[] { -1f, 1f })
            AddPoolBoxCollider(colRoot, "OuterGuardZ", new Vector3(0f, PL_Y + 0.04f, sz * (PL_HZ + 0.11f)), new Vector3(PL_HX * 2f + 0.28f, 0.18f, 0.04f), plLeatherMat);
        AddPoolBoxCollider(colRoot, "PocketCatcherFloor", new Vector3(0f, PL_Y - 0.18f, 0f), new Vector3(PL_HX * 2f + 0.30f, 0.04f, PL_HZ * 2f + 0.30f), plLeatherMat);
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

        // PhysX 정밀도 및 120Hz 고정 스텝 조정 (브레이크샷 터널링 방지 & 느린 공 반발 유지)
        plSavedBounceThresh = Physics.bounceThreshold;
        plSavedSolverIter = Physics.defaultSolverIterations;
        plSavedSolverVel = Physics.defaultSolverVelocityIterations;
        plSavedFixedDt = Time.fixedDeltaTime;
        plSavedPhysics = true;
        Physics.bounceThreshold = 0.03f;
        Physics.defaultSolverIterations = 12;
        Physics.defaultSolverVelocityIterations = 8;
        Time.fixedDeltaTime = 1f / 120f;

        plRoot = new GameObject("Pool Arena").transform;
        plRoot.position = PL_O;
        var r = plRoot;
        V(r, MeshGen.BoxSingle(9f, 0.1f, 7f), Std("#1c1917", 0f, 0.85f), new Vector3(0, -0.05f, 0), name: "Floor");
        V(r, MeshGen.BoxSingle(9f, 4f, 0.2f), Std("#3b0764", 0.1f, 0.8f), new Vector3(0, 2f, 3.4f), name: "Back Wall");
        BuildPoolTableModel(r, PL_HX * 2f, PL_HZ * 2f);
        BuildPoolPhysicsColliders(r);

        // 당구장 조명 (긴 램프)
        var key = new GameObject("Pool Key").AddComponent<Light>();
        key.transform.SetParent(r, false); key.type = LightType.Spot; key.spotAngle = 95f; key.range = 4f; key.intensity = 2.4f; key.color = Hex("#fff7e0");
        key.transform.localPosition = new Vector3(0, 1.95f, 0); key.transform.rotation = Quaternion.Euler(90f, 0, 0);
        var fill = new GameObject("Pool Fill").AddComponent<Light>();
        fill.transform.SetParent(r, false); fill.type = LightType.Directional; fill.intensity = 0.55f; fill.transform.rotation = Quaternion.Euler(60f, 30f, 0);

        plPockets = new[]
        {
            new Vector2(-PL_HX + 0.005f, -PL_HZ + 0.005f), new Vector2(0f, -PL_HZ + 0.002f), new Vector2(PL_HX - 0.005f, -PL_HZ + 0.005f),
            new Vector2(-PL_HX + 0.005f,  PL_HZ - 0.005f), new Vector2(0f,  PL_HZ - 0.002f), new Vector2(PL_HX - 0.005f,  PL_HZ - 0.005f),
        };
        // 공: 수구는 헤드 스팟, 15개는 풋 스팟에 촘촘한 삼각형 랙 (8번은 정중앙)
        int[] order = { 1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15 };
        var spots = new List<Vector2>();
        float foot = PL_HX / 2f, dx = PL_R * 2f * 0.8661f + 0.0008f;
        for (int row = 0; row < 5; row++)
            for (int k = 0; k <= row; k++)
                spots.Add(new Vector2(foot + row * dx, (k - row / 2f) * (PL_R * 2f + 0.0008f)));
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
        var baseCol = n == 0 ? "#f8fafc" : PL_COLORS[n];
        var go = V(plRoot, MeshGen.Sphere(PL_R, 18, 14), Std(baseCol, 0.12f, 0.22f), new Vector3(p.x, PL_Y + PL_R, p.y), name: "Ball " + n);
        var t = go.transform;
        if (n >= 9) V(t, MeshGen.Sphere(PL_R * 1.006f, 18, 10), Std("#1e293b", 0.1f, 0.35f), Vector3.zero, scale: new Vector3(0.28f, 1f, 1f), name: "Stripe");
        if (n == 8) V(t, MeshGen.Sphere(PL_R * 0.42f, 10, 8), Std("#facc15", 0f, 0.4f), new Vector3(0, PL_R * 0.72f, 0), name: "Eight Dot");

        var sc = go.AddComponent<SphereCollider>();
        sc.radius = PL_R;
        sc.sharedMaterial = plBallMat;

        var rb = go.AddComponent<Rigidbody>();
        rb.mass = 0.17f; // 국제 표준 당구공 170g
        rb.linearDamping = 0.06f;
        rb.angularDamping = 0.22f;
        rb.maxAngularVelocity = 260f; // 고속 회전 구름(v / R ≈ 160 rad/s) 허용
        rb.sleepThreshold = 0.0005f;
        rb.interpolation = RigidbodyInterpolation.Interpolate;
        rb.collisionDetectionMode = CollisionDetectionMode.ContinuousDynamic;
        rb.solverIterations = 12;
        rb.solverVelocityIterations = 8;

        plBalls.Add(new PlBall { n = n, rb = rb, col = sc, t = t });
    }

    PlBall PlCueBall => plBalls.Count > 0 ? plBalls[0] : null;

    Vector2 PlPos2D(PlBall b)
    {
        if (!b.rb) return Vector2.zero;
        var lp = b.rb.position - PL_O;
        return new Vector2(lp.x, lp.z);
    }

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
        var cbp = PlPos2D(cb);
        var back = q - cbp; // 수구에서 손가락 쪽 = 큐가 놓이는 쪽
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
        var cbp = PlPos2D(cb);
        var d3 = new Vector3(plAimDir.x, 0, plAimDir.y);
        float back = 0.04f + plAimPow * 0.22f;
        plCue.gameObject.SetActive(true);
        plCue.localPosition = new Vector3(cbp.x, PL_Y + PL_R + 0.012f, cbp.y) - d3 * back;
        plCue.localRotation = Quaternion.LookRotation(d3, Vector3.up) * Quaternion.Euler(4f, 0, 0);
        // 조준선: 처음 닿는 곳(공 또는 쿠션)까지만
        float len = PlRayLen(cbp, plAimDir);
        plGuide.gameObject.SetActive(true);
        plGuide.localScale = new Vector3(1f, 1f, len);
        plGuide.localPosition = new Vector3(cbp.x, PL_Y + 0.003f, cbp.y) + d3 * (len / 2f);
        plGuide.localRotation = Quaternion.LookRotation(d3, Vector3.up);
        if (Time.frameCount % 6 == 0) PlEmit();
    }

    float PlRayLen(Vector2 o, Vector2 d)
    {
        float best = 3f;
        for (int i = 1; i < plBalls.Count; i++)
        {
            var b = plBalls[i]; if (!b.inPlay) continue;
            var bp = PlPos2D(b);
            var m = bp - o; float t = Vector2.Dot(m, d); if (t <= 0f) continue;
            float h2 = m.sqrMagnitude - t * t, R2 = 4f * PL_R * PL_R;
            if (h2 > R2) continue;
            best = Mathf.Min(best, t - Mathf.Sqrt(R2 - h2));
        }
        float tx = d.x > 0 ? (PL_PLAY_X - PL_R - o.x) / d.x : d.x < 0 ? (-PL_PLAY_X + PL_R - o.x) / d.x : 9f;
        float tz = d.y > 0 ? (PL_PLAY_Z - PL_R - o.y) / d.y : d.y < 0 ? (-PL_PLAY_Z + PL_R - o.y) / d.y : 9f;
        return Mathf.Clamp(Mathf.Min(best, tx, tz), 0.02f, 3f);
    }

    void PlShoot(Vector2 dir, float pow)
    {
        var cb = PlCueBall;
        if (cb == null || !cb.rb) return;
        float speed = 0.25f + Mathf.Pow(pow, 1.15f) * (PL_MAXV - 0.25f);
        foreach (var b in plBalls) if (b.inPlay && b.rb) b.rb.WakeUp();
        // 실제 큐 타격: 수구는 초기 선속도로 미끄러지며 전진하고(약간의 상단 탑스핀 20%), 천 마찰로 자연 구름 전환
        cb.rb.linearVelocity = new Vector3(dir.x * speed, 0f, dir.y * speed);
        cb.rb.angularVelocity = new Vector3(dir.y * speed / PL_R * 0.20f, 0f, -dir.x * speed / PL_R * 0.20f);
        plShots++; plMoving = true; plPotThisShot = false; plScratch = false; plIdleT = 0f; plMoveElapsed = 0f;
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
        if (plSavedPhysics)
        {
            Physics.bounceThreshold = plSavedBounceThresh;
            Physics.defaultSolverIterations = plSavedSolverIter;
            Physics.defaultSolverVelocityIterations = plSavedSolverVel;
            if (plSavedFixedDt > 0.001f) Time.fixedDeltaTime = plSavedFixedDt;
            plSavedPhysics = false;
        }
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

    void PlPot(PlBall b)
    {
        if (!b.inPlay) return;
        b.inPlay = false;
        b.sink = 0.35f;
        if (b.col) b.col.enabled = false;
        if (b.rb)
        {
            b.rb.useGravity = false;
            b.rb.linearVelocity = new Vector3(0f, -0.55f, 0f);
            b.rb.angularVelocity = Vector3.zero;
        }
        if (b.n == 0) { plScratch = true; plScratches++; return; }
        plPocketed++; plPotThisShot = true;
        Emit("pool_pot", new JObject { ["pocketed"] = plPocketed, ["n"] = b.n });
        PlEmit();
    }

    /// 수구를 헤드 스팟 근처 빈 곳에 다시 놓기
    void PlRespotCue()
    {
        var cb = PlCueBall;
        if (cb == null || !cb.rb) return;
        var spot = new Vector2(-PL_HX / 2f, 0f);
        for (int k = 0; k < 40; k++)
        {
            var c = spot + new Vector2(-(k / 8) * 0.07f, ((k % 8) - 3.5f) * 0.07f * (k == 0 ? 0f : 1f));
            bool free = true;
            for (int i = 1; i < plBalls.Count; i++)
            {
                if (plBalls[i].inPlay && (PlPos2D(plBalls[i]) - c).sqrMagnitude < 4.4f * PL_R * PL_R) { free = false; break; }
            }
            if (free) { spot = c; break; }
        }
        cb.inPlay = true; cb.sink = 0f;
        cb.t.gameObject.SetActive(true);
        cb.t.localScale = Vector3.one;
        if (cb.col) cb.col.enabled = true;
        cb.rb.isKinematic = false;
        cb.rb.useGravity = true;
        cb.rb.position = PL_O + new Vector3(spot.x, PL_Y + PL_R, spot.y);
        cb.rb.rotation = Quaternion.identity;
        cb.rb.linearVelocity = Vector3.zero;
        cb.rb.angularVelocity = Vector3.zero;
        cb.rb.WakeUp();
    }

    /// Unity FixedUpdate에서 실행: 천(Cloth) 슬라이딩→자연 구름 마찰·감속 및 포켓 낙하 감지
    void PoolFixedUpdate(float dt)
    {
        if (!plMode || !plRoot) return;
        const float MU_SLIDE = 0.21f * 9.81f; // 천 위 슬라이딩 마찰 가속도 (m/s^2)
        const float ROLL_DEC = 0.28f;         // 자연 구름 저항 (tournament worsted cloth)

        for (int i = 0; i < plBalls.Count; i++)
        {
            var b = plBalls[i];
            if (!b.inPlay || !b.rb) continue;

            var lp = b.rb.position - PL_O;
            var v = b.rb.linearVelocity;
            var w = b.rb.angularVelocity;

            // 포켓 입구 원 내 진입 또는 구멍 낙하 즉시 포켓 처리 (무한 정지 교착·재튀김 방지)
            bool inPocketHole = false;
            if (plPockets != null)
            {
                for (int pk = 0; pk < plPockets.Length; pk++)
                {
                    float pr = (pk == 1 || pk == 4) ? 0.056f : 0.064f;
                    float dxP = lp.x - plPockets[pk].x, dzP = lp.z - plPockets[pk].y;
                    if (dxP * dxP + dzP * dzP <= pr * pr) { inPocketHole = true; break; }
                }
            }
            if (inPocketHole || lp.y < PL_Y + PL_R - 0.012f || Mathf.Abs(lp.x) > PL_HX + 0.01f || Mathf.Abs(lp.z) > PL_HZ + 0.01f)
            {
                PlPot(b);
                continue;
            }

            // 슬레이트 위 이음새 튐 방지 (수직 상승 속도만 억제, 포켓 낙하는 허용)
            if (v.y > 0f) v.y = 0f;

            var vXZ = new Vector2(v.x, v.z);
            float sp = vXZ.magnitude;
            if (sp < 0.012f && new Vector2(w.x, w.z).sqrMagnitude < 0.25f)
            {
                b.rb.linearVelocity = Vector3.zero;
                b.rb.angularVelocity = new Vector3(0f, w.y * 0.8f, 0f);
                continue;
            }

            // 실제 당구 물리: 미끄럼(Sliding) 상태일 때는 접지점 마찰이 선속도를 줄이고 구름 회전(ω_roll)을 가속,
            // 접지 속도가 0이 되면 자연 구름(Pure Rolling)으로 전환되어 일정하게 감속
            Vector2 wRoll = new Vector2(v.z / PL_R, -v.x / PL_R);
            Vector2 wCur = new Vector2(w.x, w.z);
            Vector2 wSlip = wRoll - wCur;
            float slipSp = wSlip.magnitude * PL_R;

            if (slipSp > 0.04f)
            {
                Vector2 slipDir = wSlip / wSlip.magnitude; // = cross(up, v_slip) 방향
                // 지면 접촉 속도 v_c = v_XZ - (-w_z*R, w_x*R) = (wRoll - wCur) * R 의 회전축 직교 방향
                Vector2 dvDir = new Vector2(-slipDir.y, slipDir.x); // 선속도 변화 방향
                float dvMag = Mathf.Min(MU_SLIDE * dt, slipSp * (2f / 7f));
                vXZ -= dvDir * dvMag;
                float dwMag = (2.5f * dvMag) / PL_R;
                wCur += slipDir * dwMag;
            }
            else if (sp > 0f)
            {
                float newSp = Mathf.Max(0f, sp - ROLL_DEC * dt);
                vXZ = newSp > 0f ? vXZ * (newSp / sp) : Vector2.zero;
                wCur = new Vector2(vXZ.y / PL_R, -vXZ.x / PL_R);
            }

            float nextSpinY = w.y * Mathf.Exp(-2.2f * dt);
            b.rb.linearVelocity = new Vector3(vXZ.x, v.y, vXZ.y);
            b.rb.angularVelocity = new Vector3(wCur.x, nextSpinY, wCur.y);
        }
    }

    void PoolTick(float dt)
    {
        if (!plMode || !plRoot) return;
        if (plMoving)
        {
            plMoveElapsed += dt;
            bool any = false;
            foreach (var b in plBalls)
            {
                if (!b.inPlay || !b.rb) continue;
                var v = b.rb.linearVelocity;
                if (v.sqrMagnitude > 4e-4f) { any = true; break; }
            }
            plIdleT = any ? 0f : plIdleT + dt;
            if (plIdleT > 0.18f || plMoveElapsed > 8.5f)
            {
                foreach (var b in plBalls)
                {
                    if (b.inPlay && b.rb)
                    {
                        b.rb.linearVelocity = Vector3.zero;
                        b.rb.angularVelocity = Vector3.zero;
                        b.rb.position = new Vector3(b.rb.position.x, PL_O.y + PL_Y + PL_R, b.rb.position.z);
                    }
                }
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
        // 포켓에 빠진 공만 자연스럽게 아래로 가라앉으며 사라짐 (살아 있는 공은 Unity Rigidbody Transform이 직접 구동)
        foreach (var b in plBalls)
        {
            if (!b.t || b.inPlay) continue;
            if (b.sink > 0f)
            {
                b.sink -= dt;
                b.t.localScale = Vector3.one * Mathf.Clamp01(b.sink / 0.35f);
                if (b.sink <= 0f)
                {
                    if (b.rb)
                    {
                        b.rb.linearVelocity = Vector3.zero;
                        b.rb.angularVelocity = Vector3.zero;
                        b.rb.isKinematic = true;
                    }
                    b.t.gameObject.SetActive(false);
                }
            }
        }
        plEmitT -= dt;
        if (plEmitT <= 0f) { plEmitT = 0.4f; if (!plAiming) PlEmit(); }
    }
}
