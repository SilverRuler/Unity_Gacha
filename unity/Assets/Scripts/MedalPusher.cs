using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;
using static GachaConfig;

/// <summary>
/// 🪙 메달 푸셔 (#16) — 같은 Unity 인스턴스에서 크레인 스테이지를 숨기고 별도 기기를 띄운다.
///  - 좌표는 Unity 월드 좌표 그대로 (앞 = -z, 카메라는 -z 쪽에서 바라봄)
///  - 왕복 밀판(kinematic) + 뒤쪽 긁개 벽 + 양옆 홈(빠지면 소멸) + 앞 낭떠러지(떨어지면 회수)
///  - 메달은 얇은 원기둥(convex) 강체, 상품은 밀판 기기의 포켓몬 캡슐과 같은 모양
///  - React 가 메달 수/서버 동기화를 담당하고, 여기서는 물리·렌더링·이벤트만 담당한다.
/// </summary>
public partial class CraneGame
{
    // ---- 치수 (Unity 좌표) ----
    const float MP_HALF_W = 1.0f;          // 옆벽 안쪽
    const float MP_FLOOR_HALF_W = 0.86f;   // 앞쪽 바닥 폭 (옆벽과의 틈 = 홈)
    const float MP_FRONT_Z = -0.876f;      // 앞 낭떠러지 (12-03: 상품판 0.60→0.72→0.97→1.07, 12-06: 20% 축소 1.07→0.856, 밀판은 그대로)
    const float MP_GUTTER_START_Z = 0.15f; // 이 z 보다 앞쪽에서만 옆 홈이 열려 있음
    const float MP_BACK_Z = 2.0f;
    const float MP_PUSHER_DEPTH = 1.3f, MP_PUSHER_H = 0.2f;
    const float MP_PUSHER_FACE_FRONT = -0.02f, MP_PUSHER_FACE_BACK = 0.50f;
    const float MP_WALL_Z = 0.42f;         // 밀판 윗면 메달을 긁어내는 벽
    const float MP_DROP_Y = 0.92f, MP_DROP_Z = 0.22f, MP_DROP_SWING = 0.80f;
    const float MEDAL_R = 0.068f, MEDAL_T = 0.022f, MEDAL_MASS = 0.02f;
    const float MP_PRIZE_MASS = 0.22f;
    const int MP_MAX_MEDALS = 340;

    bool medalMode, medalRunning;
    Transform medalRoot;
    Rigidbody mpPusher;
    float mpPusherPhase, mpDropT;
    Transform mpDropper, mpDropGuide;
    readonly List<Rigidbody> mpMedals = new List<Rigidbody>();
    readonly Dictionary<string, Prize> medalPrizes = new Dictionary<string, Prize>();
    readonly Dictionary<string, string> medalPrizeRarity = new Dictionary<string, string>();
    readonly Dictionary<string, (string color, string img)> medalPrizeLook = new Dictionary<string, (string, string)>();
    int mpRet, mpLost; float mpEmitTimer, mpToneGate;
    Material mpMedalMat, mpLedMat; readonly List<Renderer> mpLeds = new List<Renderer>();
    Light mpTrayLight; float mpTrayFlash;
    Vector3? fxOriginOverride;
    float mpCalmUntil;   // 진입 직후 잠깐 속도를 눌러 복원 오차로 메달이 튀지 않게 (12-03 버그 제보)

    static readonly Dictionary<string, (string color, string img)> MP_POKE = new Dictionary<string, (string, string)>
    {
        { "see", ("#10b981", "/assets/pokemon_see.png") },
        { "ggobu", ("#0ea5e9", "/assets/pokemon_ggobu.png") },
        { "fire", ("#f97316", "/assets/pokemon_fire.png") },
    };
    string mpAssetBase = "", mpBackboardUrl;

    // ======================================================================
    // React → Unity
    // ======================================================================

    /// {"base": "https://host", "medals": [[x,y,z,qx,qy,qz,qw]...], "prizes": [{id,type,rarity,p?,q?}], "pp": 밀판 위상}
    public void JsMedalEnter(string json)
    {
        var o = string.IsNullOrEmpty(json) ? new JObject() : JObject.Parse(json);
        mpAssetBase = (string)o["base"] ?? "";
        mpBackboardUrl = (string)o["backboard"];
        JsLobbyExit();
        MedalTeardown();
        medalMode = true;
        medalRunning = false;
        spectating = false; spectateFrame = null;
        phase = "idle";
        camView = "front";
        if (stageRoot) stageRoot.gameObject.SetActive(false);
        Time.fixedDeltaTime = 1f / 60f;
        BuildMedalCabinet();

        // 밀판을 스냅샷 찍힌 순간의 위치로 (예전엔 이전 위상이 남아 있어서, 저장 당시 밀판 앞에 있던 메달이
        // 밀판 몸체 안에 겹쳐 생성 → 물리 엔진이 튕겨내며 메달이 수십 개씩 튀었다)
        mpPusherPhase = o["pp"] != null ? F(o["pp"], 0f) : 0f;
        float pFace = PusherFaceZ();
        var pPos = new Vector3(0, MP_PUSHER_H / 2 + 0.002f, pFace + MP_PUSHER_DEPTH / 2);
        mpPusher.transform.position = pPos; mpPusher.position = pPos;

        var arr = o["medals"] as JArray;
        if (arr != null && arr.Count > 0)
        {
            foreach (var m in arr)
            {
                var a = m as JArray;
                if (a == null || a.Count < 7) continue;
                var pos = new Vector3((float)a[0], (float)a[1], (float)a[2]);
                // 밀판 몸체·긁개 벽과 겹치는 메달, 이미 떨어지던 메달은 복원하지 않는다
                if (pos.y < MP_PUSHER_H + 0.004f && pos.z > pFace - MEDAL_R * 0.4f && pos.z < MP_BACK_Z) continue;
                if (pos.y > MP_PUSHER_H && Mathf.Abs(pos.z - (MP_WALL_Z + 0.03f)) < 0.03f + MEDAL_R * 0.5f) continue;
                if (pos.y < -0.004f || pos.z < MP_FRONT_Z) continue;
                var rot = new Quaternion((float)a[3], (float)a[4], (float)a[5], (float)a[6]);
                if (rot.x * rot.x + rot.y * rot.y + rot.z * rot.z + rot.w * rot.w < 0.5f) rot = Quaternion.identity;
                var rb = SpawnMedal(pos, rot.normalized);
                rb.Sleep();
            }
        }
        else SeedMedalField();

        SetMedalPrizes(o["prizes"] as JArray, true);
        Physics.SyncTransforms();
        mpCalmUntil = Time.time + 1.5f;
        fxOriginOverride = new Vector3(0f, 0.15f, MP_FRONT_Z - 0.25f);
        camBaseInit = false;
        Emit("medal_ready", "{}");
    }

    public void JsMedalExit()
    {
        if (!medalMode) return;
        MedalTeardown();
        medalMode = false;
        fxOriginOverride = null;
        Time.fixedDeltaTime = 1f / 120f;
        if (stageRoot) stageRoot.gameObject.SetActive(true);
        camBaseInit = false;
    }

    /// "1" = 밀판 가동(세션 중) / "0" = 정지
    public void JsMedalRun(string s) { medalRunning = s == "1" || s == "true"; }

    /// 지금 투입기 위치에서 메달 1개 투입
    public void JsMedalDrop()
    {
        if (!medalMode || !mpDropper) return;
        var p = mpDropper.position + new Vector3(0, -0.06f, 0);
        var rb = SpawnMedal(p, Quaternion.Euler(Random.Range(-25f, 25f), Random.Range(0f, 360f), Random.Range(-25f, 25f)));
        rb.linearVelocity = new Vector3(Random.Range(-0.05f, 0.05f), -0.6f, Random.Range(-0.15f, 0.05f));
        Tone(1320f, 0.05f, "triangle", 0.04f);
    }

    /// 서버 상품 목록과 맞춘다 (없어진 건 제거, 새 건 위에서 떨어뜨려 배치)
    public void JsMedalSetPrizes(string json)
    {
        if (!medalMode) return;
        SetMedalPrizes(string.IsNullOrEmpty(json) ? new JArray() : JArray.Parse(json), false);
    }

    /// 현재 필드 스냅샷 → "medal_field"
    public void JsMedalSnapshot()
    {
        if (!medalMode) return;
        var medals = new JArray();
        foreach (var rb in mpMedals)
        {
            if (!rb) continue;
            var p = rb.position; var q = rb.rotation;
            // 떨어지는 중(앞 낭떠러지 너머·홈 속)인 메달은 저장하지 않는다 → 다음 진입 때 바로 떨어지는 문제 방지
            if (p.y < -0.004f || p.z < MP_FRONT_Z) continue;
            if (Mathf.Abs(p.x) > MP_FLOOR_HALF_W && p.z < MP_GUTTER_START_Z && p.y < 0.02f) continue;
            medals.Add(new JArray(R4(p.x), R4(p.y), R4(p.z), R4(q.x), R4(q.y), R4(q.z), R4(q.w)));
        }
        var prizesArr = new JArray();
        foreach (var kv in medalPrizes)
        {
            if (!kv.Value.rb) continue;
            var p = kv.Value.rb.position; var q = kv.Value.rb.rotation;
            if (p.y < -0.02f) continue; // 떨어지는 중 → 서버의 이전 위치 유지
            prizesArr.Add(new JObject { ["id"] = kv.Key, ["p"] = new JArray(R4(p.x), R4(p.y), R4(p.z)), ["q"] = new JArray(R4(q.x), R4(q.y), R4(q.z), R4(q.w)) });
        }
        Emit("medal_field", new JObject { ["medals"] = medals, ["prizes"] = prizesArr, ["pp"] = R4(Mathf.Repeat(mpPusherPhase, Mathf.PI * 2f)) });
    }

    static float R3(float v) => Mathf.Round(v * 1000f) / 1000f;
    static float R4(float v) => Mathf.Round(v * 10000f) / 10000f;
    float PusherFaceZ() => Mathf.Lerp(MP_PUSHER_FACE_BACK, MP_PUSHER_FACE_FRONT, (1 - Mathf.Cos(mpPusherPhase)) * 0.5f);

    // ======================================================================
    // 빌드
    // ======================================================================
    void MedalTeardown()
    {
        if (medalRoot) DestroyImmediate(medalRoot.gameObject);
        medalRoot = null; mpPusher = null; mpDropper = null; mpDropGuide = null; mpTrayLight = null;
        mpMedals.Clear(); medalPrizes.Clear(); medalPrizeRarity.Clear(); medalPrizeLook.Clear(); mpLeds.Clear();
        MedalRecReset(); MedalReplayClear(); mpPrizeInfo.Clear();
        fxRoot = null;
        mpRet = mpLost = 0;
    }

    GameObject MpBox(Transform parent, Vector3 c, Vector3 size, Material mat, float friction = 0.3f, bool collider = true, string name = "box")
    {
        var g = new GameObject(name) { layer = L_ENV };
        g.transform.SetParent(parent, false);
        g.transform.localPosition = c;
        if (mat)
        {
            g.AddComponent<MeshFilter>().sharedMesh = MeshGen.BoxSingle(size.x, size.y, size.z);
            g.AddComponent<MeshRenderer>().sharedMaterial = mat;
        }
        if (collider)
        {
            var bc = g.AddComponent<BoxCollider>();
            bc.size = size;
            bc.sharedMaterial = PM(friction, 0.02f);
        }
        return g;
    }

    void BuildMedalCabinet()
    {
        medalRoot = new GameObject("Medal Pusher").transform;
        var deck = Std("#0f172a", 0.55f, 0.32f);
        var deckTop = Std("#1e3a8a", 0.35f, 0.28f);
        var metal = Std("#cbd5e1", 0.95f, 0.14f);
        var dark = Std("#111827", 0.7f, 0.4f);
        var glass = Trans("#bae6fd", 0.10f);
        var pusherMat = Std("#e11d48", 0.4f, 0.25f, "#fb7185", 0.25f);
        var pusherTop = Std("#fde68a", 0.85f, 0.22f);
        mpLedMat = Std("#fde047", 0f, 0.4f, "#fde047", 2.2f);
        mpMedalMat = Std("#f5c542", 0.92f, 0.28f, "#a16207", 0.12f);
        mpMedalMat.enableInstancing = true;

        float floorTopY = 0f, floorThick = 0.2f;
        // 뒤쪽(밀판 구역): 옆벽까지 꽉 찬 바닥
        float backLen = MP_BACK_Z - MP_GUTTER_START_Z;
        MpBox(medalRoot, new Vector3(0, floorTopY - floorThick / 2, MP_GUTTER_START_Z + backLen / 2), new Vector3(MP_HALF_W * 2, floorThick, backLen), deckTop, 0.2f, true, "Floor Back");
        // 앞쪽: 홈 사이 바닥
        float frontLen = MP_GUTTER_START_Z - MP_FRONT_Z;
        MpBox(medalRoot, new Vector3(0, floorTopY - floorThick / 2, MP_FRONT_Z + frontLen / 2), new Vector3(MP_FLOOR_HALF_W * 2, floorThick, frontLen), deckTop, 0.2f, true, "Floor Front");
        // 홈 (어두운 통로 비주얼, 콜라이더 없음)
        for (int s = -1; s <= 1; s += 2)
        {
            float gx = s * (MP_FLOOR_HALF_W + MP_HALF_W) / 2f;
            MpBox(medalRoot, new Vector3(gx, -0.45f, MP_FRONT_Z + frontLen / 2), new Vector3(MP_HALF_W - MP_FLOOR_HALF_W, 0.02f, frontLen), Std("#020617", 0.2f, 0.9f), 0f, false, "Gutter");
            // 홈 테두리 LED
            var led = MpBox(medalRoot, new Vector3(s * MP_FLOOR_HALF_W, 0.004f, MP_FRONT_Z + frontLen / 2), new Vector3(0.012f, 0.01f, frontLen), mpLedMat, 0f, false, "Gutter LED");
            mpLeds.Add(led.GetComponent<Renderer>());
        }
        // 앞 테두리 (크롬 립 비주얼) + LED
        MpBox(medalRoot, new Vector3(0, -0.11f, MP_FRONT_Z - 0.012f), new Vector3(MP_FLOOR_HALF_W * 2, 0.22f, 0.024f), metal, 0f, false, "Front Lip");
        mpLeds.Add(MpBox(medalRoot, new Vector3(0, 0.003f, MP_FRONT_Z + 0.01f), new Vector3(MP_FLOOR_HALF_W * 2, 0.008f, 0.02f), mpLedMat, 0f, false, "Front LED").GetComponent<Renderer>());

        // 옆벽 (유리 + 크롬 프레임)
        for (int s = -1; s <= 1; s += 2)
        {
            float len = MP_BACK_Z - MP_FRONT_Z;
            MpBox(medalRoot, new Vector3(s * (MP_HALF_W + 0.02f), 0.6f, MP_FRONT_Z + len / 2), new Vector3(0.04f, 1.4f, len), glass, 0.1f, true, "Side Glass");
            MpBox(medalRoot, new Vector3(s * (MP_HALF_W + 0.04f), 1.31f, MP_FRONT_Z + len / 2), new Vector3(0.06f, 0.05f, len), metal, 0f, false, "Side Rail");
            MpBox(medalRoot, new Vector3(s * (MP_HALF_W + 0.04f), 0.6f, MP_FRONT_Z), new Vector3(0.07f, 1.45f, 0.07f), metal, 0f, false, "Front Post");
            var ledS = MpBox(medalRoot, new Vector3(s * (MP_HALF_W + 0.005f), 1.27f, MP_FRONT_Z + len / 2), new Vector3(0.012f, 0.02f, len), mpLedMat, 0f, false, "Side LED");
            mpLeds.Add(ledS.GetComponent<Renderer>());
            // 바깥 캐비닛 몸체
            MpBox(medalRoot, new Vector3(s * (MP_HALF_W + 0.22f), -0.3f, MP_FRONT_Z + len / 2), new Vector3(0.36f, 1.2f, len + 0.2f), dark, 0f, false, "Side Body");
        }

        // 뒤 긁개 벽 (밀판 윗면 바로 위) + 백보드
        float wallBottom = MP_PUSHER_H + 0.012f;
        MpBox(medalRoot, new Vector3(0, wallBottom + 0.6f, MP_WALL_Z + 0.03f), new Vector3(MP_HALF_W * 2, 1.2f, 0.06f), dark, 0.2f, true, "Scrape Wall");
        MpBox(medalRoot, new Vector3(0, wallBottom + 0.02f, MP_WALL_Z - 0.002f), new Vector3(MP_HALF_W * 2, 0.03f, 0.02f), metal, 0f, false, "Wall Trim");
        var bbMat = UnlitMat("#1e1b4b", mpBackboardUrl);
        // Plane 은 +z 를 향함 → 카메라(-z) 쪽으로 돌려서 글자가 뒤집히지 않게
        V(medalRoot, MeshGen.PlaneDouble(MP_HALF_W * 2, 1.1f), bbMat, new Vector3(0, wallBottom + 0.56f, MP_WALL_Z - 0.004f), Quaternion.identity, name: "Backboard");
        MedalSign(new Vector3(0, wallBottom + 0.78f, MP_WALL_Z - 0.01f));
        // 바닥 아래 받침
        MpBox(medalRoot, new Vector3(0, -0.6f, 0.5f), new Vector3(MP_HALF_W * 2 + 0.1f, 0.05f, 3.2f), dark, 0f, false, "Base");

        // 왕복 밀판 (kinematic)
        var pg = new GameObject("Pusher") { layer = L_ENV };
        pg.transform.SetParent(medalRoot, false);
        float pz = MP_PUSHER_FACE_BACK + MP_PUSHER_DEPTH / 2;
        pg.transform.position = new Vector3(0, MP_PUSHER_H / 2 + 0.002f, pz);
        var pbc = pg.AddComponent<BoxCollider>();
        pbc.size = new Vector3(MP_HALF_W * 2 - 0.01f, MP_PUSHER_H, MP_PUSHER_DEPTH);
        pbc.sharedMaterial = PM(0.32f, 0.02f);
        mpPusher = pg.AddComponent<Rigidbody>();
        mpPusher.isKinematic = true;
        mpPusher.interpolation = RigidbodyInterpolation.Interpolate;
        var pvis = pg.transform;
        var face = new GameObject("Face"); face.transform.SetParent(pvis, false);
        face.AddComponent<MeshFilter>().sharedMesh = MeshGen.BoxSingle(MP_HALF_W * 2 - 0.01f, MP_PUSHER_H, MP_PUSHER_DEPTH);
        face.AddComponent<MeshRenderer>().sharedMaterial = pusherMat;
        var top = new GameObject("Top"); top.transform.SetParent(pvis, false);
        top.transform.localPosition = new Vector3(0, MP_PUSHER_H / 2 + 0.002f, 0);
        top.AddComponent<MeshFilter>().sharedMesh = MeshGen.BoxSingle(MP_HALF_W * 2 - 0.03f, 0.004f, MP_PUSHER_DEPTH - 0.02f);
        top.AddComponent<MeshRenderer>().sharedMaterial = pusherTop;
        var stripe = new GameObject("Face LED"); stripe.transform.SetParent(pvis, false);
        stripe.transform.localPosition = new Vector3(0, 0.0f, -MP_PUSHER_DEPTH / 2 - 0.003f);
        stripe.AddComponent<MeshFilter>().sharedMesh = MeshGen.BoxSingle(MP_HALF_W * 2 - 0.05f, 0.03f, 0.006f);
        var stripeR = stripe.AddComponent<MeshRenderer>(); stripeR.sharedMaterial = mpLedMat; mpLeds.Add(stripeR);

        // 투입기 (좌우 스윙) + 레일 + 낙하 가이드
        MpBox(medalRoot, new Vector3(0, MP_DROP_Y + 0.07f, MP_DROP_Z), new Vector3(MP_HALF_W * 2, 0.03f, 0.05f), metal, 0f, false, "Dropper Rail");
        var dg = new GameObject("Dropper"); dg.transform.SetParent(medalRoot, false);
        mpDropper = dg.transform;
        mpDropper.position = new Vector3(0, MP_DROP_Y, MP_DROP_Z);
        V(mpDropper, MeshGen.BoxSingle(0.2f, 0.1f, 0.1f), Std("#facc15", 0.6f, 0.25f, "#facc15", 0.5f), Vector3.zero, name: "Dropper Head");
        V(mpDropper, MeshGen.Cylinder(0.05f, 0.05f, 0.08f, 14), dark, new Vector3(0, -0.07f, 0), name: "Dropper Nozzle");
        var guideMat = Std("#fef08a", 0f, 0.5f, "#fde047", 1.4f);
        guideMat.color = new Color(1f, 0.95f, 0.5f, 1f);
        mpDropGuide = V(mpDropper, MeshGen.BoxSingle(0.008f, 1f, 0.008f), guideMat, new Vector3(0, -0.5f, 0), name: "Drop Guide").transform;

        // 앞 받침 트레이 (회수구) + 조명
        MpBox(medalRoot, new Vector3(0, -0.5f, MP_FRONT_Z - 0.28f), new Vector3(MP_FLOOR_HALF_W * 2, 0.04f, 0.5f), metal, 0f, false, "Tray");
        MpBox(medalRoot, new Vector3(0, -0.38f, MP_FRONT_Z - 0.52f), new Vector3(MP_FLOOR_HALF_W * 2, 0.24f, 0.03f), metal, 0f, false, "Tray Front");
        mpTrayLight = new GameObject("Tray Light").AddComponent<Light>();
        mpTrayLight.transform.SetParent(medalRoot, false);
        mpTrayLight.transform.position = new Vector3(0, 0.1f, MP_FRONT_Z - 0.3f);
        mpTrayLight.type = LightType.Point; mpTrayLight.range = 2.2f; mpTrayLight.intensity = 0f; mpTrayLight.color = new Color(1f, 0.82f, 0.3f);
        var top1 = new GameObject("Medal Spot").AddComponent<Light>();
        top1.transform.SetParent(medalRoot, false);
        top1.type = LightType.Spot; top1.spotAngle = 75f; top1.range = 6f; top1.intensity = 2.2f; top1.color = new Color(1f, 0.96f, 0.88f);
        top1.transform.position = new Vector3(0, 2.6f, -0.6f);
        top1.transform.LookAt(new Vector3(0, 0, 0.1f));
        top1.shadows = LightShadows.Soft; top1.shadowStrength = 0.55f;
    }

    void MedalSign(Vector3 pos)
    {
        // 백보드 위 네온 글자 대신 굵은 네온 바 3줄 + 메달 아이콘 (텍스처 없이도 화려하게)
        for (int s = -1; s <= 1; s += 2)
        {
            var coin = V(medalRoot, MeshGen.Cylinder(0.12f, 0.12f, 0.03f, 24), mpMedalMat, pos + new Vector3(s * 0.86f, 0.22f, -0.02f), Quaternion.Euler(90f, 0, 0), name: "Sign Coin");
        }
    }

    Rigidbody SpawnMedal(Vector3 pos, Quaternion rot)
    {
        var g = new GameObject("Medal") { layer = L_PRIZE };
        g.transform.SetParent(medalRoot, false);
        g.transform.SetPositionAndRotation(pos, rot);
        g.AddComponent<MeshFilter>().sharedMesh = MeshGen.Cylinder(MEDAL_R, MEDAL_R, MEDAL_T, 20);
        var mr = g.AddComponent<MeshRenderer>(); mr.sharedMaterial = mpMedalMat;
        var mc = g.AddComponent<MeshCollider>();
        mc.sharedMesh = MeshGen.Cylinder(MEDAL_R, MEDAL_R, MEDAL_T, 12);
        mc.convex = true;
        mc.sharedMaterial = PM(0.24f, 0.04f);
        var rb = g.AddComponent<Rigidbody>();
        rb.mass = MEDAL_MASS;
        rb.linearDamping = 0.12f; rb.angularDamping = 0.6f;
        rb.solverIterations = 8; rb.solverVelocityIterations = 2;
        rb.collisionDetectionMode = CollisionDetectionMode.ContinuousSpeculative;
        rb.sleepThreshold = 0.004f;
        mpMedals.Add(rb);
        return rb;
    }

    void SeedMedalField()
    {
        // 처음 기기: 밀판 앞 구역에 메달을 3층 정도로 깔아 '거의 떨어질 듯한' 더미를 만든다
        var rnd = new System.Random(16);
        float step = MEDAL_R * 2.05f;
        int n = 0;
        for (int layer = 0; layer < 3; layer++)
            for (float z = MP_FRONT_Z + 0.12f + layer * 0.05f; z < MP_PUSHER_FACE_BACK - 0.06f; z += step)
                for (float x = -MP_FLOOR_HALF_W + 0.1f + (layer % 2) * step * 0.5f; x < MP_FLOOR_HALF_W - 0.1f; x += step)
                {
                    if (layer > 0 && rnd.NextDouble() < 0.35 + layer * 0.15) continue;
                    if (z < MP_FRONT_Z + 0.35f && rnd.NextDouble() < 0.4) continue;
                    var p = new Vector3(x + (float)(rnd.NextDouble() - 0.5) * 0.04f, MEDAL_T * 0.5f + 0.003f + layer * (MEDAL_T + 0.004f), z + (float)(rnd.NextDouble() - 0.5) * 0.04f);
                    var r = Quaternion.Euler((float)(rnd.NextDouble() - 0.5) * 6f, (float)rnd.NextDouble() * 360f, (float)(rnd.NextDouble() - 0.5) * 6f);
                    SpawnMedal(p, r);
                    if (++n >= 170) return;
                }
    }

    void SetMedalPrizes(JArray list, bool initial)
    {
        var keep = new HashSet<string>();
        if (list != null)
        {
            int i = 0;
            foreach (var t in list)
            {
                string id = (string)t["id"]; if (string.IsNullOrEmpty(id)) continue;
                keep.Add(id);
                if (medalPrizes.ContainsKey(id)) { i++; continue; }
                string type = (string)t["type"] ?? "see";
                string rarity = (string)t["rarity"];
                Vector3 pos; Quaternion rot = Quaternion.identity;
                var pa = t["p"] as JArray; var qa = t["q"] as JArray;
                bool restored = pa != null && pa.Count == 3;
                if (pa != null && pa.Count == 3)
                {
                    pos = new Vector3((float)pa[0], (float)pa[1], (float)pa[2]);
                    // 판이 줄어든 뒤 예전 자리(새 낭떠러지 밖)에 저장된 캡슐은 판 위로 당겨 놓는다
                    if (pos.z < MP_FRONT_Z + 0.17f && pos.y > -0.02f) { pos.z = MP_FRONT_Z + 0.20f; pos.y = Mathf.Max(pos.y, 0.12f); }
                    if (qa != null && qa.Count == 4) rot = new Quaternion((float)qa[0], (float)qa[1], (float)qa[2], (float)qa[3]).normalized;
                }
                else
                {
                    // 위치가 없는 새 상품: 처음이면 더미 위 앞쪽에, 리필이면 투입기 아래(밀판 앞)에서 떨어뜨림
                    float x = Random.Range(-0.5f, 0.5f);
                    pos = initial ? new Vector3(-0.45f + i * 0.45f + Random.Range(-0.08f, 0.08f), 0.32f, -0.25f + Random.Range(-0.1f, 0.15f))
                                  : new Vector3(x, 0.8f, MP_DROP_Z - 0.05f);
                }
                SpawnMedalPrize(id, type, rarity, pos, rot);
                mpPrizeInfo[id] = (type, rarity);
                // 저장된 자리에서 복원된 캡슐은 잠재워 두어 진입 순간 흔들리지 않게 (새 캡슐은 그대로 떨어진다)
                if (restored && initial && medalPrizes.TryGetValue(id, out var sp) && sp.rb) sp.rb.Sleep();
                i++;
            }
        }
        var remove = new List<string>();
        foreach (var kv in medalPrizes) if (!keep.Contains(kv.Key)) remove.Add(kv.Key);
        foreach (var id in remove)
        {
            if (medalPrizes[id].rb) Destroy(medalPrizes[id].rb.gameObject);
            medalPrizes.Remove(id); medalPrizeRarity.Remove(id);
        }
    }

    void SpawnMedalPrize(string id, string type, string rarity, Vector3 pos, Quaternion rot)
    {
        var look = MP_POKE.TryGetValue(type ?? "", out var lk) ? lk : MP_POKE["see"];
        var g = new GameObject("Medal Prize " + id) { layer = L_PRIZE };
        g.transform.SetParent(medalRoot, false);
        g.transform.SetPositionAndRotation(pos, rot);
        var col = new GameObject("Collider") { layer = L_PRIZE };
        col.transform.SetParent(g.transform, false);
        col.transform.localScale = new Vector3(PUSHER_CAPSULE_RADIUS * 2f, PUSHER_CAPSULE_HEIGHT, PUSHER_CAPSULE_RADIUS * 2f);
        var mc = col.AddComponent<MeshCollider>();
        mc.sharedMesh = MeshGen.ColliderCylinder; mc.convex = true;
        mc.sharedMaterial = PM(0.36f, 0.02f);
        var rb = g.AddComponent<Rigidbody>();
        rb.mass = MP_PRIZE_MASS;
        rb.linearDamping = 0.25f; rb.angularDamping = 0.7f;
        rb.solverIterations = 10;
        rb.collisionDetectionMode = CollisionDetectionMode.ContinuousSpeculative;
        // 캡슐 비주얼은 Three 좌표 기준(앞 = +z)이라 Mirror 아래에 생성
        var vis = new GameObject("Visual").transform;
        vis.SetParent(g.transform, false);
        vis.localScale = new Vector3(1, 1, -1);
        string img = string.IsNullOrEmpty(mpAssetBase) ? null : mpAssetBase.TrimEnd('/') + look.img;
        BuildCapsuleVisual(vis, look.color, img);
        var p = new Prize { id = id, kind = Kind.Pusher, rb = rb, dims = new Vector3(PUSHER_CAPSULE_RADIUS * 2, PUSHER_CAPSULE_HEIGHT, PUSHER_CAPSULE_RADIUS * 2) };
        medalPrizes[id] = p;
        if (!string.IsNullOrEmpty(rarity)) medalPrizeRarity[id] = rarity;
        AttachRareGlow(p, rarity);
    }

    // ======================================================================
    // 루프
    // ======================================================================
    void MedalFixedUpdate(float dt)
    {
        if (!mpPusher) return;
        if (mpReplay != null) return; // 🎬 재생 중: 물리·낙하 판정 없음 (MedalReplayTick 이 자세를 놓는다)
        bool calm = Time.time < mpCalmUntil;
        if (medalRunning && !calm) mpPusherPhase += dt * 1.55f;
        float face = PusherFaceZ(); // 0 = 뒤, 1 = 앞 (cos 위상)
        mpPusher.MovePosition(new Vector3(0, MP_PUSHER_H / 2 + 0.002f, face + MP_PUSHER_DEPTH / 2));
        if (calm)
        {
            // 진입 직후: 복원 반올림 오차로 생긴 작은 겹침이 '폭발'하지 않도록 속도를 눌러 둔다
            const float vmax = 0.25f;
            foreach (var rb in mpMedals)
            {
                if (!rb || rb.IsSleeping()) continue;
                if (rb.linearVelocity.sqrMagnitude > vmax * vmax) rb.linearVelocity = rb.linearVelocity.normalized * vmax;
                if (rb.angularVelocity.sqrMagnitude > 9f) rb.angularVelocity = rb.angularVelocity.normalized * 3f;
            }
            foreach (var kv in medalPrizes)
            {
                var rb = kv.Value.rb;
                if (rb && rb.linearVelocity.sqrMagnitude > vmax * vmax) rb.linearVelocity = rb.linearVelocity.normalized * vmax;
            }
        }

        // 떨어진 메달/상품 판정
        for (int i = mpMedals.Count - 1; i >= 0; i--)
        {
            var rb = mpMedals[i];
            if (!rb) { mpMedals.RemoveAt(i); continue; }
            var p = rb.position;
            if (p.y > -0.2f) continue;
            bool front = p.z < MP_FRONT_Z + 0.02f && Mathf.Abs(p.x) < MP_FLOOR_HALF_W + 0.02f;
            if (medalRunning) { if (front) MedalReturned(); else mpLost++; }
            Destroy(rb.gameObject);
            mpMedals.RemoveAt(i);
        }
        List<string> fell = null;
        foreach (var kv in medalPrizes)
        {
            var rb = kv.Value.rb;
            if (!rb || rb.position.y > -0.2f) continue;
            (fell ??= new List<string>()).Add(kv.Key);
        }
        if (fell != null)
            foreach (var id in fell)
            {
                var pr = medalPrizes[id];
                var p = pr.rb.position;
                bool front = p.z < MP_FRONT_Z + 0.05f;
                if (front && medalRunning)
                {
                    medalPrizeRarity.TryGetValue(id, out var rarity);
                    Destroy(pr.rb.gameObject);
                    medalPrizes.Remove(id); medalPrizeRarity.Remove(id);
                    PlayWinFx(rarity ?? "", true);
                    mpTrayFlash = 1.6f;
                    mpRecPendingWins.Add(id);
                    Emit("medal_prize", new JObject { ["id"] = id, ["rarity"] = rarity });
                }
                else
                {
                    // 옆 홈/대기 중 낙하 → 투입기 아래로 되돌림 (상품은 사라지지 않음)
                    pr.rb.position = new Vector3(Random.Range(-0.4f, 0.4f), 0.8f, MP_DROP_Z - 0.05f);
                    pr.rb.linearVelocity = Vector3.zero; pr.rb.angularVelocity = Vector3.zero;
                }
            }

        // 메달이 너무 많아지면(비정상) 뒤쪽 윗층부터 정리
        if (mpMedals.Count > MP_MAX_MEDALS + 40)
        {
            mpMedals.Sort((a, b) => b.position.y.CompareTo(a.position.y));
            while (mpMedals.Count > MP_MAX_MEDALS) { Destroy(mpMedals[0].gameObject); mpMedals.RemoveAt(0); }
        }
    }

    void MedalReturned()
    {
        mpRet++;
        mpTrayFlash = Mathf.Max(mpTrayFlash, 0.6f);
        if (Time.unscaledTime > mpToneGate)
        {
            mpToneGate = Time.unscaledTime + 0.06f;
            Tone(Random.Range(1700f, 2100f), 0.06f, "triangle", 0.035f);
        }
    }

    void MedalUpdate()
    {
        float now = Time.unscaledTime;
        if (!MedalReplayTick(Time.deltaTime)) MedalRecTick(Time.deltaTime);
        // 투입기 스윙
        if (mpDropper)
        {
            mpDropT += Time.deltaTime;
            float x = Mathf.Sin(mpDropT * 1.9f) * MP_DROP_SWING;
            mpDropper.position = new Vector3(x, MP_DROP_Y, MP_DROP_Z);
            if (mpDropGuide)
            {
                // 아래로 내려 쏘는 레이로 착지 높이까지만 가이드
                float len = 0.85f;
                if (Physics.Raycast(mpDropper.position + Vector3.down * 0.1f, Vector3.down, out var hit, 2f, ~0, QueryTriggerInteraction.Ignore)) len = Mathf.Max(0.05f, hit.distance);
                mpDropGuide.localScale = new Vector3(1, len, 1);
                mpDropGuide.localPosition = new Vector3(0, -0.1f - len / 2, 0);
            }
        }
        // LED: 대기 = 느린 무지개, 가동 = 골드 체이스, 당첨/회수 = 섬광
        if (mpLedMat)
        {
            Color c = medalRunning ? Color.Lerp(new Color(1f, 0.75f, 0.15f), new Color(1f, 0.95f, 0.6f), 0.5f + 0.5f * Mathf.Sin(now * 6f))
                                   : Color.HSVToRGB(Mathf.Repeat(now * 0.08f, 1f), 0.7f, 1f);
            float i = 1.6f + mpTrayFlash * 1.5f;
            mpLedMat.SetColor("_EmissionColor", c * i);
        }
        mpTrayFlash = Mathf.Max(0f, mpTrayFlash - Time.unscaledDeltaTime * 2.2f);
        if (mpTrayLight) mpTrayLight.intensity = mpTrayFlash * 2.2f;

        // 회수/소멸 집계 전송
        mpEmitTimer -= Time.unscaledDeltaTime;
        if (mpEmitTimer <= 0f && (mpRet > 0 || mpLost > 0))
        {
            mpEmitTimer = 0.25f;
            Emit("medal_out", new JObject { ["ret"] = mpRet, ["lost"] = mpLost });
            mpRet = 0; mpLost = 0;
        }

        // 카메라 (기기 정면 · 약간 위에서)
        float aspect = Mathf.Max(0.55f, (float)Screen.width / Mathf.Max(1, Screen.height));
        float scale = aspect < 1.4f ? Mathf.Min(1.5f, 1.4f / aspect) : 1f;
        float fov = aspect < 1.15f ? 48f : 42f;
        Vector3 pos, look;
        if (camView == "top") { pos = new Vector3(0, 3.6f * scale, -1.15f); look = new Vector3(0, 0, -0.2f); }
        else { pos = new Vector3(0, 1.9f * (1f + (scale - 1f) * 0.55f), MP_FRONT_Z - 2.55f * scale); look = new Vector3(0, 0.32f, 0.2f); }
        ApplyCameraFeel(pos, Quaternion.LookRotation(look - pos), fov, false);
    }
}
