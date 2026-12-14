using System;
using System.Collections;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.Networking;
using static GachaConfig;

/// <summary>
/// gacha.silverruler.xyz 의 RapierUfoMachine3D(Rapier3D + Three.js) 엔진을 Unity PhysX 로 1:1 이식한 크레인 엔진.
///  - 피규어(2집게 · 2-Bar 브릿지) / 인형(4집게 · 산더미 + 배출구) / 밀판(4집게 · 왕복 밀대 + 캡슐) 3종
///  - 관절 구성(갠트리 → 윈치(직선, PD 320/48) → 짐벌 X/Z 흔들림(PD 26/7, 24/6.5) → 헤드 → 집게(PD 150/22))과
///    단계 로직(하강·정지감지·체결·리프트·운반·드랍·안정화), 특수 연출(밸런스 캐치/극한 드르륵/니어니어/강한 집게) 판정 모두 원본 수치 그대로.
///  - 내부 로직은 원본과 똑같이 "Rapier(서버) 좌표"로 계산하고, Unity 물체를 움직이거나 읽을 때만 R()/RQ() 로 변환한다.
///  - 비주얼은 Three.js 수치를 그대로 쓰기 위해 Mirror 노드(scale z=-1) 아래에 Three 좌표로 만든다.
/// React(gacha2 페이지)가 UI/턴/가챠권/결과 전송을 담당하고, 이 엔진은 simControlRef 자리에서 물리·렌더링만 담당한다.
/// </summary>
public partial class CraneGame : MonoBehaviour
{
    // ---- 레이어 (원본 충돌 그룹) ----
    public const int L_ARM = 8, L_BAR = 9, L_PRIZE = 10, L_STAGE = 11, L_ENV = 12, L_HEAD = 13, L_INTERNAL = 14;

    enum Kind { Figure, Plush, Pusher, Capsule }

#if UNITY_WEBGL && !UNITY_EDITOR
    [DllImport("__Internal")] static extern int AialIsEmbedded();
    [DllImport("__Internal")] static extern void AialEmit(string type, string payload);
#else
    static int AialIsEmbedded() => 0;
    static void AialEmit(string type, string payload) { }
#endif
    static void Emit(string type, string payload) => AialEmit(type, payload);
    static void Emit(string type, JObject o) => AialEmit(type, o.ToString(Newtonsoft.Json.Formatting.None));

    class Arm
    {
        public Rigidbody rb; public HingeJoint joint; public int openSign; public Vector3 outDir; public bool verified;
        public bool zAxis; public int side;
        public Quaternion baseRot = Quaternion.identity;   // 밀판: 4발 집게를 2·5·8·11시 방향으로 회전
    }

    class Prize
    {
        public string id; public Kind kind; public int slot; public Rigidbody rb;
        public Vector3 startPosR; public Quaternion startRotR;   // 턴 시작 시점 (Rapier 좌표)
        public Vector3 dims; public bool isInitial; public string texKey;
        public MeshRenderer boxRenderer; public MeshFilter plushFilter;
    }

    // ---- 설정 ----
    Kind kind = Kind.Figure;
    int machineIndex = 3;
    float redBarHalfZ = 0.46f, outerBarHalfZ = 1.05f, outerBarY = 1.08f;
    float headScale = 0.96f, armLengthScale = 0.96f, armSizeScale = 1.04f;
    float clawTipFriction = 0.72f, barRingFriction = 1.19f, massScale = 1.5f;
    bool useComOffset = true;
    // 12-06 피규어 "순수 물리" 모드: 연출(밸런스 캐치·극한 드르륵) 대신 매 판 똑같은 집게 힘 규칙.
    //  figScripted=true 면 예전 연출 방식 (시뮬레이터 비교용)
    bool figScripted = false;
    float figGripRelax = 0.20f;   // 리프트 동안 집게가 풀리는 양 (rad, 닫힘 목표 + 이 값까지)
    float figTopBump = 1.2f;      // 꼭대기 도착 덜컹 세기
    bool simMode;                 // 에디터 시뮬레이터 (연출·슬로모션 끔)
    Vector3 simLastDrop;          // 시뮬레이터: 마지막으로 떨어진 위치
    string winSignUrl, pushTopUrl;

    bool FourProng => kind == Kind.Plush || kind == Kind.Pusher;
    bool IsPlush => kind == Kind.Plush;
    bool IsPusher => kind == Kind.Pusher;
    bool IsCapsule => kind == Kind.Capsule;
    // 12-07 인형 기계별 배출구 (conf "chute": {inX, backZ, wallH}) — 없으면 기본 (안쪽 x -0.56, 뒤 z 0.40, 가드 1.55)
    bool chuteCustom; float chInX = -0.56f, chBackZ = 0.40f, chWallH = PLUSH_CHUTE_WALL_HEIGHT;
    float ChuteInX => chInX;
    float ChuteBackZ => chBackZ;
    float ChuteWallH => chWallH;
    float PlushChuteHomeX => chuteCustom ? (-1.78f + chInX) / 2f + 0.02f : PLUSH_CHUTE_HOME_X;
    float PlushChuteHomeZ => chuteCustom ? (chBackZ + 1.88f) / 2f - 0.08f : PLUSH_CHUTE_HOME_Z;
    // 12-07 집게 발 수 (4 기본 · 3 삼발이 · 2 양갈래) / 파워 집게 확률
    int prongs = 4; float strongChance = 0.22f, plushLoose = 0.48f;   // plushLoose: 운반 중 보통 판의 집게 풀림 (rad)
    // 12-07 경사 피규어(렘·레제): 들어 올린 뒤 앞으로 운반하다가 놓는다. 운반 중 집게가 풀리는 정도
    float slopeCarryRelax = 0.10f, slopeHold = 0.3f; bool slopeHoldTurn;   // slopeHold: 운반 끝까지 꽉 쥐는 판 확률 (나머지는 운반 시작과 함께 풀림)
    bool pusherPendingDrop;

    // 파생값 (Rapier 좌표)
    float armPivotX, armBottomReach, effectiveDropY, effectiveLiftY, homeX, homeY, homeZ;
    GachaConfig.ArmSegment[] segs;

    // ---- 씬 오브젝트 ----
    Transform stageRoot, stageVis, dynVis;
    Rigidbody gantryRb, carrierRb, gimbalRb, headRb, sliderRb;
    readonly List<Arm> arms = new List<Arm>();
    readonly List<Collider> armColliders = new List<Collider>();
    readonly List<Collider> redRingColliders = new List<Collider>();
    readonly List<(Transform t, int sign, bool ring)> redBarParts = new List<(Transform, int, bool)>();
    Transform gantryBeam, trolley, cable, aimRing, aimBeam, sliderVis;
    Material aimRingMat, aimBeamMat;
    readonly Dictionary<string, Prize> prizes = new Dictionary<string, Prize>();
    float pusherSliderCenterY;

    // ---- 상태 (원본 sim 객체) ----
    string phase = "idle";
    float gantryX, gantryZ, targetHeadY, phaseTimer, settleQuietTime;
    readonly HashSet<string> wonSet = new HashSet<string>();
    readonly Dictionary<string, float> liftStartY = new Dictionary<string, float>();
    bool effectTriggeredThisTurn, balanceCatchTurn, extremeDrrTurn, nearNearTriggeredThisTurn, plushStrongGripTurn, liftTopBumpApplied;
    float lastHeadYForStall, descendStallTimer, liftTopHoldTimer, carryStopHoldTimer, releaseClearTimer, carryTraveled, carryAxisPauseTimer, pusherPhase;
    string carryAxisStage = "x";
    float armTarget = CLAW_OPEN_ANGLE;
    bool fmUp, fmDown, fmLeft, fmRight;
    float clawBuiltAt;

    // ---- 임베디드 / 관전 ----
    bool embedded;
    string camView = "front";
    float tiptoeDeg;
    float liveTimer;
    JObject spectateFrame;
    bool spectating;
    float specGX, specGZ;

    Camera cam;
    Material matBase, matGlass, matNeon, matCutout;
    readonly Dictionary<string, PhysicsMaterial> pmCache = new Dictionary<string, PhysicsMaterial>();
    readonly Dictionary<string, Texture2D> texCache = new Dictionary<string, Texture2D>();
    readonly Dictionary<string, List<Action<Texture2D>>> texPending = new Dictionary<string, List<Action<Texture2D>>>();
    readonly Dictionary<string, Mesh> geoCache = new Dictionary<string, Mesh>();
    readonly Dictionary<string, List<MeshFilter>> geoPending = new Dictionary<string, List<MeshFilter>>();
    readonly Dictionary<string, (string front, string side)> figureTex = new Dictionary<string, (string, string)>();

    static readonly HashSet<string> AimPhases = new HashSet<string> { "free_move", "ready_right", "moving_right", "ready_up", "moving_up" };
    static readonly HashSet<string> AutoPhases = new HashSet<string> { "descending", "closing", "lifting", "carrying", "releasing", "settling" };

    // ======================================================================
    void Awake()
    {
        Application.targetFrameRate = 60;
        Time.fixedDeltaTime = 1f / 120f;
        // 12-07: 한 프레임에 따라잡는 물리 스텝 상한 (무거운 순간에 화면이 수십 초 멈추지 않고 잠깐 느려지기만)
        Time.maximumDeltaTime = 1f / 15f;
        Physics.gravity = new Vector3(0, -9.81f, 0);
        Physics.defaultSolverIterations = 12;
        Physics.defaultSolverVelocityIterations = 4;
        Physics.defaultMaxAngularSpeed = 50f;
        SetupLayers();

        embedded = AialIsEmbedded() == 1;
#if UNITY_WEBGL && !UNITY_EDITOR
        if (embedded) WebGLInput.captureAllKeyboardInput = false;
#endif
        matBase = Resources.Load<Material>("Materials/Base");
        matGlass = Resources.Load<Material>("Materials/Glass");
        matNeon = Resources.Load<Material>("Materials/Neon");
        matCutout = Resources.Load<Material>("Materials/Cutout");

        BuildLights();
        BuildCamera();
        Rebuild();
    }

    void Start()
    {
        if (embedded) Emit("ready", "{}");
        else
        {
            // 단독(/unity/) 테스트: 프리렌 #4 기본 박스
            JsSetItems("[{\"id\":\"solo\",\"kind\":\"figure\",\"slot\":3,\"position\":[0,1.07,0],\"quaternion\":[0,0,0,1],\"w\":0.54,\"h\":0.52,\"d\":1.32,\"mass\":1.25,\"friction\":0.45,\"com\":[0,-0.02,0.02],\"isInitial\":true,\"frontBg\":\"#0e7490\",\"sideBg\":\"#083344\"}]");
        }
    }

    static void SetupLayers()
    {
        int[] all = { 0, L_ARM, L_BAR, L_PRIZE, L_STAGE, L_ENV, L_HEAD, L_INTERNAL };
        foreach (var a in all) foreach (var b in all) Physics.IgnoreLayerCollision(a, b, true);
        void On(int a, int b) => Physics.IgnoreLayerCollision(a, b, false);
        On(L_PRIZE, L_PRIZE); On(L_PRIZE, L_ENV); On(L_PRIZE, L_BAR); On(L_PRIZE, L_STAGE); On(L_PRIZE, L_HEAD); On(L_PRIZE, L_ARM);
        On(L_ARM, L_STAGE); On(L_HEAD, L_STAGE);
    }

    // ======================================================================
    // React → Unity  (SendMessage("Game", 메서드, 문자열))
    // ======================================================================

    /// {"kind","machineIndex", 프로필(redBarHalfZ...clawTipFriction), "barRingFriction","massScale","useComOffset","winSign","pushTop"}
    public void JsConfigure(string json)
    {
        JsMedalExit();
        JsLobbyExit();
        var o = JObject.Parse(json);
        string k = (string)o["kind"] ?? "figure";
        kind = k == "capsule" ? Kind.Capsule : k == "plush" ? Kind.Plush : k == "pusher" ? Kind.Pusher : Kind.Figure;
        machineIndex = (int?)o["machineIndex"] ?? machineIndex;
        redBarHalfZ = F(o["redBarHalfZ"], 0.455f);
        outerBarHalfZ = F(o["outerBarHalfZ"], 1.02f);
        outerBarY = F(o["outerBarY"], 1.06f);
        headScale = F(o["headScale"], 1f);
        armLengthScale = F(o["armLengthScale"], 1f);
        armSizeScale = F(o["armSizeScale"], 1f);
        clawTipFriction = F(o["clawTipFriction"], 0.62f);
        barRingFriction = F(o["barRingFriction"], 1.19f);
        massScale = F(o["massScale"], 1.5f);
        useComOffset = (bool?)o["useComOffset"] ?? true;
        figScripted = (bool?)o["figScripted"] ?? false;
        chuteCustom = o["chute"] is JObject;
        chInX = chuteCustom ? F(o["chute"]["inX"], -0.56f) : -0.56f;
        chBackZ = chuteCustom ? F(o["chute"]["backZ"], 0.40f) : 0.40f;
        chWallH = chuteCustom ? F(o["chute"]["wallH"], PLUSH_CHUTE_WALL_HEIGHT) : PLUSH_CHUTE_WALL_HEIGHT;
        prongs = Mathf.Clamp((int?)o["prongs"] ?? 4, 2, 4);
        strongChance = Mathf.Clamp01(F(o["strongChance"], 0.22f));
        plushLoose = F(o["plushLoose"], 0.48f);
        slopeCarryRelax = F(o["slopeCarryRelax"], 0.10f);
        slopeHold = Mathf.Clamp01(F(o["slopeHold"], 0.3f));
        ConfigureCut(o);
        figGripRelax = F(o["figGripRelax"], 0.20f);
        figTopBump = F(o["figTopBump"], 1.2f);
        winSignUrl = (string)o["winSign"];
        pushTopUrl = (string)o["pushTop"];
        backboardUrl = (string)o["backboard"];
        floorUrl = (string)o["floorMat"];
        spectating = false; spectateFrame = null;
        ConfigureSpecial(o);
        ConfigureSetup(o);
        Rebuild();
    }

    public void JsTuning(string json)
    {
        var o = JObject.Parse(json);
        clawTipFriction = F(o["clawTipFriction"], clawTipFriction);
        barRingFriction = F(o["barRingFriction"], barRingFriction);
        massScale = F(o["massScale"], massScale);
        useComOffset = (bool?)o["useComOffset"] ?? useComOffset;
        tuneTimeScale = Mathf.Clamp(F(o["timeScale"], 1f), 0.25f, 1.5f);
        Time.timeScale = slowMoEndReal > 0f ? tuneTimeScale * slowMoFactor : tuneTimeScale;
        var tip = PM(clawTipFriction, 0);
        foreach (var c in armColliders) if (c) c.sharedMaterial = tip;
        var ring = PM(barRingFriction, 0);
        foreach (var c in redRingColliders) if (c) c.sharedMaterial = ring;
    }

    /// 대기 중 상품 동기화
    public void JsSetItems(string json)
    {
        if (spectating || phase != "idle") return;
        SyncItems(JArray.Parse(json), false);
        ApplyFreeze();
    }

    /// 튜닝(무게 배율 등) 변경 후 현재 위치 그대로 상품 재생성
    public void JsRebuildPrizes()
    {
        var arr = new JArray();
        foreach (var p in prizes.Values)
        {
            if (!p.rb) continue;
            var src = p.rb.GetComponent<PrizeData>();
            if (src == null) continue;
            var o = (JObject)src.json.DeepClone();
            o["position"] = new JArray(ToServerPos(p.rb.position));
            o["quaternion"] = new JArray(ToServerQuat(p.rb.rotation.normalized));
            arr.Add(o);
        }
        SyncItems(arr, true);
        ApplyFreeze();
    }

    /// 내 턴 시작
    public void JsPrepareTurn(string json)
    {
        if (spectating) EndSpectate();
        ResetClawToHome();
        SyncItems(JArray.Parse(json), false);
        foreach (var p in prizes.Values)
        {
            p.startPosR = R(p.rb.position);
            p.startRotR = RQ(p.rb.rotation);
        }
        wonSet.Clear();
        ttAimRad = 0f;
        ApplyFreeze();
    }

    public void JsResetClaw() { ResetClawToHome(); }

    /// React 주도 단계 (idle / free_move / ready_right / moving_right / ready_up / moving_up)
    public void JsSetPhase(string p)
    {
        p = string.IsNullOrEmpty(p) ? "idle" : p;
        if (p == phase) return;
        phase = p;
        upLimitTimer = 0f;
        pusherPendingDrop = false;
        if (p == "idle") ResetFreeMove();
        ApplyFreeze();
    }

    public void JsFreeMove(string s)
    {
        // "u,d,l,r" 각 0/1
        var p = (s ?? "0,0,0,0").Split(',');
        fmUp = p.Length > 0 && p[0] == "1"; fmDown = p.Length > 1 && p[1] == "1";
        fmLeft = p.Length > 2 && p[2] == "1"; fmRight = p.Length > 3 && p[3] == "1";
    }

    public void JsStartDescending()
    {
        if (spectating || AutoPhases.Contains(phase)) return;
        // 밀판: 아직 캡슐 구역에 못 들어갔으면 들어간 직후 하강 (PUSH판 앞 구역에서는 절대 하강 금지)
        if (IsPusher && gantryX < PUSHER_AIM_MIN_X) { pusherPendingDrop = true; return; }
        StartDescending();
    }

    /// STOP 버튼: 하강 도중 그 자리에서 즉시 집게를 닫고 들어올린다 (피규어/인형)
    public void JsStopDescend()
    {
        if (spectating || phase != "descending" || IsPusher) return;
        float cur = HeadR.y;
        targetHeadY = Mathf.Clamp(cur, effectiveDropY, targetHeadY + 0.02f);
        Shake(0.14f);
        Tone(520, 0.07f, "square", 0.06f);
        phaseTimer = 0;
        SetPhase("closing");
    }

    public void JsSetCamera(string s)
    {
        var p = (s ?? "front|0").Split('|');
        camView = p[0];
        tiptoeDeg = p.Length > 1 && float.TryParse(p[1], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out float t) ? t : 0f;
    }

    public void JsRedBar(string s)
    {
        if (!float.TryParse(s, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out float hz)) return;
        redBarHalfZ = hz;
        foreach (var (t, sign, ring) in redBarParts)
        {
            if (!t) continue;
            var lp = t.localPosition;
            // 비주얼(Three 좌표, Mirror 아래)과 콜라이더(Unity 좌표)를 구분: 콜라이더는 물리 루트 직속
            bool isCollider = t.GetComponent<Collider>() != null;
            t.localPosition = new Vector3(lp.x, lp.y, isCollider ? -sign * hz : sign * hz);
        }
    }

    /// 피규어 상자 텍스처 (JS 캔버스로 gacha 와 동일하게 그린 정면/측면 이미지 blob URL)
    public void JsSetTexture(string json)
    {
        var o = JObject.Parse(json);
        string key = (string)o["key"];
        if (string.IsNullOrEmpty(key)) return;
        figureTex[key] = ((string)o["front"], (string)o["side"]);
        foreach (var p in prizes.Values) if (p.texKey == key) ApplyFigureTex(p);
    }

    public void JsSpectate(string json)
    {
        if (AutoPhases.Contains(phase)) return;
        try { spectateFrame = JObject.Parse(json); } catch { return; }
        if (!spectating)
        {
            spectating = true;
            SetCraneKinematic(true);
            foreach (var p in prizes.Values) if (p.rb) p.rb.isKinematic = true;
            specGX = gantryX; specGZ = gantryZ;
        }
    }

    public void JsSpectateEnd() { EndSpectate(); }

    void EndSpectate()
    {
        if (!spectating) return;
        spectating = false;
        spectateFrame = null;
        SetCraneKinematic(false);
        ResetClawToHome();
        ApplyFreeze();
    }

    // ======================================================================
    // 빌드
    // ======================================================================
    void Rebuild()
    {
        if (stageRoot) DestroyImmediate(stageRoot.gameObject);
        prizes.Clear(); arms.Clear(); armColliders.Clear(); redRingColliders.Clear(); redBarParts.Clear();
        phase = "idle";

        stageRoot = new GameObject("Stage").transform;
        stageVis = Mirror(stageRoot, "Visual (Three coords)");
        dynVis = Mirror(stageRoot, "Dynamic Visual (Three coords)");

        if (IsCapsule)
        {
            BuildCapsuleStage();
            return;
        }

        headScale = Mathf.Max(0.5f, headScale);
        segs = FourProng ? PLUSH_ARM_SEGMENTS : ARM_SEGMENTS;
        armPivotX = (FourProng ? 0.20f : 0.22f) * headScale;
        armBottomReach = (FourProng ? 0.462f : 0.935f) * armLengthScale;
        effectiveDropY = FourProng
            ? (float)Math.Round(PLUSH_FLOOR_Y + armBottomReach + (IsPusher ? 0.03f : 0.045f), 3)
            : (float)Math.Round(CLAW_DROP_Y + (armLengthScale - 1f) * 0.86f, 3);
        effectiveLiftY = FourProng ? 3.36f : CLAW_LIFT_Y;
        homeX = IsPusher ? PUSHER_DROP_HOME_X : IsPlush ? PlushChuteHomeX : CLAW_HOME_X;
        homeY = FourProng ? effectiveLiftY : CLAW_HOME_Y;
        homeZ = IsPusher ? PUSHER_DROP_HOME_Z : IsPlush ? PlushChuteHomeZ : CLAW_HOME_Z;

        BuildCabinet();
        BuildCrane();
        ResetClawToHome();
    }

    static Transform Mirror(Transform parent, string name)
    {
        var t = new GameObject(name).transform;
        t.SetParent(parent, false);
        t.localScale = new Vector3(1, 1, -1);
        return t;
    }

    // ---- 재질 ----
    static Color Hex(string hex, Color fb = default) => !string.IsNullOrEmpty(hex) && ColorUtility.TryParseHtmlString(hex, out var c) ? c : fb;

    Material Std(string hex, float metal, float rough, string emHex = null, float emI = 0f)
    {
        Material m;
        if (!string.IsNullOrEmpty(emHex) && emI > 0f)
        {
            m = new Material(matNeon);
            m.SetColor("_EmissionColor", Hex(emHex) * emI);
        }
        else m = new Material(matBase);
        m.color = Hex(hex, Color.white);
        m.SetFloat("_Metallic", metal);
        m.SetFloat("_Glossiness", Mathf.Clamp01(1f - rough));
        return m;
    }

    Material Trans(string hex, float alpha)
    {
        var m = new Material(matGlass);
        var c = Hex(hex, Color.white); c.a = alpha;
        m.color = c;
        // Three MeshPhysicalMaterial(opacity) 처럼 보이도록 반사광을 줄임 (Glass 기본 0.95 는 너무 하얗게 번쩍임)
        m.SetFloat("_Glossiness", 0.35f);
        m.SetFloat("_Metallic", 0f);
        return m;
    }

    PhysicsMaterial PM(float friction, float restitution)
    {
        string key = $"{friction:F3}_{restitution:F3}";
        if (pmCache.TryGetValue(key, out var pm)) return pm;
        pm = new PhysicsMaterial(key)
        {
            dynamicFriction = friction, staticFriction = friction, bounciness = restitution,
            frictionCombine = PhysicsMaterialCombine.Average, bounceCombine = PhysicsMaterialCombine.Average,
        };
        pmCache[key] = pm;
        return pm;
    }

    // ---- Three 좌표 비주얼 헬퍼 (Mirror 노드 아래) ----
    GameObject V(Transform parent, Mesh mesh, Material mat, Vector3 pos, Quaternion? rot = null, Vector3? scale = null, string name = "v")
    {
        var g = new GameObject(name);
        g.transform.SetParent(parent, false);
        g.transform.localPosition = pos;
        g.transform.localRotation = rot ?? Quaternion.identity;
        g.transform.localScale = scale ?? Vector3.one;
        g.AddComponent<MeshFilter>().sharedMesh = mesh;
        var r = g.AddComponent<MeshRenderer>();
        r.sharedMaterial = mat;
        return g;
    }

    // ---- 정적 콜라이더 (Rapier 좌표로 지정 → Unity 변환) ----
    GameObject BoxCol(Transform parent, Vector3 cR, Vector3 half, Quaternion? qR, float friction, float restitution, int layer, string name = "col")
    {
        var g = new GameObject(name) { layer = layer };
        g.transform.SetParent(parent, false);
        g.transform.position = R(cR);
        g.transform.rotation = qR.HasValue ? RQ(qR.Value) : Quaternion.identity;
        var c = g.AddComponent<BoxCollider>();
        c.size = half * 2f;
        c.sharedMaterial = PM(friction, restitution);
        return g;
    }

    /// Rapier cylinder(halfHeight, radius) — Y축 원기둥. qR 로 회전.
    GameObject CylCol(Transform parent, Vector3 cR, float halfH, float radius, Quaternion qR, float friction, int layer, string name = "cyl")
    {
        var g = new GameObject(name) { layer = layer };
        g.transform.SetParent(parent, false);
        g.transform.position = R(cR);
        g.transform.rotation = RQ(qR);
        g.transform.localScale = new Vector3(radius * 2f, halfH * 2f, radius * 2f);
        var mc = g.AddComponent<MeshCollider>();
        mc.sharedMesh = MeshGen.ColliderCylinder;
        mc.convex = true;
        mc.sharedMaterial = PM(friction, 0);
        return g;
    }

    // ---- 조명 / 카메라 ----
    void BuildLights()
    {
        RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
        RenderSettings.ambientLight = Hex("#cbd5e1") * 0.5f;

        var spot = new GameObject("Main Spot").AddComponent<Light>();
        spot.type = LightType.Spot; spot.color = Hex("#fffbeb"); spot.intensity = 2.5f; spot.range = 22f; spot.spotAngle = 2f * 180f / 3.1f;
        spot.shadows = LightShadows.Soft; spot.shadowStrength = 0.6f;
        spot.transform.position = R(0, 6.5f, 2.2f);
        spot.transform.LookAt(Vector3.zero);

        var dir = new GameObject("Fill").AddComponent<Light>();
        dir.type = LightType.Directional; dir.intensity = 0.25f; dir.color = Hex("#e2e8f0");
        dir.transform.rotation = Quaternion.Euler(50f, 20f, 0f);

        AddPoint(R(-2.1f, 2.5f, 1.2f), "#10b981", 2.2f, 12f);
        AddPoint(R(2.1f, 2.5f, 1.2f), "#f59e0b", 2.0f, 12f);
        AddPoint(R(0, -0.7f, 0), "#14b8a6", 2.0f, 9f);
    }

    void AddPoint(Vector3 p, string hex, float intensity, float range)
    {
        var l = new GameObject("Point").AddComponent<Light>();
        l.type = LightType.Point; l.color = Hex(hex); l.intensity = intensity; l.range = range;
        l.transform.position = p;
    }

    void BuildCamera()
    {
        cam = new GameObject("Main Camera").AddComponent<Camera>();
        cam.tag = "MainCamera";
        cam.clearFlags = CameraClearFlags.SolidColor;
        cam.backgroundColor = Hex("#040c14");
        cam.nearClipPlane = 0.1f;
        cam.farClipPlane = 100f;
        ApplyCamera(true);
    }

    /// 원본 getCameraPose (Three 좌표 → z 반전)
    void ApplyCamera(bool snap)
    {
        float aspect = Mathf.Max(0.55f, (float)Screen.width / Mathf.Max(1, Screen.height));
        float scale = aspect < 1.48f ? Mathf.Min(1.95f, 1.52f / aspect) : 1f;
        float fov = aspect < 1.15f ? 48f : 42f;
        Vector3 pos, look;
        if (IsCapsule)
        {
            float halfTanV = Mathf.Tan(fov * 0.5f * Mathf.Deg2Rad);
            float fitHorizZ = 0.80f + 0.96f / Mathf.Max(0.25f, halfTanV * aspect);
            float frontZ = Mathf.Max(4.50f, fitHorizZ);
            if (camView == "top")
            {
                pos = R(0, 3.85f * Mathf.Max(1f, scale * 0.72f), 0.35f);
                look = R(0, 1.48f, 0f);
            }
            else if (camView == "right")
            {
                pos = R(Mathf.Max(3.60f, fitHorizZ), 1.45f, 0.35f);
                look = R(0, 1.32f, 0f);
            }
            else
            {
                float tip = Mathf.Clamp(tiptoeDeg, 0f, 45f);
                float lookY = tip <= 0f ? 1.26f : Mathf.Lerp(1.26f, 1.56f, tip / 45f);
                float baseY = 1.36f;
                float dy = baseY - 1.26f;
                float radius = Mathf.Sqrt(dy * dy + frontZ * frontZ);
                float baseElev = Mathf.Atan2(dy, frontZ);
                float elev = baseElev + (tip / 45f) * (58f * Mathf.Deg2Rad - baseElev);
                pos = tip <= 0f ? R(0, baseY, frontZ) : R(0, lookY + radius * Mathf.Sin(elev), radius * Mathf.Cos(elev));
                look = R(0, lookY, 0f);
            }
            ApplyCameraFeel(pos, Quaternion.LookRotation(look - pos), fov, snap);
            return;
        }
        if (camView == "top")
        {
            pos = R(0, 7.45f * Mathf.Max(1f, scale * 0.88f), 0.62f);
            look = R(0, 0.78f, 0.08f);
        }
        else if (camView == "right")
        {
            pos = R(5.35f * Mathf.Max(1f, scale * 0.85f), 2.48f * (1f + (scale - 1f) * 0.3f), 0);
            look = R(0, 1.05f, 0);
        }
        else
        {
            float lookY = 0.98f;
            float baseY = 3.55f * (1f + (scale - 1f) * 0.62f);
            float baseZ = 5.25f * scale;
            // 12-07 줄 끊기: 천장 칼날 바와 줄이 보이도록 낮고 멀리서, 위쪽을 본다
            if (CutMode) { lookY = 1.6f; baseY = 2.75f * (1f + (scale - 1f) * 0.62f); baseZ = 6.3f * scale; }
            float tip = Mathf.Clamp(tiptoeDeg, 0f, 45f);
            float dy = baseY - lookY;
            float radius = Mathf.Sqrt(dy * dy + baseZ * baseZ);
            float baseElev = Mathf.Atan2(dy, baseZ);
            float elev = baseElev + (tip / 45f) * (56.2f * Mathf.Deg2Rad - baseElev);
            pos = tip <= 0f ? R(0, baseY, baseZ) : R(0, lookY + radius * Mathf.Sin(elev), radius * Mathf.Cos(elev));
            look = R(0, lookY, 0);
        }
        ApplyCameraFeel(pos, Quaternion.LookRotation(look - pos), fov, snap);
    }

    // ======================================================================
    // 캐비닛 / 스테이지 (원본 Three/Rapier 수치)
    // ======================================================================
    void BuildCabinet()
    {
        var phys = new GameObject("Physics").transform;
        phys.SetParent(stageRoot, false);

        BuildRealCabinet();

        if (!FourProng)
        {
            var rampMat = StreakGlass(0.9f);
            V(stageVis, MeshGen.BoxSingle(BAR_LENGTH, 0.05f, 0.84f), rampMat, new Vector3(0, 1.24f, 1.86f), ThreeEuler(-0.72f, 0, 0), name: "Front Ramp");
            V(stageVis, MeshGen.BoxSingle(BAR_LENGTH, 0.05f, 0.84f), rampMat, new Vector3(0, 1.24f, -1.86f), ThreeEuler(0.72f, 0, 0), name: "Back Ramp");
            if (IsSlope) BuildSlopeStage(phys);
            else { BuildBars(phys); BuildBarSupports(); }
        }
        if (IsPlush) BuildPlushStage(phys);
        if (IsPusher) BuildPusherStage(phys);

        // ---- 환경 콜라이더 ----
        foreach (var wx in new[] { -CABINET_HALF_X - 0.1f, CABINET_HALF_X + 0.1f })
            BoxCol(phys, new Vector3(wx, 1.2f, 0), new Vector3(0.1f, 2.5f, 2.3f), null, 0.25f, 0, L_ENV, "Side Wall");
        if (FourProng)
        {
            foreach (var wz in new[] { -1.92f, 1.92f })
                BoxCol(phys, new Vector3(0, 1.35f, wz), new Vector3(CABINET_HALF_X + 0.12f, 1.55f, 0.08f), null, 0.22f, 0, L_ENV, "Front/Back Wall");
        }
        else
        {
            BoxCol(phys, new Vector3(0, 1.24f, 1.86f), new Vector3(BAR_LENGTH / 2, 0.03f, 0.42f), ThreeEuler(-0.72f, 0, 0), 0.22f, 0, L_ENV, "Front Ramp");
            BoxCol(phys, new Vector3(0, 1.24f, -1.86f), new Vector3(BAR_LENGTH / 2, 0.03f, 0.42f), ThreeEuler(0.72f, 0, 0), 0.22f, 0, L_ENV, "Back Ramp");
        }
        BoxCol(phys, new Vector3(0, -1.55f, 0), new Vector3(2.2f, 0.1f, 2.3f), null, 0.55f, 0.05f, L_ENV, "Floor");

        // 조준 레이저
        // 조준 레이저: 발광 재질 (밝은 백보드/바닥 위에서도 또렷하게)
        aimRingMat = new Material(matNeon) { color = Hex("#34d399") };
        aimRingMat.SetColor("_EmissionColor", Hex("#34d399") * 2.4f);
        aimBeamMat = new Material(matNeon) { color = Hex("#34d399") };
        aimBeamMat.SetColor("_EmissionColor", Hex("#34d399") * 1.8f);
        aimRing = V(dynVis, MeshGen.Ring(0.14f, 0.21f, 24), aimRingMat, Vector3.zero, ThreeEuler(-Mathf.PI / 2, 0, 0), name: "Aim Ring").transform;
        aimBeam = V(dynVis, MeshGen.Cylinder(0.009f, 0.009f, 1.7f, 8), aimBeamMat, Vector3.zero, name: "Aim Beam").transform;
        cable = V(dynVis, MeshGen.Cylinder(0.011f, 0.011f, 1f, 8), Std("#9ca3af", 0.95f, 0.35f), Vector3.zero, name: "Steel Cable").transform;
    }

    void BuildBars(Transform phys)
    {
        var barMat = Std("#e2e8f0", 0.92f, 0.14f);
        var redRing = Std("#f43f5e", 0f, 0.55f, "#e11d48", 0.4f);
        var blueRing = Std("#38bdf8", 0f, 0.55f, "#0284c7", 0.35f);
        float[] ringX = { -1.5f, -1.0f, -0.5f, 0f, 0.5f, 1.0f, 1.5f };
        var qBar = new Quaternion(0, 0, Mathf.Sqrt(0.5f), Mathf.Sqrt(0.5f));   // Rapier: Y축 원기둥을 X축으로
        var specs = new[]
        {
            (y: BAR_Y, z: -redBarHalfZ, outer: false, sign: -1),
            (y: BAR_Y, z: redBarHalfZ, outer: false, sign: 1),
            (y: outerBarY, z: -outerBarHalfZ, outer: true, sign: -1),
            (y: outerBarY, z: outerBarHalfZ, outer: true, sign: 1),
        };
        foreach (var s in specs)
        {
            var bar = V(stageVis, MeshGen.Cylinder(BAR_RADIUS, BAR_RADIUS, BAR_LENGTH, 24), barMat, new Vector3(0, s.y, s.z), ThreeEuler(0, 0, Mathf.PI / 2), name: "Bar");
            var col = CylCol(phys, new Vector3(0, s.y, s.z), BAR_LENGTH / 2, BAR_RADIUS, qBar, s.outer ? 0.34f : 0.28f, L_BAR, "Bar");
            if (!s.outer) { redBarParts.Add((bar.transform, s.sign, false)); redBarParts.Add((col.transform, s.sign, false)); }
            foreach (var rx in ringX)
            {
                var ring = V(stageVis, MeshGen.Torus(BAR_RADIUS + 0.009f, 0.016f, 10, 24), s.outer ? blueRing : redRing, new Vector3(rx, s.y, s.z), ThreeEuler(0, Mathf.PI / 2, 0), name: "Ring");
                var rc = CylCol(phys, new Vector3(rx, s.y, s.z), 0.022f, BAR_RADIUS + 0.006f, qBar, s.outer ? 0.55f : barRingFriction, L_BAR, "Ring");
                if (!s.outer)
                {
                    redRingColliders.Add(rc.GetComponent<Collider>());
                    redBarParts.Add((ring.transform, s.sign, true)); redBarParts.Add((rc.transform, s.sign, true));
                }
            }
        }
    }

    void BuildPlushStage(Transform phys)
    {
        if (CutMode) { BuildCutStage(phys); return; }
        // 바닥: 오른쪽 큰 판 (배출구 안쪽 x ~ 1.78, 앞뒤 전체) + 왼쪽 뒤 판 (배출구 뒤). 배출구 = x -1.78 ~ ChuteInX, z ChuteBackZ ~ 1.88
        float ix = ChuteInX, bz = ChuteBackZ, wh = ChuteWallH;
        float rw = 1.78f - ix + 0.0f, lw = ix + 1.78f, ld = bz + 1.88f;
        var slabs = new[] { (cx: (ix + 1.78f) / 2f + 0.0f, cy: PLUSH_FLOOR_Y - 0.06f, cz: 0f, w: rw + 0.0f, h: 0.12f, d: 3.76f), (cx: (-1.78f + ix) / 2f, cy: PLUSH_FLOOR_Y - 0.06f, cz: (-1.88f + bz) / 2f, w: lw, h: 0.12f, d: ld) };
        var guards = new[]
        {
            (cx: ix, cy: PLUSH_FLOOR_Y + wh / 2, cz: (bz + 1.88f) / 2f, w: 0.06f, h: wh, d: 1.88f - bz),
            (cx: (-1.78f + ix) / 2f, cy: PLUSH_FLOOR_Y + wh / 2, cz: bz, w: lw, h: wh, d: 0.06f),
        };
        var deck = Std("#1e293b", 0.25f, 0.55f);
        foreach (var s in slabs)
        {
            V(stageVis, MeshGen.BoxSingle(s.w, s.h, s.d), deck, new Vector3(s.cx, s.cy, s.cz), name: "Plush Deck");
            BoxCol(phys, new Vector3(s.cx, s.cy, s.cz), new Vector3(s.w / 2, s.h / 2, s.d / 2), null, 0.55f, 0, L_STAGE, "Plush Deck");
        }
        var glass = Trans("#67e8f9", 0.32f);
        var rim = Std("#34d399", 0f, 0.5f, "#10b981", 0.8f);
        foreach (var g in guards)
        {
            V(stageVis, MeshGen.BoxSingle(g.w, g.h, g.d), glass, new Vector3(g.cx, g.cy, g.cz), name: "Chute Guard");
            V(stageVis, MeshGen.BoxSingle(g.w + 0.015f, 0.03f, g.d + 0.015f), rim, new Vector3(g.cx, PLUSH_FLOOR_Y + wh + 0.005f, g.cz), name: "Rim");
            BoxCol(phys, new Vector3(g.cx, g.cy, g.cz), new Vector3(g.w / 2, g.h / 2, g.d / 2), null, 0.22f, 0, L_STAGE, "Chute Guard");
        }
        Sign(winSignUrl, new Vector3(PlushChuteHomeX, -1.42f, PlushChuteHomeZ), "#064e3b");
        BuildTurntable();
    }

    /// MeshBasicMaterial(조명 무시) 대용: 알베도 0 + 발광 맵
    Material UnlitMat(string hex, string url)
    {
        var m = new Material(matNeon) { color = Color.black };
        m.SetFloat("_Glossiness", 0f);
        m.SetColor("_EmissionColor", Hex(hex));
        if (!string.IsNullOrEmpty(url))
            LoadTex(url, t => { if (!m) return; m.SetTexture("_EmissionMap", t); m.SetColor("_EmissionColor", Color.white); });
        return m;
    }

    void Sign(string url, Vector3 posThree, string fallbackHex)
    {
        V(stageVis, MeshGen.Plane(1.06f, 0.54f), UnlitMat(fallbackHex, url), posThree, ThreeEuler(-Mathf.PI / 2, 0, 0), name: "WIN Sign");
    }

    void BuildPusherStage(Transform phys)
    {
        var slabs = new[]
        {
            (cx: 0.69f, cy: PLUSH_FLOOR_Y - 0.06f, cz: 0f, w: 2.16f, h: 0.12f, d: 3.76f, f: 0.55f),
            (cx: -1.10f, cy: PUSHER_DECK_Y - 0.06f, cz: -0.6805f, w: 1.32f, h: 0.12f, d: 2.399f, f: 0.22f),   // 12-07 +5% (2.285→2.399, 앞 끝 0.519)   // 2026-12-06: 밑판 길이 -20% (뒤 끝 -1.88 고정, 길이 2.856→2.285, 앞 끝 0.976→0.405)
        };
        var pit = Std("#1e293b", 0.22f, 0.58f);
        var deckMat = Std("#0f172a", 0.45f, 0.24f, "#0c4a6e", 0.18f);
        for (int i = 0; i < slabs.Length; i++)
        {
            var s = slabs[i];
            V(stageVis, MeshGen.BoxSingle(s.w, s.h, s.d), i == 1 ? deckMat : pit, new Vector3(s.cx, s.cy, s.cz), name: "Pusher Slab");
            BoxCol(phys, new Vector3(s.cx, s.cy, s.cz), new Vector3(s.w / 2, s.h / 2, s.d / 2), null, s.f, 0, L_STAGE, "Pusher Slab");
        }
        V(stageVis, MeshGen.BoxSingle(1.32f, 0.032f, 0.035f), Std("#facc15", 0f, 0.5f, "#f59e0b", 0.95f), new Vector3(-1.10f, PUSHER_DECK_Y - 0.01f, PUSHER_DECK_FRONT_Z), name: "Cliff Rim");

        var bg = (cx: PUSHER_BARRICADE_X, cy: PLUSH_FLOOR_Y + PUSHER_BARRICADE_H / 2, cz: 0f, w: 0.06f, h: PUSHER_BARRICADE_H, d: 3.76f);
        V(stageVis, MeshGen.BoxSingle(bg.w, bg.h, bg.d), Trans("#fde68a", 0.30f), new Vector3(bg.cx, bg.cy, bg.cz), name: "Barricade");
        V(stageVis, MeshGen.BoxSingle(bg.w + 0.018f, 0.035f, bg.d + 0.015f), Std("#facc15", 0f, 0.5f, "#eab308", 0.85f), new Vector3(bg.cx, PLUSH_FLOOR_Y + PUSHER_BARRICADE_H + 0.005f, bg.cz), name: "Barricade Rim");
        BoxCol(phys, new Vector3(bg.cx, bg.cy, bg.cz), new Vector3(bg.w / 2, bg.h / 2, bg.d / 2), null, 0.20f, 0, L_STAGE, "Barricade");

        // 12-07 밀대 뒤 대각 경사판(삼각대): 밀대 윗면(0.625) 아래쪽(PR_Y_LOW=0.58)까지 매끈하게 파고들도록 배치해
        //  삼각대-밀대 사이 끼임/폭발 틈새를 원천 제거하고, 마찰 0.06으로 공처럼 스르르 굴러내리게 구성.
        Collider rampCol = null;
        {
            const float zBack = PR_Z_BACK, zFront = PR_Z_FRONT, yLow = PR_Y_LOW, yHigh = PR_Y_HIGH;
            float run = zFront - zBack, rise = yHigh - yLow, len = Mathf.Sqrt(run * run + rise * rise), ang = Mathf.Atan2(rise, run);
            var rc = new Vector3(-1.10f, (yLow + yHigh) / 2f, (zBack + zFront) / 2f);
            var rr = ThreeEuler(ang, 0, 0);
            var rampMat = Std("#334155", 0.55f, 0.3f, "#0c4a6e", 0.12f);
            V(stageVis, MeshGen.BoxSingle(1.32f, 0.03f, len), rampMat, rc, rr, name: "Pusher Back Ramp");
            rampCol = BoxCol(phys, rc, new Vector3(0.66f, 0.015f, len / 2f), rr, 0.06f, 0, L_STAGE, "Pusher Back Ramp").GetComponent<Collider>();
            // 옆 삼각 막이 (시각 가이드만 유지, 콜라이더 없음)
            var tri = Trans("#94a3b8", 0.18f);
            foreach (var sx in new[] { -1.10f - 0.66f, -1.10f + 0.66f })
            {
                V(stageVis, MeshGen.BoxSingle(0.02f, rise, run), tri, new Vector3(sx, yLow + rise / 2f, rc.z), name: "Ramp Side");
            }
            V(stageVis, MeshGen.BoxSingle(1.32f, 0.02f, 0.03f), Std("#facc15", 0f, 0.5f, "#f59e0b", 0.7f), new Vector3(-1.10f, 0.628f, -1.23f), name: "Ramp Lip");
        }

        // 왕복 밀대 (kinematic)
        pusherSliderCenterY = PUSHER_DECK_Y + PUSHER_SLIDER_HEIGHT / 2 + 0.005f;
        var slider = new GameObject("Pusher Slider") { layer = L_STAGE };
        slider.transform.SetParent(stageRoot, false);
        slider.transform.position = R(-1.10f, pusherSliderCenterY, PUSHER_SLIDER_Z_BACK);
        sliderRb = slider.AddComponent<Rigidbody>();
        sliderRb.isKinematic = true;
        sliderRb.interpolation = RigidbodyInterpolation.Interpolate;
        var sc = slider.AddComponent<BoxCollider>();
        sc.size = new Vector3(PUSHER_SLIDER_WIDTH, PUSHER_SLIDER_HEIGHT, PUSHER_SLIDER_DEPTH);
        sc.sharedMaterial = PM(0.28f, 0f);
        if (rampCol) Physics.IgnoreCollision(rampCol, sc, true);
        sliderVis = Mirror(slider.transform, "Slider Visual");
        V(sliderVis, MeshGen.BoxSingle(PUSHER_SLIDER_WIDTH, PUSHER_SLIDER_HEIGHT, PUSHER_SLIDER_DEPTH), Std("#cbd5e1", 0.72f, 0.24f), Vector3.zero, name: "Slider Body");
        V(sliderVis, MeshGen.BoxSingle(PUSHER_SLIDER_WIDTH + 0.01f, PUSHER_SLIDER_HEIGHT * 0.72f, 0.05f), Std("#ef4444", 0.25f, 0.3f, "#dc2626", 0.45f), new Vector3(0, -0.01f, PUSHER_SLIDER_DEPTH / 2 + 0.01f), name: "Bumper");
        V(sliderVis, MeshGen.Plane(PUSHER_SLIDER_WIDTH - 0.10f, PUSHER_SLIDER_DEPTH - 0.10f), UnlitMat("#0f172a", pushTopUrl), new Vector3(0, PUSHER_SLIDER_HEIGHT / 2 + 0.004f, 0), ThreeEuler(-Mathf.PI / 2, 0, 0), name: "PUSH Panel");

        Sign(winSignUrl, new Vector3(PUSHER_CHUTE_CENTER_X, -1.42f, PUSHER_CHUTE_CENTER_Z), "#451a03");
    }

    // ======================================================================
    // 크레인 (갠트리 → 캐리어(윈치) → 짐벌 → 헤드 → 집게)
    // ======================================================================
    Rigidbody Body(string name, Vector3 posU, float mass, float lin, float ang, int layer, Vector3? boxSize = null)
    {
        var g = new GameObject(name) { layer = layer };
        g.transform.SetParent(stageRoot, false);
        g.transform.position = posU;
        if (boxSize.HasValue) g.AddComponent<BoxCollider>().size = boxSize.Value;
        var rb = g.AddComponent<Rigidbody>();
        rb.mass = mass; rb.linearDamping = lin; rb.angularDamping = ang;
        rb.interpolation = RigidbodyInterpolation.Interpolate;
        rb.maxAngularVelocity = 50f;
        rb.sleepThreshold = 0f;   // setCanSleep(false)
        return rb;
    }

    static HingeJoint Hinge(Rigidbody body, Rigidbody parent, Vector3 anchor, Vector3 connectedAnchor, Vector3 axis, float spring, float damper, float target, float minDeg, float maxDeg)
    {
        var j = body.gameObject.AddComponent<HingeJoint>();
        j.connectedBody = parent;
        j.autoConfigureConnectedAnchor = false;
        j.anchor = anchor;
        j.connectedAnchor = connectedAnchor;
        j.axis = axis;
        j.useSpring = true;
        j.spring = new JointSpring { spring = spring, damper = damper, targetPosition = target };
        j.useLimits = true;
        j.limits = new JointLimits { min = minDeg, max = maxDeg };
        j.enableCollision = false;
        return j;
    }

    void BuildCrane()
    {
        var home = R(homeX, homeY, homeZ);
        var gantry = new GameObject("Gantry");
        gantry.transform.SetParent(stageRoot, false);
        gantry.transform.position = home;
        gantryRb = gantry.AddComponent<Rigidbody>();
        gantryRb.isKinematic = true;
        gantryRb.interpolation = RigidbodyInterpolation.Interpolate;

        carrierRb = Body("Carrier", home + Vector3.up * 0.18f, 0.35f, 0.8f, 2.5f, L_INTERNAL, new Vector3(0.1f, 0.08f, 0.1f));
        // 윈치: Y축만 자유 + PD(320, 48). 갠트리를 목표 높이에 두고 앵커 일치를 목표로 당김 (원본 motor target 과 동일).
        var cj = carrierRb.gameObject.AddComponent<ConfigurableJoint>();
        cj.connectedBody = gantryRb;
        cj.autoConfigureConnectedAnchor = false;
        cj.anchor = Vector3.zero;
        cj.connectedAnchor = new Vector3(0, 0.18f, 0);
        cj.xMotion = ConfigurableJointMotion.Locked; cj.zMotion = ConfigurableJointMotion.Locked; cj.yMotion = ConfigurableJointMotion.Free;
        cj.angularXMotion = cj.angularYMotion = cj.angularZMotion = ConfigurableJointMotion.Locked;
        cj.yDrive = new JointDrive { positionSpring = 320f, positionDamper = 48f, maximumForce = float.MaxValue };
        cj.targetPosition = Vector3.zero;

        gimbalRb = Body("Gimbal", home + Vector3.up * 0.18f, 0.25f, 0.5f, 1.2f, L_INTERNAL, new Vector3(0.08f, 0.08f, 0.08f));
        Hinge(gimbalRb, carrierRb, Vector3.zero, Vector3.zero, Vector3.right, 26f, 7f, 0f, -0.26f * Mathf.Rad2Deg, 0.26f * Mathf.Rad2Deg);

        headRb = Body("Head", home, 1.25f, 0.5f, 1.2f, L_HEAD);
        headRb.collisionDetectionMode = CollisionDetectionMode.ContinuousDynamic;
        var hc = new GameObject("Head Collider") { layer = L_HEAD };
        hc.transform.SetParent(headRb.transform, false);
        hc.transform.localScale = new Vector3(0.72f * headScale, 0.25f * headScale, 0.72f * headScale);
        var hmc = hc.AddComponent<MeshCollider>();
        hmc.sharedMesh = MeshGen.ColliderCylinder; hmc.convex = true; hmc.sharedMaterial = PM(0.55f, 0);
        headRb.mass = 1.25f;
        Hinge(headRb, gimbalRb, new Vector3(0, 0.18f, 0), Vector3.zero, Vector3.forward, 24f, 6.5f, 0f, -0.34f * Mathf.Rad2Deg, 0.34f * Mathf.Rad2Deg);
        BuildHeadVisual();

        if (CutMode) BuildCutHead();
        else if (FourProng && prongs == 3)
        {
            // 삼발이: 120° 간격 (앞쪽 하나 + 뒤 양옆 둘)
            foreach (var yaw in new[] { 90f, 210f, 330f }) CreateArm(1, false, yaw);
        }
        else
        {
            CreateArm(-1, false);
            CreateArm(1, false);
            if (FourProng && prongs >= 4) { CreateArm(-1, true); CreateArm(1, true); }
        }
        clawBuiltAt = Time.time;
    }

    void BuildHeadVisual()
    {
        var vis = Mirror(headRb.transform, "Head Visual");
        vis.localScale = new Vector3(headScale, headScale, -headScale);
        BuildRealHead(vis);
    }

    void CreateArm(int side, bool zAxis, float extraYaw = 0f)
    {
        // Rapier 좌표의 팔 위치 / 앵커
        Vector3 posR = zAxis ? new Vector3(homeX, homeY - 0.02f, homeZ + side * armPivotX) : new Vector3(homeX + side * armPivotX, homeY - 0.02f, homeZ);
        Vector3 anchorR = zAxis ? new Vector3(0, -0.02f, side * armPivotX) : new Vector3(side * armPivotX, -0.02f, 0);
        float mass = 0f;
        foreach (var s in segs) mass += s.mass;
        var yq = ArmYaw * Quaternion.Euler(0f, extraYaw, 0f);
        Vector3 homeU = R(new Vector3(homeX, homeY, homeZ));
        Vector3 posU = homeU + yq * (R(posR) - homeU);
        var rb = Body(zAxis ? (side < 0 ? "Arm Back" : "Arm Front") : (side < 0 ? "Arm L" : "Arm R"), posU, mass, 0.25f, 0.45f, L_ARM);
        rb.transform.rotation = yq; rb.rotation = yq;
        rb.collisionDetectionMode = CollisionDetectionMode.ContinuousDynamic;

        var tipPm = PM(clawTipFriction, 0);
        var vis = Mirror(rb.transform, "Arm Visual");
        BuildArmVisual(vis, side, zAxis);

        foreach (var seg in segs)
        {
            float px = seg.pos.x * armSizeScale, py = seg.pos.y * armLengthScale;
            float hx = seg.half.x * armSizeScale, hy = seg.half.y * armLengthScale, hz = seg.half.z * armSizeScale;
            Vector3 cR; Quaternion qR; Vector3 size;
            if (!zAxis)
            {
                cR = new Vector3(side * px, py, 0);
                qR = new Quaternion(0, 0, Mathf.Sin(side * seg.rotZ / 2), Mathf.Cos(side * seg.rotZ / 2));
                size = new Vector3(hx * 2, hy * 2, hz * 2);
            }
            else
            {
                cR = new Vector3(0, py, side * px);
                qR = new Quaternion(Mathf.Sin(-side * seg.rotZ / 2), 0, 0, Mathf.Cos(-side * seg.rotZ / 2));
                size = new Vector3(hz * 2, hy * 2, hx * 2);
            }
            // 콜라이더 (Unity 좌표)
            var cg = new GameObject("Seg Collider") { layer = L_ARM };
            cg.transform.SetParent(rb.transform, false);
            cg.transform.localPosition = R(cR);
            cg.transform.localRotation = RQ(qR);
            var bc = cg.AddComponent<BoxCollider>();
            bc.size = size;
            bc.sharedMaterial = tipPm;
            armColliders.Add(bc);
        }
        rb.mass = mass;

        var arm = new Arm
        {
            rb = rb, side = side, zAxis = zAxis,
            outDir = yq * (zAxis ? new Vector3(0, 0, -side) : new Vector3(side, 0, 0)),
            openSign = side, baseRot = yq,
        };
        arm.joint = Hinge(rb, headRb, Vector3.zero, yq * R(anchorR), zAxis ? Vector3.right : Vector3.forward, ArmSpring, ArmDamper, 0f, -10f, 10f);
        ApplyArmLimits(arm);
        arms.Add(arm);
    }

    void ApplyArmLimits(Arm a)
    {
        float lo = -0.10f * Mathf.Rad2Deg, hi = 1.18f * Mathf.Rad2Deg;
        a.joint.limits = a.openSign > 0 ? new JointLimits { min = lo, max = hi } : new JointLimits { min = -hi, max = -lo };
        a.joint.spring = new JointSpring { spring = ArmSpring, damper = ArmDamper, targetPosition = a.openSign * armTarget * Mathf.Rad2Deg };
    }

    // 밀판: 집게 방향 -30°(=2·5·8·11시), 유지힘(스프링) 30% 감소
    Quaternion ArmYaw => Quaternion.Euler(0f, IsPusher ? -30f : 0f, 0f);
    float ArmSpring => IsPusher ? 105f : 150f;
    float ArmDamper => IsPusher ? 18.4f : 22f;

    void SetArmTargets(float rad)
    {
        armTarget = rad;
        foreach (var a in arms)
        {
            if (!a.joint) continue;
            var s = a.joint.spring;
            s.targetPosition = a.openSign * rad * Mathf.Rad2Deg;
            a.joint.spring = s;
        }
    }

    float Openness(Arm a)
    {
        Vector3 d = headRb.transform.InverseTransformDirection(-a.rb.transform.up);
        return Mathf.Atan2(Vector3.Dot(d, a.outDir), -d.y);
    }

    /// 힌지 각도 부호 자동 보정: "열기" 목표인데 실제로 안쪽으로 접히면 부호를 뒤집는다
    void VerifyArmSigns()
    {
        if (Time.time - clawBuiltAt < 0.3f || armTarget < 0.3f) return;
        foreach (var a in arms)
        {
            if (a.verified || !a.joint) continue;
            float open = Openness(a);
            if (open > 0.2f) a.verified = true;
            else if (open < -0.2f)
            {
                a.openSign = -a.openSign;
                ApplyArmLimits(a);
                a.verified = true;
                Debug.Log($"[Crane] arm sign flipped ({a.rb.name})");
            }
        }
    }

    void SetCraneKinematic(bool k)
    {
        foreach (var rb in new[] { carrierRb, gimbalRb, headRb }) if (rb) rb.isKinematic = k;
        foreach (var a in arms) if (a.rb) a.rb.isKinematic = k;
    }

    static void Place(Rigidbody rb, Vector3 posU, Quaternion? rotU = null)
    {
        if (!rb) return;
        bool kin = rb.isKinematic;
        var q = rotU ?? Quaternion.identity;
        rb.position = posU; rb.rotation = q;
        rb.transform.SetPositionAndRotation(posU, q);
        if (!kin) { rb.linearVelocity = Vector3.zero; rb.angularVelocity = Vector3.zero; }
    }

    void ResetClawToHome()
    {
        if (IsCapsule || !headRb) return;
        gantryX = homeX; gantryZ = homeZ; targetHeadY = homeY; gantryVX = gantryVZ = 0f;
        phaseTimer = 0; settleQuietTime = 0; wonSet.Clear();
        effectTriggeredThisTurn = false; nearNearTriggeredThisTurn = false;
        descendStallTimer = liftTopHoldTimer = carryStopHoldTimer = releaseClearTimer = 0;
        plushStrongGripTurn = false; liftTopBumpApplied = false; carryTraveled = 0; carryAxisStage = "x"; carryAxisPauseTimer = 0;
        CutResetTurn();
        SetCraneKinematic(false);
        Place(gantryRb, R(homeX, homeY, homeZ));
        Place(carrierRb, R(homeX, homeY + 0.18f, homeZ));
        Place(gimbalRb, R(homeX, homeY + 0.18f, homeZ));
        Place(headRb, R(homeX, homeY, homeZ));
        foreach (var a in arms)
        {
            var p = a.zAxis ? new Vector3(homeX, homeY - 0.02f, homeZ + a.side * armPivotX) : new Vector3(homeX + a.side * armPivotX, homeY - 0.02f, homeZ);
            Vector3 homeU = R(new Vector3(homeX, homeY, homeZ));
            Place(a.rb, homeU + a.baseRot * (R(p) - homeU), a.baseRot);
        }
        SetArmTargets(CLAW_OPEN_ANGLE);
    }

    void ResetFreeMove() { fmUp = fmDown = fmLeft = fmRight = false; }

    // ======================================================================
    // 상품
    // ======================================================================
    public class PrizeData : MonoBehaviour { public JObject json; }

    static float F(JToken t, float fb) => t == null || t.Type == JTokenType.Null ? fb : (float)t;
    static Vector3 V3(JToken t, Vector3 fb) => t is JArray a && a.Count == 3 ? new Vector3((float)a[0], (float)a[1], (float)a[2]) : fb;

    void SyncItems(JArray items, bool forceRecreate)
    {
        var next = new HashSet<string>();
        foreach (var it in items) next.Add((string)it["id"]);
        var remove = new List<string>();
        foreach (var kv in prizes) if (forceRecreate || !next.Contains(kv.Key)) remove.Add(kv.Key);
        foreach (var id in remove) { if (prizes[id].rb) DestroyImmediate(prizes[id].rb.gameObject); prizes.Remove(id); }

        foreach (JObject it in items)
        {
            string id = (string)it["id"];
            bool existed = prizes.TryGetValue(id, out var p);
            if (!existed) p = SpawnPrize(it);
            if (p == null) continue;
            p.isInitial = (bool?)it["isInitial"] ?? false;
            p.rb.GetComponent<PrizeData>().json = it;
            // 밀판·캡슐토이: 기존 공은 현재 물리 위치 유지
            if (existed && (p.kind == Kind.Pusher || p.kind == Kind.Capsule)) continue;
            var posR = V3(it["position"], Vector3.zero);
            var q = it["quaternion"] is JArray qa && qa.Count == 4 ? new Quaternion((float)qa[0], (float)qa[1], (float)qa[2], (float)qa[3]) : Quaternion.identity;
            if (p.kind == Kind.Figure && p.isInitial && SetupStartPose(p.dims, out var sp, out var sq)) { posR = sp; q = sq; }
            var pu = R(posR); var qu = RQ(q).normalized;
            p.rb.position = pu; p.rb.rotation = qu;
            p.rb.transform.SetPositionAndRotation(pu, qu);
            if (!p.rb.isKinematic) { p.rb.linearVelocity = Vector3.zero; p.rb.angularVelocity = Vector3.zero; }
        }
    }

    Prize SpawnPrize(JObject it)
    {
        string k = (string)it["kind"] ?? "figure";
        if (k == "capsule") return SpawnCapsulePoolBall(it);
        var pk = k == "plush" ? Kind.Plush : k == "pusher" ? Kind.Pusher : Kind.Figure;
        var dims = new Vector3(F(it["w"], 0.6f), F(it["h"], 0.6f), F(it["d"], 1.46f));
        float specMass = F(it["mass"], 1.4f), friction = F(it["friction"], 0.45f);
        var comR = V3(it["com"], Vector3.zero);
        float totalMass = Mathf.Max(0.4f, specMass * massScale);

        var g = new GameObject("Prize " + (string)it["id"]) { layer = L_PRIZE };
        g.transform.SetParent(stageRoot, false);
        g.AddComponent<PrizeData>().json = it;
        var rb = g.AddComponent<Rigidbody>();
        rb.interpolation = RigidbodyInterpolation.Interpolate;
        rb.linearDamping = pk == Kind.Pusher ? 0.48f : pk == Kind.Plush ? 0.28f : 0.20f;
        rb.angularDamping = pk == Kind.Pusher ? 0.68f : pk == Kind.Plush ? 0.40f : 0.30f;
        rb.collisionDetectionMode = pk == Kind.Plush ? CollisionDetectionMode.Discrete : CollisionDetectionMode.ContinuousDynamic;
        rb.maxAngularVelocity = 50f;

        var p = new Prize { id = (string)it["id"], kind = pk, slot = (int?)it["slot"] ?? 0, rb = rb, dims = dims };
        var vis = Mirror(g.transform, "Visual");

        string gimmick = (string)it["gimmick"];
        if (pk == Kind.Plush && !string.IsNullOrEmpty(gimmick))
        {
            BuildGimmickPrize(g, vis, rb, gimmick, dims);
        }
        else if (pk == Kind.Pusher)
        {
            float r = PUSHER_CAPSULE_RADIUS, h = PUSHER_CAPSULE_HEIGHT;
            var cc = new GameObject("Capsule Collider") { layer = L_PRIZE };
            cc.transform.SetParent(g.transform, false);
            cc.transform.localScale = new Vector3(r * 2, h, r * 2);
            var mc = cc.AddComponent<MeshCollider>();
            mc.sharedMesh = MeshGen.ColliderCylinder; mc.convex = true; mc.sharedMaterial = PM(0.28f, 0f);
            rb.mass = 0.42f;
            rb.maxDepenetrationVelocity = 1.25f;
            rb.centerOfMass = Vector3.zero;
            BuildCapsuleVisual(vis, (string)it["pokeColor"], (string)it["pokeImg"]);
        }
        else if (pk == Kind.Plush)
        {
            float S = PLUSH_MOUND_SCALE;
            float plushMass = Mathf.Max(0.28f, totalMass * 0.32f);
            var parts = it["parts"] as JArray;
            if (parts == null || parts.Count == 0)
                parts = JArray.Parse("[{\"half\":[0.28,0.21,0.5],\"pos\":[0.05,0,0.02],\"w\":0.45},{\"half\":[0.19,0.18,0.2],\"pos\":[0.04,0,-0.44],\"w\":0.2},{\"half\":[0.15,0.16,0.3],\"pos\":[-0.3,0,0.24],\"w\":0.18},{\"half\":[0.14,0.17,0.28],\"pos\":[0.3,0,0.22],\"w\":0.17}]");
            float mSum = 0; Vector3 mCom = Vector3.zero;
            var pm = PM(friction, 0);
            foreach (var part in parts)
            {
                var half = V3(part["half"], Vector3.one * 0.1f) * S;
                var posR = V3(part["pos"], Vector3.zero) * S;
                var bc = g.AddComponent<BoxCollider>();
                bc.center = R(posR); bc.size = half * 2f; bc.sharedMaterial = pm;
                float m = plushMass * (useComOffset ? 0.85f : 1f) * F(part["w"], 0.25f);
                mSum += m; mCom += R(posR) * m;
            }
            if (useComOffset)
            {
                float mb = plushMass * 0.15f;
                mSum += mb; mCom += R(comR * 3f * S) * mb;
            }
            rb.mass = Mathf.Max(0.05f, mSum);
            rb.centerOfMass = mCom / Mathf.Max(1e-4f, mSum);

            // 원본(Three, 톤매핑 없음)처럼 진한 색감: 알베도를 낮추고 스페큘러/반사 프로브 반사를 끔 (하얗게 뜨는 원인)
            var mat = new Material(matCutout) { color = new Color(0.74f, 0.72f, 0.72f, 1f) };
            mat.SetFloat("_Cutoff", 0.08f);
            mat.SetFloat("_Glossiness", 0.08f);
            mat.SetFloat("_Metallic", 0f);
            mat.SetFloat("_SpecularHighlights", 0f);
            mat.SetFloat("_GlossyReflections", 0f);
            mat.EnableKeyword("_SPECULARHIGHLIGHTS_OFF");
            mat.EnableKeyword("_GLOSSYREFLECTIONS_OFF");
            var pg = V(vis, MeshGen.BoxSingle(dims.x * 0.7f, dims.y, dims.z * 0.85f), mat, Vector3.zero, scale: Vector3.one * S, name: "Plush");
            p.plushFilter = pg.GetComponent<MeshFilter>();
            string img = (string)it["img"];
            if (!string.IsNullOrEmpty(img)) LoadTex(img, t => { if (mat) mat.mainTexture = t; });
            string geo = (string)it["geo"];
            if (!string.IsNullOrEmpty(geo)) LoadGeo(geo, p.plushFilter);
        }
        else
        {
            var bc = g.AddComponent<BoxCollider>();
            bc.size = dims;
            bc.sharedMaterial = PM(friction, 0);
            rb.mass = totalMass;
            rb.centerOfMass = useComOffset ? R(comR * 3f) * 0.18f : Vector3.zero;
            // gacha 와 동일한 면 배치: [+x 측면, -x 측면, +y 정면(이미지), -y 정면, +z 측면, -z 측면]
            var front = Std((string)it["frontBg"] ?? "#0e7490", 0.14f, 0.24f);
            var side = Std((string)it["sideBg"] ?? "#083344", 0.22f, 0.30f);
            var bg = V(vis, MeshGen.Box(dims.x, dims.y, dims.z), front, Vector3.zero, name: "Box");
            p.boxRenderer = bg.GetComponent<MeshRenderer>();
            p.boxRenderer.sharedMaterials = new[] { side, side, front, front, side, side };
            p.texKey = (string)it["texKey"];
            string ft = (string)it["frontTex"], st = (string)it["sideTex"];
            if (!string.IsNullOrEmpty(p.texKey) && !string.IsNullOrEmpty(ft)) figureTex[p.texKey] = (ft, st);
            ApplyFigureTex(p);
        }
        prizes[p.id] = p;
        AttachRareGlow(p, (string)it["rarity"]);
        return p;
    }

    void ApplyFigureTex(Prize p)
    {
        if (p.boxRenderer == null || string.IsNullOrEmpty(p.texKey) || !figureTex.TryGetValue(p.texKey, out var urls)) return;
        var mats = p.boxRenderer.sharedMaterials;
        if (!string.IsNullOrEmpty(urls.front))
            LoadTex(urls.front, t => { if (mats[2]) { mats[2].mainTexture = t; mats[2].color = Color.white; } });
        if (!string.IsNullOrEmpty(urls.side))
            LoadTex(urls.side, t => { if (mats[0]) { mats[0].mainTexture = t; mats[0].color = Color.white; } });
    }

    void BuildCapsuleVisual(Transform vis, string colorHex, string img)
    {
        float r = PUSHER_CAPSULE_RADIUS, h = PUSHER_CAPSULE_HEIGHT;
        colorHex = string.IsNullOrEmpty(colorHex) ? "#10b981" : colorHex;
        var bottom = Std(colorHex, 0.12f, 0.26f, colorHex, 0.12f);
        var top = Std("#f8fafc", 0.08f, 0.22f);
        var band = Std("#1e293b", 0.3f, 0.35f);
        var art = Std("#ffffff", 0.05f, 0.35f);
        if (!string.IsNullOrEmpty(img)) LoadTex(img, t => { if (art) art.mainTexture = t; });
        V(vis, MeshGen.Cylinder(r, r * 0.88f, h * 0.46f, 22), bottom, new Vector3(0, -h * 0.25f, 0), name: "Bottom");
        V(vis, MeshGen.Cylinder(r * 0.90f, r, h * 0.44f, 22), top, new Vector3(0, h * 0.24f, 0), name: "Top");
        V(vis, MeshGen.Cylinder(r * 1.025f, r * 1.025f, h * 0.11f, 22), band, Vector3.zero, name: "Band");
        V(vis, MeshGen.Cylinder(r * 0.21f, r * 0.21f, 0.016f, 14), top, new Vector3(0, 0, r * 1.01f), ThreeEuler(Mathf.PI / 2, 0, 0), name: "Button");
        V(vis, MeshGen.Circle(r * 0.84f, 22), art, new Vector3(0, h * 0.468f, 0), ThreeEuler(-Mathf.PI / 2, 0, 0), name: "Top Art");
        V(vis, MeshGen.Circle(r * 0.56f, 18), art, new Vector3(0, h * 0.16f, r * 0.99f), name: "Front Art");
        V(vis, MeshGen.Circle(r * 0.56f, 18), art, new Vector3(0, h * 0.16f, -r * 0.99f), ThreeEuler(0, Mathf.PI, 0), name: "Back Art");
    }

    // ---- 텍스처 / 인형 지오메트리 로딩 ----
    void LoadTex(string url, Action<Texture2D> done)
    {
        if (texCache.TryGetValue(url, out var t) && t) { done(t); return; }
        if (texPending.TryGetValue(url, out var list)) { list.Add(done); return; }
        texPending[url] = new List<Action<Texture2D>> { done };
        StartCoroutine(LoadTexCo(url));
    }

    IEnumerator LoadTexCo(string url)
    {
        using var req = UnityWebRequestTexture.GetTexture(url);
        yield return req.SendWebRequest();
        Texture2D tex = null;
        if (req.result == UnityWebRequest.Result.Success)
        {
            tex = DownloadHandlerTexture.GetContent(req);
            tex.wrapMode = TextureWrapMode.Clamp;
            tex.anisoLevel = 4;
            texCache[url] = tex;
        }
        else Debug.LogWarning($"[Crane] texture load failed {url}: {req.error}");
        if (texPending.TryGetValue(url, out var list))
        {
            texPending.Remove(url);
            if (tex) foreach (var cb in list) cb(tex);
        }
    }

    void LoadGeo(string url, MeshFilter mf)
    {
        if (geoCache.TryGetValue(url, out var m) && m) { if (mf) mf.sharedMesh = m; return; }
        if (geoPending.TryGetValue(url, out var list)) { list.Add(mf); return; }
        geoPending[url] = new List<MeshFilter> { mf };
        StartCoroutine(LoadGeoCo(url));
    }

    IEnumerator LoadGeoCo(string url)
    {
        using var req = UnityWebRequest.Get(url);
        yield return req.SendWebRequest();
        Mesh mesh = null;
        if (req.result == UnityWebRequest.Result.Success)
        {
            try
            {
                var o = JObject.Parse(req.downloadHandler.text);
                var pos = o["positions"].ToObject<float[]>();
                var uvs = o["uvs"]?.ToObject<float[]>();
                var idx = o["indices"].ToObject<int[]>();
                mesh = MeshGen.FromArrays(pos, uvs, idx);
                mesh.name = url;
                geoCache[url] = mesh;
            }
            catch (Exception e) { Debug.LogWarning($"[Crane] plush geo parse failed {url}: {e.Message}"); }
        }
        if (geoPending.TryGetValue(url, out var list))
        {
            geoPending.Remove(url);
            if (mesh) foreach (var mf in list) if (mf) mf.sharedMesh = mesh;
        }
    }

    /// 대기/조준 중 상품 고정 (원본: 대기 중엔 물리 스텝 없음, 조준 중엔 턴 시작 위치로 고정 / 밀판은 대기 중에도 계속 시뮬레이션)
    void ApplyFreeze()
    {
        if (spectating) return;
        if (IsCapsule)
        {
            foreach (var p in prizes.Values)
            {
                if (!p.rb) continue;
                if (p.rb.isKinematic) { p.rb.isKinematic = false; p.rb.WakeUp(); }
            }
            return;
        }
        if (CutMode) { CutApplyFreeze(); return; }
        bool aiming = AimPhases.Contains(phase);
        bool freeze = aiming || (phase == "idle" && kind != Kind.Pusher);
        foreach (var p in prizes.Values)
        {
            if (!p.rb) continue;
            if (aiming && p.startRotR != default)
            {
                TtAimPose(p, out var pu, out var qu);
                p.rb.isKinematic = true;
                p.rb.position = pu; p.rb.rotation = qu;
                p.rb.transform.SetPositionAndRotation(pu, qu);
                continue;
            }
            if (p.rb.isKinematic != freeze)
            {
                p.rb.isKinematic = freeze;
                if (!freeze) p.rb.WakeUp();
            }
        }
    }

    // ======================================================================
    // 단계 로직 (원본 animate 루프 이식, Rapier 좌표)
    // ======================================================================
    void SetPhase(string p)
    {
        phase = p;
#if UNITY_EDITOR
        if (simMode && p.Length > 0) phaseLast += p[0];
#endif
        if (embedded) Emit("phase", p);
        ApplyFreeze();
    }

    void Tone(float freq, float dur, string type = "sine", float gain = 0.08f)
    {
        if (embedded) Emit("tone", $"{freq.ToString(System.Globalization.CultureInfo.InvariantCulture)}|{dur.ToString(System.Globalization.CultureInfo.InvariantCulture)}|{type}|{gain.ToString(System.Globalization.CultureInfo.InvariantCulture)}");
    }

    void Effect(string name) { if (embedded) Emit("effect", name); }

    Vector3 HeadR => R(headRb.position);

    float upLimitTimer;
    const float UP_LIMIT_AUTO_DROP_SEC = 3f;

    void StartDescending()
    {
        upLimitTimer = 0f;
        ResetFreeMove();
        phaseTimer = 0; descendStallTimer = 0;
        lastHeadYForStall = HeadR.y;
        if (CutMode) { CutStartSnip(); return; }
        plushStrongGripTurn = IsPlush && UnityEngine.Random.value < strongChance;
        liftTopBumpApplied = false; carryTraveled = 0; carryAxisStage = "x"; carryAxisPauseTimer = 0;
        if (plushStrongGripTurn) Effect("strong_grip");
        SetArmTargets(CLAW_OPEN_ANGLE);
        SetPhase("descending");
    }

    void FixedUpdate()
    {
        float dt = Time.fixedDeltaTime;
        if (lobbyMode)
        {
            if (plMode) PoolFixedUpdate(dt);
            return;
        }
        if (medalMode) { MedalFixedUpdate(dt); return; }
        if (IsCapsule) { CapsuleFixedUpdate(dt); return; }

        // 밀대는 항상 왕복 (원본: 대기 중에도 커네마틱 이동)
        if (IsPusher && sliderRb)
        {
            pusherPhase += dt * PUSHER_SLIDER_SPEED;
            float t = (1 - Mathf.Cos(pusherPhase)) * 0.5f;
            float z = PUSHER_SLIDER_Z_BACK + (PUSHER_SLIDER_Z_FRONT - PUSHER_SLIDER_Z_BACK) * t;
            sliderRb.MovePosition(R(-1.10f, pusherSliderCenterY, z));
        }

        TurntableStep(dt);

        if (spectating || !headRb) return;
        PusherUnstick(dt); // 12-07 밀판 끼임 방지
        PusherRampDamp(); // 12-08 경사판 위 캡슐 감속
        VerifyArmSigns();
        if (CutMode) CutFixed(dt);

        if (!(CutMode && CutPhase(dt)))
        switch (phase)
        {
            case "free_move":
            {
                int dx = (fmRight ? 1 : 0) - (fmLeft ? 1 : 0);
                int dz = (fmDown ? 1 : 0) - (fmUp ? 1 : 0);
                // 밀판: 시작 위치(PUSH판 위)에서는 자동으로 오른쪽 벽 너머 캡슐 구역까지 이동
                if (IsPusher && gantryX < PUSHER_AIM_MIN_X) dx = 1;
                DriveGantry(dx * MOVE_SPEED_X, dz * MOVE_SPEED_Z, dt);
                if (pusherPendingDrop && gantryX >= PUSHER_AIM_MIN_X - 0.001f) { pusherPendingDrop = false; StartDescending(); }
                break;
            }
            case "moving_right":
                DriveGantry(MOVE_SPEED_X, 0f, dt);
                if (gantryX >= CLAW_MAX_X) { gantryVX = 0f; SetPhase("ready_up"); Tone(620, 0.08f); Shake(0.12f); }
                break;
            case "moving_up":
                DriveGantry(0f, -MOVE_SPEED_Z, dt);
                // 안쪽 끝 도달: 바로 하강하지 않고 손을 뗄 때까지 대기 (떼기 신호 유실 대비 3초 후 자동 하강)
                if (gantryZ <= CLAW_MIN_Z)
                {
                    gantryVZ = 0f;
                    if (upLimitTimer == 0f) { Shake(0.12f); Tone(620, 0.08f); Effect("limit_up"); }
                    upLimitTimer += dt;
                    if (upLimitTimer >= UP_LIMIT_AUTO_DROP_SEC) { upLimitTimer = 0f; StartDescending(); }
                }
                else upLimitTimer = 0f;
                break;
            case "ready_right": case "ready_up":
                DriveGantry(0f, 0f, dt);   // 손을 뗀 뒤의 짧은 관성 정지
                break;
            case "descending":
            {
                phaseTimer += dt;
                DriveGantry(0f, 0f, dt);
                float localDropY = IsPusher && gantryX < PUSHER_BARRICADE_X + 0.08f && gantryZ <= PUSHER_DECK_FRONT_Z
                    ? (float)Math.Round(PUSHER_DECK_Y + armBottomReach + 0.045f, 3)
                    : effectiveDropY;
                // 윈치 모터 가속 (0.25s 동안 램프업) + 브레이크 직전 감속
                float winch = 0.64f * Mathf.Clamp01(0.25f + phaseTimer / 0.3f) * Mathf.Clamp(0.35f + (targetHeadY - localDropY) / 0.12f, 0.35f, 1f);
                targetHeadY = Mathf.Max(localDropY, targetHeadY - winch * dt);
                float actualHeadY = HeadR.y;
                if (actualHeadY - targetHeadY > 0.14f && Mathf.Abs(actualHeadY - lastHeadYForStall) < 0.015f) descendStallTimer += dt;
                else { descendStallTimer = 0; lastHeadYForStall = actualHeadY; }
                if (targetHeadY <= localDropY || descendStallTimer >= 0.45f)
                {
                    Shake(0.18f);
                    phaseTimer = 0;
                    SetPhase("closing");
                }
                break;
            }
            case "closing":
            {
                phaseTimer += dt;
                float prog = Mathf.Min(1f, phaseTimer / 0.52f);
                float closeT = FourProng ? -0.02f : CLAW_CLOSE_TARGET;
                SetArmTargets(CLAW_OPEN_ANGLE * (1 - prog) + closeT * prog);
                if (phaseTimer >= 0.62f)
                {
                    phaseTimer = 0; liftTopHoldTimer = 0; releaseClearTimer = 0;
                    effectTriggeredThisTurn = false; balanceCatchTurn = false; extremeDrrTurn = false;
                    liftStartY.Clear();
                    foreach (var p in prizes.Values) liftStartY[p.id] = p.rb.position.y;
                    SetArmTargets(closeT);
                    SetPhase("lifting");
                }
                break;
            }
            case "lifting": Lifting(dt); break;
            case "carrying": Carrying(dt); break;
            case "releasing": Releasing(dt); break;
            case "settling": Settling(dt); break;
        }

        if (phase != "idle")
        {
            gantryRb.MovePosition(R(gantryX, targetHeadY, gantryZ));
            if (!AimPhases.Contains(phase)) DetectWins();
        }
    }

    /// 실제 크레인 스텝모터처럼 가속/감속 (원본은 즉시 최고속 → 즉시 정지)
    float gantryVX, gantryVZ;
    const float GANTRY_ACCEL = 2.6f, GANTRY_DECEL = 7.5f;
    void DriveGantry(float targetVX, float targetVZ, float dt)
    {
        gantryVX = Mathf.MoveTowards(gantryVX, targetVX, (Mathf.Abs(targetVX) > Mathf.Abs(gantryVX) ? GANTRY_ACCEL : GANTRY_DECEL) * dt);
        gantryVZ = Mathf.MoveTowards(gantryVZ, targetVZ, (Mathf.Abs(targetVZ) > Mathf.Abs(gantryVZ) ? GANTRY_ACCEL : GANTRY_DECEL) * dt);
        // 밀판 조준 중에는 벽 너머 캡슐 구역 왼쪽 한계(PUSHER_AIM_MIN_X)보다 왼쪽으로 못 감 (이미 왼쪽이면 현재 위치가 한계)
        float minX = IsPusher && AimPhases.Contains(phase) ? Mathf.Max(CLAW_MIN_X, Mathf.Min(gantryX, PUSHER_AIM_MIN_X)) : CLAW_MIN_X;
        float nx = Mathf.Clamp(gantryX + gantryVX * dt, minX, CLAW_MAX_X);
        float nz = Mathf.Clamp(gantryZ + gantryVZ * dt, CLAW_MIN_Z, CLAW_MAX_Z);
        if (nx == gantryX) gantryVX = 0f;
        if (nz == gantryZ) gantryVZ = 0f;
        gantryX = nx; gantryZ = nz;
    }

    void Lifting(float dt)
    {
        phaseTimer += dt;
        float prevTargetY = targetHeadY;
        targetHeadY = Mathf.Min(effectiveLiftY, targetHeadY + 0.58f * dt);

        if (!FourProng && figScripted && !effectTriggeredThisTurn && phaseTimer >= 0.12f)
        {
            var hp = HeadR;
            foreach (var p in prizes.Values)
            {
                if (wonSet.Contains(p.id)) continue;
                float startY = liftStartY.TryGetValue(p.id, out var sy) ? sy : p.rb.position.y;
                float curY = p.rb.position.y, velY = p.rb.linearVelocity.y;
                if (curY - startY >= 0.065f && velY > 0.05f)
                {
                    if (p.isInitial)
                    {
                        float cdx = Mathf.Abs(hp.x - p.startPosR.x), cdz = Mathf.Abs(hp.z - p.startPosR.z);
                        float maxDx = Mathf.Max(0.20f, p.dims.x * 0.30f);
                        float maxDz = Mathf.Min(0.24f, Mathf.Max(0.20f, p.dims.z * 0.16f));
                        if (cdx <= maxDx && cdz <= maxDz)
                        {
                            effectTriggeredThisTurn = true; balanceCatchTurn = true;
                            Effect("balance_catch");
                            SetArmTargets(0.10f);
                            break;
                        }
                    }
                    else
                    {
                        bool nearRed = Mathf.Abs(hp.z - redBarHalfZ) <= 0.28f || Mathf.Abs(hp.z + redBarHalfZ) <= 0.28f;
                        if (nearRed)
                        {
                            effectTriggeredThisTurn = true; extremeDrrTurn = true;
                            Effect("extreme_drr");
                            SetArmTargets(0.16f);
                            break;
                        }
                    }
                }
            }
        }

        // 순수 물리 모드: 효과음/배너만 상황에 맞춰 연출 (집게 힘은 건드리지 않음)
        if (!FourProng && !figScripted && !effectTriggeredThisTurn && phaseTimer >= 0.05f)
        {
            effectTriggeredThisTurn = true;
            var hp = HeadR;
            string fx = null;
            foreach (var p in prizes.Values)
            {
                if (wonSet.Contains(p.id) || !p.isInitial) continue;
                var pp = R(p.rb.position);
                float maxDx = Mathf.Max(0.12f, p.dims.x * 0.20f);
                float maxDz = Mathf.Max(0.12f, p.dims.z * 0.12f);
                if (Mathf.Abs(hp.x - pp.x) <= maxDx && Mathf.Abs(hp.z - pp.z) <= maxDz) { fx = "balance_catch"; break; }
            }
            if (fx == null && NearRedBarZ(hp.z)) fx = "extreme_drr";
            if (fx != null) Effect(fx);
        }

        bool reachedTop = prevTargetY >= effectiveLiftY - 0.005f;
        float liftProg = Mathf.Clamp01((targetHeadY - effectiveDropY) / Mathf.Max(0.5f, effectiveLiftY - effectiveDropY));
        if (!FourProng && balanceCatchTurn)
        {
            float softT = Mathf.Clamp01((liftProg - 0.35f) / 0.65f);
            SetArmTargets(0.08f + softT * 0.16f);
        }
        else if (!FourProng && !figScripted)
        {
            // 실제 크레인: 잡을 때는 힘이 세고, 올라가면서 전압이 떨어져 집게가 서서히 풀린다 (매 판 같은 규칙)
            float softT = Mathf.Clamp01((liftProg - 0.2f) / 0.8f);
            SetArmTargets(CLAW_CLOSE_TARGET + softT * softT * figGripRelax);
        }
        else if (IsPlush && !plushStrongGripTurn && liftProg > 0.45f)
        {
            float softT = (liftProg - 0.45f) / 0.55f;
            SetArmTargets(-0.02f + softT * 0.06f);
        }

        if (reachedTop)
        {
            if (!FourProng && balanceCatchTurn && !liftTopBumpApplied)
            {
                liftTopBumpApplied = true;
                headRb.AddForce(R((UnityEngine.Random.value - 0.5f) * 2.2f, -2.0f, (UnityEngine.Random.value - 0.5f) * 2.2f), ForceMode.Impulse);
            }
            else if (!FourProng && !figScripted && !liftTopBumpApplied)
            {
                // 꼭대기 리밋 스위치에 닿을 때의 덜컹 (방향은 매번 같음: 아래로)
                liftTopBumpApplied = true;
                headRb.AddForce(R(0f, -figTopBump, 0f), ForceMode.Impulse);
            }
            else if (IsPlush && !liftTopBumpApplied)
            {
                liftTopBumpApplied = true;
                float bs = plushStrongGripTurn ? 0.35f : 1f;
                headRb.AddForce(R((UnityEngine.Random.value - 0.5f) * 4.8f * bs, -4.8f * bs, (UnityEngine.Random.value - 0.5f) * 4.8f * bs), ForceMode.Impulse);
                Tone(260, 0.05f, "triangle", 0.05f);
            }
            liftTopHoldTimer += dt;
        }
        else liftTopHoldTimer = 0;

        if ((reachedTop && liftTopHoldTimer >= 0.22f) || phaseTimer >= 4.4f)
        {
            phaseTimer = 0;
            if (FourProng)
            {
                carryStopHoldTimer = 0; carryTraveled = 0; carryAxisPauseTimer = 0;
                carryAxisStage = Mathf.Abs(homeX - gantryX) > 0.03f ? "x" : "z";
                SetArmTargets(IsPusher ? -0.02f : plushStrongGripTurn ? -0.02f : 0.04f);
                SetPhase("carrying");
            }
            else if (IsSlope && Mathf.Abs(homeZ - gantryZ) > 0.05f)
            {
                // 12-07 렘·레제(경사): 그 자리에서 놓지 않고, 집은 채로 처음 줄(앞)까지 되돌아온 뒤 놓는다 (x 는 그대로)
                carryStopHoldTimer = 0; carryTraveled = 0; carryAxisPauseTimer = 0;
                carryHoldX = gantryX; carryAxisStage = "z";
                slopeHoldTurn = UnityEngine.Random.value < slopeHold;
                SetPhase("carrying");
            }
            else
            {
                releaseClearTimer = 0;
                SetPhase("releasing");
            }
        }
    }

    float carryHoldX;
    float CarryX => !FourProng ? carryHoldX : homeX;

    void Carrying(float dt)
    {
        phaseTimer += dt;
        float dRatio = Mathf.Min(1f, carryTraveled / 1.05f);
        float relaxed = !FourProng ? (slopeHoldTurn ? CLAW_CLOSE_TARGET + dRatio * slopeCarryRelax : CLAW_CLOSE_TARGET + Mathf.Min(1f, phaseTimer / 0.35f) * 0.55f)
            : IsPusher ? -0.02f : plushStrongGripTurn ? -0.02f + dRatio * 0.04f : 0.04f + dRatio * plushLoose;
        bool moving = carryAxisStage == "x" || carryAxisStage == "z";
        float ripple = moving ? Mathf.Sin(phaseTimer * 28f) * (!FourProng ? 0.018f : IsPusher ? 0.005f : plushStrongGripTurn ? 0.008f : 0.052f) : 0f;
        targetHeadY = effectiveLiftY + ripple;
        SetArmTargets(relaxed);

        const float carrySpeed = 1.24f;
        if (carryAxisStage == "x")
        {
            float dx = homeX - gantryX;
            if (Mathf.Abs(dx) > 0.025f)
            {
                float step = Mathf.Min(Mathf.Abs(dx), carrySpeed * dt);
                gantryX += Mathf.Sign(dx) * step; carryTraveled += step;
            }
            else
            {
                gantryX = homeX; carryAxisPauseTimer = 0;
                if (Mathf.Abs(homeZ - gantryZ) > 0.03f)
                {
                    if (!IsPusher)
                    {
                        float j = plushStrongGripTurn ? 0.35f : 1f;
                        headRb.AddForce(R(-Mathf.Sign(dx == 0 ? 1 : dx) * 2.2f * j, -2.1f * j, 0), ForceMode.Impulse);
                    }
                    carryAxisStage = "pause";
                }
                else carryAxisStage = "done";
            }
            carryStopHoldTimer = 0;
        }
        else if (carryAxisStage == "pause")
        {
            carryAxisPauseTimer += dt;
            if (carryAxisPauseTimer >= 0.15f) carryAxisStage = "z";
            carryStopHoldTimer = 0;
        }
        else if (carryAxisStage == "z")
        {
            float dz = homeZ - gantryZ;
            if (Mathf.Abs(dz) > 0.025f)
            {
                float step = Mathf.Min(Mathf.Abs(dz), carrySpeed * dt);
                gantryZ += Mathf.Sign(dz) * step; carryTraveled += step;
            }
            else { gantryZ = homeZ; carryAxisStage = "done"; }
            carryStopHoldTimer = 0;
        }
        else
        {
            gantryX = CarryX; gantryZ = homeZ; carryStopHoldTimer += dt;
        }

        if (carryStopHoldTimer >= 0.22f || phaseTimer >= 6.0f)
        {
            phaseTimer = 0; releaseClearTimer = 0;
            SetPhase("releasing");
        }
    }

    void Releasing(float dt)
    {
        phaseTimer += dt;
        // 밀판은 삼각대·밀대 위에서 높은 낙하 충격을 주지 않도록 먼저 낮은 위치(1.55)로 천천히 내린 뒤 놓음
        if (IsPusher && phaseTimer < 0.50f)
        {
            targetHeadY = Mathf.Max(1.55f, targetHeadY - 3.6f * dt);
            SetArmTargets(CLAW_CLOSE_TARGET);
            return;
        }
        float openT = IsPusher ? phaseTimer - 0.50f : phaseTimer;
        float openProg = Mathf.Min(1f, openT / 0.62f);
        float eased = openProg * openProg * (3 - 2 * openProg);
        SetArmTargets(CLAW_CLOSE_TARGET * (1 - eased) + CLAW_RELEASE_ANGLE * eased);
        if (openT >= 0.68f) targetHeadY = Mathf.Min(homeY, targetHeadY + 0.65f * dt);

        var hp = HeadR;
        bool allClear = true;
        foreach (var p in prizes.Values)
        {
            if (wonSet.Contains(p.id)) continue;
            var pp = R(p.rb.position);
            float horiz = Mathf.Sqrt((pp.x - hp.x) * (pp.x - hp.x) + (pp.z - hp.z) * (pp.z - hp.z));
            bool nearClaw = pp.y > hp.y - 1.25f;
            bool falling = pp.y > (FourProng ? 0.68f : 1.32f) && Mathf.Abs(p.rb.linearVelocity.y) > 0.2f;
            if (horiz < 1.25f && (nearClaw || falling)) { allClear = false; break; }
        }
        if (openT >= 0.72f && allClear) releaseClearTimer += dt; else releaseClearTimer = 0;
        if ((openT >= 1.25f && releaseClearTimer >= 0.35f) || openT >= 3.0f)
        {
            phaseTimer = 0; settleQuietTime = 0;
            SetArmTargets(CLAW_OPEN_ANGLE);
            SetPhase("settling");
        }
    }

    void Settling(float dt)
    {
        phaseTimer += dt;
        gantryX += (homeX - gantryX) * Mathf.Min(1f, 2.2f * dt);
        gantryZ += (homeZ - gantryZ) * Mathf.Min(1f, 2.2f * dt);
        targetHeadY += (homeY - targetHeadY) * Mathf.Min(1f, 4.0f * dt);

        bool allQuiet = true;
        foreach (var p in prizes.Values)
        {
            if (wonSet.Contains(p.id) || p.rb.isKinematic) continue;
            if (p.rb.linearVelocity.magnitude > 0.05f || p.rb.angularVelocity.magnitude > 0.08f)
            {
                allQuiet = false;
                if (!IsPusher) break;
            }
        }
        if (allQuiet) settleQuietTime += dt; else settleQuietTime = 0;

        if (IsPusher ? ((phaseTimer >= 2.8f && settleQuietTime >= 0.55f) || phaseTimer >= 5.4f)
                     : (settleQuietTime >= 0.55f || phaseTimer >= 4.2f))
            FinishTurn();
    }

    void DetectWins()
    {
        foreach (var p in prizes.Values)
        {
            if (!p.rb || wonSet.Contains(p.id)) continue;
            var pp = R(p.rb.position);
            // 12-06 대형 인형: 길어서 배출구에 비스듬히 걸칠 수 있음 → 몸 가운데가 바닥 아래로 들어가면 GET
            bool bigIn = chuteCustom && pp.y < PLUSH_FLOOR_Y - 0.10f && pp.x < ChuteInX && pp.z > ChuteBackZ;
            // 줄 끊기 기계는 WIN 구역 판정(CutWon)만 — 앞쪽 바닥에 떨어진 건 당첨 아님
            if ((!CutMode && (pp.y < DROP_Y_THRESHOLD || bigIn)) || CutWon(p, pp))
            {
                wonSet.Add(p.id);
                simLastDrop = pp;
                string rarity = (string)p.rb.GetComponent<PrizeData>()?.json?["rarity"] ?? "";
                if (!simMode) { OnPrizeWon(); PlayWinFx(rarity, !spectating); }
                if (embedded) Emit("dropped", new JObject { ["id"] = p.id, ["count"] = wonSet.Count, ["rarity"] = rarity });
            }
            else if (!FourProng && !nearNearTriggeredThisTurn && (phase == "releasing" || phase == "settling") && phaseTimer >= 0.22f)
            {
                if (IsSlope ? SlopeNearNear(pp, RQ(p.rb.rotation), p.dims) : SpanningRedAndBlue(pp, RQ(p.rb.rotation), p.dims))
                {
                    nearNearTriggeredThisTurn = true;
                    Effect("near_near");
                }
            }
        }
    }

    /// lib/gachaEffects.ts isPrizeSpanningRedAndBlueBar (Rapier 좌표)
    bool SpanningRedAndBlue(Vector3 pos, Quaternion q, Vector3 dims)
    {
        if (pos.y <= DROP_Y_THRESHOLD || pos.y > 1.58f) return false;
        if (Mathf.Abs(pos.z) < 0.24f) return false;
        float minZ = float.MaxValue, maxZ = float.MinValue;
        for (int sx = -1; sx <= 1; sx += 2)
            for (int sy = -1; sy <= 1; sy += 2)
                for (int sz = -1; sz <= 1; sz += 2)
                {
                    float wz = pos.z + (q * new Vector3(sx * dims.x / 2, sy * dims.y / 2, sz * dims.z / 2)).z;
                    minZ = Mathf.Min(minZ, wz); maxZ = Mathf.Max(maxZ, wz);
                }
        bool front = pos.z >= 0.24f && minZ <= redBarHalfZ + 0.16f && maxZ >= 1.02f - 0.18f && minZ > -redBarHalfZ + 0.04f;
        bool back = pos.z <= -0.24f && maxZ >= -redBarHalfZ - 0.16f && minZ <= -1.02f + 0.18f && maxZ < redBarHalfZ - 0.04f;
        return front || back;
    }

    void FinishTurn()
    {
        var items = new JArray();
        foreach (var p in prizes.Values)
            items.Add(new JObject
            {
                ["id"] = p.id,
                ["position"] = new JArray(ToServerPos(p.rb.position)),
                ["quaternion"] = new JArray(ToServerQuat(p.rb.rotation.normalized)),
            });
        var won = new JArray();
        foreach (var id in wonSet) won.Add(id);
        phase = "idle";
        ApplyFreeze();
        if (embedded) Emit("finish", new JObject { ["wonItemIds"] = won, ["items"] = items });
        else Debug.Log($"[Crane] finish won={won.Count}");
    }

    // ======================================================================
    // 렌더 프레임: 카메라 / 케이블 / 갠트리 비주얼 / 조준 레이저 / 관전 / 라이브 프레임
    // ======================================================================
    void Update()
    {
        if (!embedded) SoloInput();
        if (lobbyMode) { LobbyUpdate(); return; }
        if (medalMode) { MedalUpdate(); UpdateRareGlows(); UpdateWinFx(); return; }
        ApplyCamera(false);
        UpdateRareGlows();
        UpdateWinFx();
        if (IsCapsule) { CapsuleTick(Time.unscaledDeltaTime); return; }
        if (!headRb) return;

        if (spectating && spectateFrame != null) ApplySpectateFrame();
        UpdateDressing();
        UpdateCut();

        // Three 좌표로 비주얼 갱신
        float gx = spectating ? specGX : R(gantryRb.transform.position).x;
        float gz = spectating ? specGZ : R(gantryRb.transform.position).z;
        if (gantryBeam) gantryBeam.localPosition = new Vector3(0, 3.82f, gz);
        if (trolley) trolley.localPosition = new Vector3(gx, 3.82f, gz);
        var hp = R(headRb.transform.position);
        if (cable)
        {
            var a = new Vector3(gx, 3.79f, gz);
            var b = new Vector3(hp.x, hp.y + 0.22f, hp.z);
            var d = b - a;
            float len = Mathf.Max(0.08f, d.magnitude);
            cable.localPosition = (a + b) * 0.5f;
            cable.localScale = new Vector3(1, len, 1);
            cable.localRotation = Quaternion.FromToRotation(Vector3.up, d.normalized);
        }

        string showPhase = spectating && spectateFrame != null ? ((string)spectateFrame["phase"] ?? "") : phase;
        bool showAim = AimPhases.Contains(showPhase) && !CutMode;
        if (aimRing) aimRing.gameObject.SetActive(showAim);
        if (aimBeam) aimBeam.gameObject.SetActive(showAim);
        if (showAim) UpdateAimLaser(hp);

        if (embedded && !spectating && phase != "idle")
        {
            liveTimer -= Time.unscaledDeltaTime;
            if (liveTimer <= 0f) { liveTimer = 0.075f; EmitLiveFrame(); }
        }
    }

    void UpdateAimLaser(Vector3 hpR)
    {
        float baseY = BAR_Y + 0.12f;
        bool hit = false;
        if (!FourProng)
        {
            // 피규어: 상품 상자 윗면 / 봉 / 바닥까지 레이저
            int mask = (1 << L_PRIZE) | (1 << L_BAR) | (1 << L_STAGE) | (1 << L_ENV);
            if (Physics.Raycast(headRb.transform.position + Vector3.down * 0.3f, Vector3.down, out var rf, 10f, mask, QueryTriggerInteraction.Ignore))
            { baseY = R(rf.point).y + 0.015f; hit = rf.collider.gameObject.layer == L_PRIZE || (rf.rigidbody && rf.rigidbody.gameObject.layer == L_PRIZE); }
        }
        else
        {
            if (Physics.Raycast(headRb.transform.position + Vector3.down * 0.3f, Vector3.down, out var rh, 10f, 1 << L_PRIZE, QueryTriggerInteraction.Ignore))
            { baseY = rh.point.y + 0.015f; hit = true; }
            else if (IsPusher)
                baseY = hpR.x < PUSHER_BARRICADE_X && hpR.z > PUSHER_DECK_FRONT_Z ? -1.38f : hpR.x < PUSHER_BARRICADE_X ? PUSHER_DECK_Y + 0.025f : PLUSH_FLOOR_Y + 0.025f;
            else baseY = hpR.x < ChuteInX && hpR.z > ChuteBackZ ? -1.38f : PLUSH_FLOOR_Y + 0.025f;
        }
        var c = Hex(hit ? "#facc15" : "#34d399");
        if (aimRingMat) { aimRingMat.color = c; aimRingMat.SetColor("_EmissionColor", c * 2.4f); }
        if (aimBeamMat) { aimBeamMat.color = c; aimBeamMat.SetColor("_EmissionColor", c * 1.8f); }
        aimRing.localPosition = new Vector3(hpR.x, baseY, hpR.z);
        float beamH = Mathf.Max(0.05f, hpR.y - baseY);
        aimBeam.localScale = new Vector3(1, beamH / 1.7f, 1);
        aimBeam.localPosition = new Vector3(hpR.x, baseY + beamH / 2, hpR.z);
    }

    static JArray SV3(Vector3 u) => new JArray(Math.Round(u.x, 3), Math.Round(u.y, 3), Math.Round(-u.z, 3));
    static JArray SQ4(Quaternion q) => new JArray(Math.Round(-q.x, 4), Math.Round(-q.y, 4), Math.Round(q.z, 4), Math.Round(q.w, 4));

    void EmitLiveFrame()
    {
        var items = new JArray();
        foreach (var p in prizes.Values)
            if (p.rb) items.Add(new JObject { ["id"] = p.id, ["position"] = SV3(p.rb.position), ["quaternion"] = SQ4(p.rb.rotation) });
        var o = new JObject
        {
            ["phase"] = phase,
            ["gantryX"] = Math.Round(gantryX, 3),
            ["gantryZ"] = Math.Round(gantryZ, 3),
            ["headPos"] = SV3(headRb.position), ["headQuat"] = SQ4(headRb.rotation),
            ["items"] = items,
        };
        string[] names = { "leftArm", "rightArm", "backArm", "frontArm" };
        for (int i = 0; i < arms.Count && i < 4; i++)
        {
            o[names[i] + "Pos"] = SV3(arms[i].rb.position);
            o[names[i] + "Quat"] = SQ4(arms[i].rb.rotation);
        }
        CutLiveFrame(o);
        Emit("live", o);
    }

    static bool ReadPos(JToken t, out Vector3 u)
    {
        u = default;
        if (!(t is JArray a) || a.Count != 3) return false;
        u = R((float)a[0], (float)a[1], (float)a[2]);
        return true;
    }

    static bool ReadRot(JToken t, out Quaternion u)
    {
        u = Quaternion.identity;
        if (!(t is JArray a) || a.Count != 4) return false;
        u = RQ((float)a[0], (float)a[1], (float)a[2], (float)a[3]).normalized;
        return true;
    }

    void ApplySpectateFrame()
    {
        var f = spectateFrame;
        float k = Mathf.Min(1f, Time.unscaledDeltaTime * 18f);
        void Lerp(Rigidbody rb, JToken pt, JToken qt)
        {
            if (!rb || !ReadPos(pt, out var p) || !ReadRot(qt, out var q)) return;
            rb.transform.SetPositionAndRotation(Vector3.Lerp(rb.transform.position, p, k), Quaternion.Slerp(rb.transform.rotation, q, k));
            rb.position = rb.transform.position; rb.rotation = rb.transform.rotation;
        }
        Lerp(headRb, f["headPos"], f["headQuat"]);
        string[] names = { "leftArm", "rightArm", "backArm", "frontArm" };
        for (int i = 0; i < arms.Count && i < 4; i++) Lerp(arms[i].rb, f[names[i] + "Pos"], f[names[i] + "Quat"]);
        specGX = Mathf.Lerp(specGX, F(f["gantryX"], specGX), k);
        specGZ = Mathf.Lerp(specGZ, F(f["gantryZ"], specGZ), k);
        if (f["items"] is JArray items)
            foreach (var it in items)
                if (prizes.TryGetValue((string)it["id"] ?? "", out var p) && p.rb) Lerp(p.rb, it["position"], it["quaternion"]);
    }

    // ======================================================================
    // 단독(/unity/) 테스트: Space 시작 → → 꾹 → ↑ 꾹(떼면 하강), 1/2/3 시점
    // ======================================================================
    void SoloInput()
    {
        if (Input.GetKeyDown(KeyCode.Alpha1)) camView = "front";
        if (Input.GetKeyDown(KeyCode.Alpha2) && phase == "idle") camView = "top";
        if (Input.GetKeyDown(KeyCode.Alpha3) && phase == "idle") camView = "right";
        if (Input.GetKeyDown(KeyCode.T)) tiptoeDeg = (tiptoeDeg + 15f) % 60f;
        bool right = Input.GetKey(KeyCode.RightArrow), up = Input.GetKey(KeyCode.UpArrow);
        switch (phase)
        {
            case "idle":
                if (Input.GetKeyDown(KeyCode.Space))
                {
                    var arr = new JArray();
                    foreach (var p in prizes.Values)
                    {
                        var o = (JObject)p.rb.GetComponent<PrizeData>().json.DeepClone();
                        o["position"] = new JArray(ToServerPos(p.rb.position));
                        o["quaternion"] = new JArray(ToServerQuat(p.rb.rotation));
                        arr.Add(o);
                    }
                    JsPrepareTurn(arr.ToString());
                    camView = "front";
                    JsSetPhase("ready_right");
                }
                break;
            case "ready_right": if (right) JsSetPhase("moving_right"); break;
            case "moving_right": if (!right) JsSetPhase("ready_up"); break;
            case "ready_up": if (up) JsSetPhase("moving_up"); break;
            case "moving_up": if (!up) StartDescending(); break;
        }
    }
}
