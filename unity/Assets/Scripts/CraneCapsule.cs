using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;
using static GachaConfig;

/// <summary>
/// 🎲 #15 캡슐토이 (Unity 3D 유한 풀 + 투명 유리 드럼 + 황금/무지개 레어도 시각화)
///  - 투명 유리 드럼 내부에 실제 남은 상품(제로투/나미/요르 포져)과 꽝 캡슐을 물리(Rigidbody) 구슬로 채움.
///  - 황금(gold) / 무지개(rainbow) 상품은 기존 크레인과 동일한 RareGlow(빛·테두리·회전 반짝이)가 드럼 안에서 바로 빛남.
///  - JsCapsuleSpin { pickedId, key, label, img, ring, rarity, won } → 핸들 회전 + 교반기 회전 + 해당 캡슐 배출 및 3D 개봉 연출.
/// </summary>
public partial class CraneGame
{
    const float CP_DRUM_Y = 1.04f;
    const float CP_DRUM_H = 1.38f;
    const float CP_DRUM_R = 0.72f;
    const float CP_BALL_R = 0.125f;

    string cpPhase = "idle"; // idle | spinning | drop | open
    float cpTimer;
    string cpSpinJson;
    JObject cpSpinObj;
    JArray cpDraws;
    int cpDrawIdx;
    JObject cpCurDraw;

    Transform cpHandlePivot, cpFlapPivot;
    Rigidbody cpPaddleRb;
    Transform cpShowcaseRoot, cpDropRoot, cpDropTop, cpDropBot, cpDropMedallion;
    float cpPaddleAngle;
    bool cpDoneEmitted;

    void ResetCapsuleState()
    {
        cpPhase = "idle";
        cpTimer = 0f;
        cpSpinJson = null;
        cpSpinObj = null;
        cpDraws = null;
        cpDrawIdx = 0;
        cpCurDraw = null;
        cpPaddleAngle = 0f;
        cpDoneEmitted = false;
        cpHandlePivot = null;
        cpFlapPivot = null;
        cpPaddleRb = null;
        cpShowcaseRoot = null;
        cpDropRoot = null;
        cpDropTop = null;
        cpDropBot = null;
        cpDropMedallion = null;
    }

    void BuildCapsuleStage()
    {
        ResetCapsuleState();
        var phys = new GameObject("Capsule Physics").transform;
        phys.SetParent(stageRoot, false);

        // 조명 (드럼 내부가 선명하고 반짝이게)
        var spot = new GameObject("Capsule Spot").AddComponent<Light>();
        spot.transform.SetParent(stageRoot, false);
        spot.type = LightType.Point; spot.range = 7f; spot.intensity = 2.6f; spot.color = Hex("#fff1f2");
        spot.transform.position = R(0, 2.75f, 1.35f);

        var topGlow = new GameObject("Drum Inner Light").AddComponent<Light>();
        topGlow.transform.SetParent(stageRoot, false);
        topGlow.type = LightType.Point; topGlow.range = 4.5f; topGlow.intensity = 1.7f; topGlow.color = Hex("#e0f2fe");
        topGlow.transform.position = R(0, 1.95f, 0.10f);

        var trayGlow = new GameObject("Tray Light").AddComponent<Light>();
        trayGlow.transform.SetParent(stageRoot, false);
        trayGlow.type = LightType.Point; trayGlow.range = 2.6f; trayGlow.intensity = 1.6f; trayGlow.color = Hex("#fde68a");
        trayGlow.transform.position = R(0, 0.42f, 1.05f);

        // 바닥 & 배경 (어두운 아케이드 존)
        V(stageVis, MeshGen.BoxSingle(6f, 0.1f, 6f), Std("#0f172a", 0.2f, 0.75f), new Vector3(0, -0.05f, 0), name: "Floor");
        V(stageVis, MeshGen.BoxSingle(5.6f, 3.8f, 0.12f), Std("#1e1b4b", 0.2f, 0.7f), new Vector3(0, 1.85f, -1.65f), name: "Back Wall");

        // 하단 머신 본체 (진분홍 아케이드 캐비닛)
        var bodyMat = Std("#be185d", 0.35f, 0.32f, "#9d174d", 0.18f);
        var darkBodyMat = Std("#831843", 0.45f, 0.36f);
        var chromeMat = Std("#e2e8f0", 0.88f, 0.16f);
        var goldTrimMat = Std("#facc15", 0.75f, 0.22f, "#eab308", 0.55f);
        var ledMat = Std("#f472b6", 0.2f, 0.3f, "#ec4899", 1.3f);

        V(stageVis, MeshGen.BoxSingle(1.56f, 1.00f, 1.48f), bodyMat, new Vector3(0, 0.50f, 0), name: "Cabinet Base");
        V(stageVis, MeshGen.BoxSingle(1.62f, 0.08f, 1.54f), darkBodyMat, new Vector3(0, 0.04f, 0), name: "Plinth");
        V(stageVis, MeshGen.BoxSingle(1.60f, 0.06f, 1.52f), goldTrimMat, new Vector3(0, 1.01f, 0), name: "Drum Collar");

        // 상단 투명 캡 (항공뷰에서 드럼 내부가 보이도록 투명 유리 캡 + 외곽 프레임) & 뒤쪽 네온 사인
        float drumTopY = CP_DRUM_Y + CP_DRUM_H;
        V(stageVis, MeshGen.Cylinder(CP_DRUM_R + 0.04f, CP_DRUM_R + 0.06f, 0.12f, 36), Trans("#fbcfe8", 0.12f), new Vector3(0, drumTopY + 0.06f, 0), name: "Drum Cap");
        V(stageVis, MeshGen.Torus(CP_DRUM_R + 0.055f, 0.028f, 10, 40), bodyMat, new Vector3(0, drumTopY + 0.11f, 0), Quaternion.Euler(90f, 0, 0), name: "Top Rim Frame");
        V(stageVis, MeshGen.Torus(CP_DRUM_R + 0.045f, 0.024f, 10, 40), goldTrimMat, new Vector3(0, drumTopY + 0.01f, 0), Quaternion.Euler(90f, 0, 0), name: "Top Rim");
        V(stageVis, MeshGen.Torus(CP_DRUM_R + 0.04f, 0.024f, 10, 40), goldTrimMat, new Vector3(0, CP_DRUM_Y + 0.01f, 0), Quaternion.Euler(90f, 0, 0), name: "Bottom Rim");
        V(stageVis, MeshGen.BoxSingle(1.06f, 0.22f, 0.10f), ledMat, new Vector3(0, drumTopY + 0.20f, -0.80f), name: "Top Sign");

        // 투명 유리 드럼 (안이 훤히 비침 + 물리 바닥/벽)
        V(stageVis, MeshGen.Cylinder(CP_DRUM_R + 0.015f, CP_DRUM_R + 0.015f, CP_DRUM_H, 36), Trans("#e0f2fe", 0.13f), new Vector3(0, CP_DRUM_Y + CP_DRUM_H * 0.5f, 0), name: "Glass Drum");
        // 드럼 바닥 (진한 슬레이트로 캡슐 대비 극대화)
        V(stageVis, MeshGen.Cylinder(CP_DRUM_R, CP_DRUM_R, 0.04f, 36), Std("#0f172a", 0.3f, 0.6f), new Vector3(0, CP_DRUM_Y - 0.02f, 0), name: "Drum Floor Vis");

        // 드럼 물리 바닥·천장·16면 다각형 원통 벽
        BoxCol(phys, new Vector3(0, CP_DRUM_Y - 0.04f, 0), new Vector3(CP_DRUM_R + 0.1f, 0.04f, CP_DRUM_R + 0.1f), null, 0.3f, 0.15f, L_STAGE, "Drum Floor");
        BoxCol(phys, new Vector3(0, drumTopY + 0.04f, 0), new Vector3(CP_DRUM_R + 0.1f, 0.04f, CP_DRUM_R + 0.1f), null, 0.2f, 0.1f, L_STAGE, "Drum Ceiling");
        int segsWall = 16;
        float wallR = CP_DRUM_R - 0.01f;
        float segW = wallR * Mathf.Tan(Mathf.PI / segsWall) + 0.04f;
        for (int i = 0; i < segsWall; i++)
        {
            float a = i * Mathf.PI * 2f / segsWall;
            var wc = new Vector3(Mathf.Cos(a) * (wallR + 0.03f), CP_DRUM_Y + CP_DRUM_H * 0.5f, Mathf.Sin(a) * (wallR + 0.03f));
            var wr = ThreeEuler(0f, -a, 0f);
            BoxCol(phys, wc, new Vector3(0.03f, CP_DRUM_H * 0.5f, segW), wr, 0.15f, 0.25f, L_STAGE, "Drum Wall");
        }

        // 내부 회전 교반기 (Kinematic Paddle — 핸들 돌릴 때 캡슐들을 물리적으로 섞어줌)
        var paddleGo = new GameObject("Capsule Paddle") { layer = L_STAGE };
        paddleGo.transform.SetParent(stageRoot, false);
        paddleGo.transform.position = R(0, CP_DRUM_Y + 0.16f, 0);
        cpPaddleRb = paddleGo.AddComponent<Rigidbody>();
        cpPaddleRb.isKinematic = true;
        cpPaddleRb.interpolation = RigidbodyInterpolation.Interpolate;
        for (int b = 0; b < 2; b++)
        {
            var barCol = new GameObject("Paddle Bar") { layer = L_STAGE };
            barCol.transform.SetParent(paddleGo.transform, false);
            barCol.transform.localRotation = Quaternion.Euler(0, b * 90f, 0);
            var bc = barCol.AddComponent<BoxCollider>();
            bc.size = new Vector3(CP_DRUM_R * 1.45f, 0.10f, 0.05f);
            bc.sharedMaterial = PM(0.25f, 0.35f);
            var bv = GameObject.CreatePrimitive(PrimitiveType.Cube);
            DestroyImmediate(bv.GetComponent<Collider>());
            bv.transform.SetParent(barCol.transform, false);
            bv.transform.localScale = bc.size;
            bv.GetComponent<MeshRenderer>().sharedMaterial = goldTrimMat;
        }

        // 전면 동전 투입구 & 가격판 & 회전 핸들 (z = +0.76f Three coords)
        V(stageVis, MeshGen.BoxSingle(0.32f, 0.26f, 0.04f), Std("#fff7ed", 0.1f, 0.5f), new Vector3(-0.42f, 0.66f, 0.745f), name: "Price Plate");
        V(stageVis, MeshGen.BoxSingle(0.05f, 0.14f, 0.04f), chromeMat, new Vector3(-0.16f, 0.66f, 0.75f), name: "Coin Slot");

        // 3D 회전 핸들 피벗
        var hp = new GameObject("Handle Pivot").transform;
        hp.SetParent(stageVis, false);
        hp.localPosition = new Vector3(0.28f, 0.65f, 0.76f);
        V(hp, MeshGen.Cylinder(0.20f, 0.20f, 0.04f, 24), chromeMat, Vector3.zero, Quaternion.Euler(90f, 0, 0), name: "Handle Base");
        V(hp, MeshGen.BoxSingle(0.34f, 0.08f, 0.07f), Std("#fb7185", 0.3f, 0.25f, "#f43f5e", 0.45f), new Vector3(0, 0, 0.04f), name: "Handle Grip");
        V(hp, MeshGen.Cylinder(0.06f, 0.06f, 0.09f, 16), goldTrimMat, new Vector3(0, 0, 0.045f), Quaternion.Euler(90f, 0, 0), name: "Handle Center");
        cpHandlePivot = hp;

        // 전면 상품 배출구 + 아크릴 플랩 + 개봉 쇼케이스
        V(stageVis, MeshGen.BoxSingle(0.56f, 0.34f, 0.14f), Std("#020617", 0.1f, 0.8f), new Vector3(0, 0.22f, 0.72f), name: "Dispenser Cav");
        V(stageVis, MeshGen.Torus(0.28f, 0.02f, 8, 24), Std("#fbcfe8", 0.2f, 0.3f, "#f472b6", 0.5f), new Vector3(0, 0.22f, 0.75f), name: "Chute Rim");
        var fp = new GameObject("Flap Pivot").transform;
        fp.SetParent(stageVis, false);
        fp.localPosition = new Vector3(0, 0.35f, 0.78f);
        V(fp, MeshGen.BoxSingle(0.46f, 0.20f, 0.015f), Trans("#e0f2fe", 0.35f), new Vector3(0, -0.10f, 0f), name: "Flap");
        cpFlapPivot = fp;

        cpShowcaseRoot = new GameObject("Showcase Root").transform;
        cpShowcaseRoot.SetParent(stageVis, false);
        cpShowcaseRoot.localPosition = new Vector3(0, 0.16f, 0.86f);
    }

    Prize SpawnCapsulePoolBall(JObject it)
    {
        string id = (string)it["id"];
        bool isMiss = (bool?)it["isMiss"] ?? false;
        string ringHex = (string)it["ring"] ?? (isMiss ? "#64748b" : "#fb7185");
        string rarity = (string)it["rarity"];
        string imgUrl = (string)it["img"];

        var g = new GameObject("CapBall " + id) { layer = L_PRIZE };
        g.transform.SetParent(stageRoot, false);
        g.AddComponent<PrizeData>().json = it;

        var sc = g.AddComponent<SphereCollider>();
        sc.radius = CP_BALL_R;
        sc.sharedMaterial = PM(0.22f, 0.32f);

        var rb = g.AddComponent<Rigidbody>();
        rb.mass = 0.35f;
        rb.linearDamping = 0.35f;
        rb.angularDamping = 0.45f;
        rb.maxDepenetrationVelocity = 1.6f;
        rb.collisionDetectionMode = CollisionDetectionMode.ContinuousDynamic;

        var vis = Mirror(g.transform, "Visual");
        BuildCapsulePoolVisual(vis, isMiss, ringHex, rarity, imgUrl);

        var p = new Prize { id = id, kind = Kind.Capsule, slot = 14, rb = rb, dims = Vector3.one * (CP_BALL_R * 2f) };
        prizes[id] = p;
        if (!isMiss && (rarity == "gold" || rarity == "rainbow"))
            AttachRareGlow(p, rarity);
        return p;
    }

    void BuildCapsulePoolVisual(Transform parent, bool isMiss, string ringHex, string rarity, string imgUrl)
    {
        Material topMat, botMat;
        if (rarity == "gold")
        {
            topMat = Std("#fef08a", 0.85f, 0.18f, "#facc15", 0.55f);
            botMat = Std("#f59e0b", 0.90f, 0.16f, "#d97706", 0.55f);
        }
        else if (rarity == "rainbow")
        {
            topMat = Std("#ffffff", 0.85f, 0.14f, "#e879f9", 0.65f);
            botMat = Std("#38bdf8", 0.85f, 0.14f, "#22d3ee", 0.65f);
        }
        else if (isMiss)
        {
            topMat = Std("#94a3b8", 0.15f, 0.55f);
            botMat = Std("#475569", 0.15f, 0.65f);
        }
        else
        {
            topMat = Std("#ffffff", 0.25f, 0.25f);
            botMat = Std(ringHex, 0.25f, 0.25f, ringHex, 0.25f);
        }

        float r = CP_BALL_R;
        // 윗/아랫 반구 구분선
        V(parent, MeshGen.Sphere(r, 18, 12), botMat, Vector3.zero, name: "Ball Lower");
        V(parent, MeshGen.Sphere(r * 0.995f, 18, 10), topMat, new Vector3(0, r * 0.22f, 0), scale: new Vector3(0.98f, 0.78f, 0.98f), name: "Ball Upper");
        V(parent, MeshGen.Cylinder(r * 1.02f, r * 1.02f, r * 0.14f, 20), Std(isMiss ? "#334155" : "#fef08a", 0.4f, 0.3f), Vector3.zero, name: "Seam");

        if (!isMiss && !string.IsNullOrEmpty(imgUrl))
        {
            var badgeMat = UnlitMat("#ffffff", imgUrl);
            V(parent, MeshGen.Plane(r * 1.1f, r * 1.1f), badgeMat, new Vector3(0, 0, r * 1.03f), name: "Badge Front");
            V(parent, MeshGen.Plane(r * 1.1f, r * 1.1f), badgeMat, new Vector3(0, 0, -r * 1.03f), Quaternion.Euler(0, 180f, 0), name: "Badge Back");
        }
    }

    /// React -> Unity: 캡슐 뽑기 연출 시작 (1회 ~ 3회 연속 draws 배열 지원)
    public void JsCapsuleSpin(string json)
    {
        if (!IsCapsule) return;
        cpSpinJson = json;
        cpSpinObj = JObject.Parse(json);
        cpDraws = cpSpinObj["draws"] as JArray;
        if (cpDraws == null || cpDraws.Count == 0)
            cpDraws = new JArray { cpSpinObj };
        cpDrawIdx = 0;
        cpCurDraw = cpDraws[0] as JObject;
        cpPhase = "spinning";
        cpTimer = 0f;
        cpDoneEmitted = false;
        ClearShowcase();
    }

    void ClearShowcase()
    {
        if (!cpShowcaseRoot) return;
        for (int i = cpShowcaseRoot.childCount - 1; i >= 0; i--)
            Destroy(cpShowcaseRoot.GetChild(i).gameObject);
        cpDropRoot = null; cpDropTop = null; cpDropBot = null; cpDropMedallion = null;
        if (cpFlapPivot) cpFlapPivot.localRotation = Quaternion.identity;
    }

    void CapsuleFixedUpdate(float dt)
    {
        if (!IsCapsule) return;
        if (cpPaddleRb)
        {
            if (cpPhase == "spinning")
            {
                cpPaddleAngle += 420f * dt;
                cpPaddleRb.MoveRotation(Quaternion.Euler(0f, cpPaddleAngle, 0f));
                // 드럼 안 캡슐들에 가벼운 상향 교반 임펄스
                foreach (var p in prizes.Values)
                {
                    if (!p.rb) continue;
                    if (p.rb.linearVelocity.y < 0.8f && UnityEngine.Random.value < 0.14f)
                        p.rb.AddForce(new Vector3(UnityEngine.Random.Range(-0.9f, 0.9f), UnityEngine.Random.Range(1.4f, 2.5f), UnityEngine.Random.Range(-0.9f, 0.9f)), ForceMode.Impulse);
                }
            }
        }
    }

    void CapsuleTick(float dt)
    {
        if (!IsCapsule) return;
        if (cpPhase == "idle") return;
        cpTimer += dt;

        if (cpPhase == "spinning")
        {
            float spinDur = cpDrawIdx == 0 ? 1.35f : 0.60f;
            float spinDeg = cpDrawIdx == 0 ? -720f : -360f;
            float p = Mathf.Clamp01(cpTimer / spinDur);
            if (cpHandlePivot) cpHandlePivot.localRotation = Quaternion.Euler(0f, 0f, spinDeg * (p * p * (3f - 2f * p)));
            if (cpTimer >= spinDur)
            {
                cpCurDraw = (cpDraws != null && cpDrawIdx < cpDraws.Count ? cpDraws[cpDrawIdx] as JObject : null) ?? cpSpinObj;
                cpPhase = "drop";
                cpTimer = 0f;
                SpawnDropShowcase(cpCurDraw);
            }
            return;
        }

        if (cpPhase == "drop")
        {
            float p = Mathf.Clamp01(cpTimer / 0.48f);
            if (cpDropRoot)
            {
                cpDropRoot.localPosition = Vector3.Lerp(new Vector3(0, 0.52f, -0.18f), new Vector3(0, 0.04f, 0.12f), p * p);
                cpDropRoot.localRotation = Quaternion.Euler(p * 320f, 0, 0);
            }
            if (cpFlapPivot)
            {
                float openA = Mathf.Sin(p * Mathf.PI) * 58f;
                cpFlapPivot.localRotation = Quaternion.Euler(-openA, 0, 0);
            }
            if (cpTimer >= 0.48f)
            {
                cpPhase = "open";
                cpTimer = 0f;
                bool won = (bool?)cpCurDraw?["won"] ?? false;
                string rarity = (string)cpCurDraw?["rarity"];
                if (won)
                {
                    fxOriginOverride = R(0, 0.36f, 0.98f);
                    PlayWinFx(rarity ?? "", true);
                }
            }
            return;
        }

        if (cpPhase == "open")
        {
            float p = Mathf.Clamp01(cpTimer / 0.45f);
            float e = p * p * (3f - 2f * p);
            if (cpDropRoot) cpDropRoot.localRotation = Quaternion.identity;
            if (cpDropTop)
            {
                cpDropTop.localPosition = Vector3.Lerp(new Vector3(0, 0.03f, 0), new Vector3(0, 0.24f, -0.06f), e);
                cpDropTop.localRotation = Quaternion.Euler(-35f * e, 0, 0);
            }
            if (cpDropBot) cpDropBot.localPosition = Vector3.Lerp(Vector3.zero, new Vector3(0, -0.06f, 0), e);
            if (cpDropMedallion)
            {
                cpDropMedallion.localScale = Vector3.one * Mathf.Lerp(0.15f, 1.15f, e);
                cpDropMedallion.localPosition = Vector3.Lerp(new Vector3(0, 0.04f, 0), new Vector3(0, 0.24f, 0.16f), e);
                cpDropMedallion.Rotate(0f, 90f * dt, 0f, Space.Self);
            }
            bool hasMore = cpDraws != null && cpDrawIdx + 1 < cpDraws.Count;
            bool curWon = (bool?)cpCurDraw?["won"] ?? false;
            float holdDur = hasMore ? (curWon ? 1.05f : 0.80f) : 0.65f;
            if (cpTimer >= holdDur)
            {
                if (hasMore)
                {
                    cpDrawIdx++;
                    cpCurDraw = cpDraws[cpDrawIdx] as JObject;
                    cpPhase = "spinning";
                    cpTimer = 0f;
                    ClearShowcase();
                }
                else if (!cpDoneEmitted)
                {
                    cpDoneEmitted = true;
                    cpPhase = "idle";
                    if (embedded && !string.IsNullOrEmpty(cpSpinJson)) Emit("capsule_done", cpSpinJson);
                }
            }
        }
    }

    void SpawnDropShowcase(JObject draw)
    {
        if (!cpShowcaseRoot || draw == null) return;
        string pickedId = (string)draw["pickedId"];
        if (!string.IsNullOrEmpty(pickedId) && prizes.TryGetValue(pickedId, out var removed))
        {
            if (removed.rb) DestroyImmediate(removed.rb.gameObject);
            prizes.Remove(pickedId);
        }

        ClearShowcase();
        bool won = (bool?)draw["won"] ?? false;
        string ringHex = (string)draw["ring"] ?? (won ? "#fb7185" : "#64748b");
        string rarity = (string)draw["rarity"];
        string imgUrl = (string)draw["img"];

        cpDropRoot = new GameObject("Drop Capsule").transform;
        cpDropRoot.SetParent(cpShowcaseRoot, false);
        cpDropRoot.localPosition = new Vector3(0, 0.52f, -0.18f);

        Material topM = rarity == "gold" ? Std("#fef08a", 0.85f, 0.18f, "#facc15", 0.7f)
            : rarity == "rainbow" ? Std("#ffffff", 0.85f, 0.15f, "#e879f9", 0.8f)
            : !won ? Std("#94a3b8", 0.15f, 0.55f)
            : Std("#ffffff", 0.25f, 0.2f);
        Material botM = rarity == "gold" ? Std("#f59e0b", 0.9f, 0.16f, "#d97706", 0.7f)
            : rarity == "rainbow" ? Std("#38bdf8", 0.85f, 0.15f, "#22d3ee", 0.8f)
            : !won ? Std("#475569", 0.15f, 0.65f)
            : Std(ringHex, 0.3f, 0.2f, ringHex, 0.4f);

        cpDropBot = V(cpDropRoot, MeshGen.Sphere(0.16f, 20, 10), botM, Vector3.zero, scale: new Vector3(1f, 0.68f, 1f), name: "Drop Bot").transform;
        cpDropTop = V(cpDropRoot, MeshGen.Sphere(0.162f, 20, 10), topM, new Vector3(0, 0.03f, 0), scale: new Vector3(1f, 0.68f, 1f), name: "Drop Top").transform;

        cpDropMedallion = new GameObject("Medallion").transform;
        cpDropMedallion.SetParent(cpDropRoot, false);
        cpDropMedallion.localScale = Vector3.one * 0.15f;
        var medRim = rarity == "gold" ? Std("#facc15", 0.8f, 0.2f, "#f59e0b", 1.1f)
            : rarity == "rainbow" ? Std("#e879f9", 0.8f, 0.2f, "#22d3ee", 1.2f)
            : won ? Std(ringHex, 0.4f, 0.25f, ringHex, 0.8f)
            : Std("#64748b", 0.2f, 0.6f);
        V(cpDropMedallion, MeshGen.Cylinder(0.19f, 0.19f, 0.035f, 24), medRim, Vector3.zero, Quaternion.Euler(90f, 0, 0), name: "Med Rim");
        if (won && !string.IsNullOrEmpty(imgUrl))
        {
            var mm = UnlitMat("#ffffff", imgUrl);
            V(cpDropMedallion, MeshGen.Plane(0.30f, 0.30f), mm, new Vector3(0, 0, 0.021f), name: "Img Front");
            V(cpDropMedallion, MeshGen.Plane(0.30f, 0.30f), mm, new Vector3(0, 0, -0.021f), Quaternion.Euler(0, 180f, 0), name: "Img Back");
        }
    }
}
