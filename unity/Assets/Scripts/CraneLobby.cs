using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;

/// <summary>
/// 🏛️ 3D 오락실 로비 (2026-12-03, 4100 개발판)
///  - 기계 18대(가챠판 17 + 메달 푸셔)가 통로 양쪽에 늘어선 오락실. 크레인 엔진과 같은 Unity 인스턴스에서 "로비 모드"로 돈다.
///  - 멤버 아바타: 플레이 중이면 그 기계 앞, 예약 대기는 뒤에 줄, 구경 중이면 옆에, 로비에 있으면 입구 광장에서 서성인다.
///  - 카메라/클릭은 React 오버레이가 JsLobbyCam / JsLobbyPoint 로 넘겨준다 (WebGL 입력 포커스 문제 회피).
/// Unity 월드 좌표 그대로 사용 (Rapier 미러 없음). 통로는 x 축, A열(z+)은 -z 를, B열(z-)은 +z 를 바라본다.
/// </summary>
public partial class CraneGame
{
    const int L_LOBBY = 15;
    const float LB_SPACING = 1.7f, LB_ROW_Z = 2.35f, LB_X0 = -6.8f;
    // 12-05: 뒷벽 쪽 미니게임 코너(777·짱켄맨·파친코·메달 푸셔, slot 10·11) 만큼 홀을 늘림
    const float LB_XEXT = 5.7f;   // 12-05: 얼티밋 홀덤(slot 12)까지
    // 12-05 (2): 일자 통로 → 구역별 배치 오락실. 홀 크기는 React 가 "hall" 로 넘긴다 (없으면 예전 직사각형)
    static float lbXMin = LB_X0 - 4.5f, lbXMax = -LB_X0 + 2.2f + LB_XEXT, lbZH = 4.7f;
    static bool lbZoned;
    static float lbScale = 1f; // 12-08 로비 확장 배율 (React hall.scale)
    /// 기계 외 장식 장애물 (원형: x, z, 반지름)
    static readonly List<Vector3> lbObst = new List<Vector3>();

    bool lobbyMode;
    Transform lobbyRoot;
    readonly List<Light> lbDisabledLights = new List<Light>();
    Color lbPrevAmbient; bool lbPrevFog; Color lbPrevFogColor; float lbPrevFogDensity; Color lbPrevBg;

    class LbCab
    {
        public string key, kind, status = "free";
        public Transform root; public Vector3 front, faceDir;   // front: 통로 쪽 앞 지점 (월드), faceDir: 기계가 바라보는 방향
        public Renderer ring, marquee; public Material ringMat, marqueeMat;
        public Transform spinner;
        public float hover, baseScale = 1f;   // 12-06 baseScale: 대형 크레인 1.35
    }
    readonly Dictionary<string, LbCab> lbCabs = new Dictionary<string, LbCab>();
    readonly List<Renderer> lbNeon = new List<Renderer>();

    // ---- 시스템 부스 (12-03 시즌2: 룰렛·사다리·예측·명예의 전당·모의투자) — 키는 "booth:xxx" ----
    class LbBooth
    {
        public string key, kind; public Transform root, spin; public Vector3 front;
        public Material ringMat; public Color accent; public float hover;
    }
    readonly Dictionary<string, LbBooth> lbBooths = new Dictionary<string, LbBooth>();
    string lbNearKey = "";
    float lbNearT;

    class LbAvatar
    {
        public string name; public Transform root, body, tag; public Material tagMat;
        public Vector3 target; public Quaternion face; public string mode = "plaza", sig = "";
        public float wanderT, phase; public bool alive = true;
        public Transform bubble; public Material bubbleMat; public string sayId = "", tagUrl = ""; public float sayT;
        public string color = "", lookSig = ""; // 12-05 치장실
        public float steerSide; // 12-05 구역 배치 길찾기
    }

    // ---- 내 캐릭터 조작 (12-03: 방향키 이동 · 채팅 말풍선) ----
    string lbMeName = "";
    Vector2 lbMoveIn;
    bool lbRun; // 12-05: Shift / 모바일 달리기 버튼
    bool lbFollow;
    // 12-05: 캐릭터를 움직여 따라가기 시점이 켜질 때의 기본 거리 = 처음 거리 × 0.8³ (＋ 버튼 3번).
    //        사용자가 직접 확대/축소했다면 그 거리를 그대로 둔다 (초기화 버튼을 누르면 다시 적용)
    const float LB_FOLLOW_ZOOM = 0.64f;   // 12-05: ＋3번(0.512) → －1번 더 (×1.25)
    bool lbUserZoomed;
    float LbBaseDist() => (float)Screen.width / Mathf.Max(1, Screen.height) < 1f ? 15f : 11f;
    /// 처음/초기화 시점: 구역 배치면 입구 위에서 홀 전체를 비스듬히 내려다본다
    void LbCamHome(out Vector3 target, out float yaw, out float pitch, out float dist)
    {
        bool portrait = (float)Screen.width / Mathf.Max(1, Screen.height) < 1f;
        if (lbZoned) { target = new Vector3(-0.5f * lbScale, 0.6f, 0f); yaw = 90f; pitch = 40f; dist = (portrait ? 21f : 16f) * lbScale; }
        else { target = new Vector3(-0.5f, 0.9f, 0f); yaw = 90f; pitch = 24f; dist = portrait ? 15f : 11f; }
    }
    float lbMeEmitT, lbMeHeartT;
    Vector3 lbMeLastSent = new Vector3(999, 0, 999);
    const float LB_ME_SPEED = 2.4f, LB_RUN_MUL = 2.1f, LB_AV_R = 0.2f;
    readonly Dictionary<string, LbAvatar> lbAvatars = new Dictionary<string, LbAvatar>();

    // 카메라 (궤도)
    Vector3 lbTarget = new Vector3(-0.5f, 0.9f, 0f), lbTargetGoal;
    float lbYaw = 90f, lbPitch = 24f, lbDist = 11f, lbYawGoal = 90f, lbPitchGoal = 24f, lbDistGoal = 11f;
    string lbFocusKey; float lbFocusT;
    string lbHoverKey = "";

    // ======================================================================
    public void JsLobbyEnter(string json)
    {
        JObject o;
        try { o = JObject.Parse(json); } catch { return; }
        JsMedalExit();
        bool already = lobbyMode;
        LobbyTeardown();
        lobbyMode = true;
        spectating = false; spectateFrame = null; phase = "idle";
        if (stageRoot) stageRoot.gameObject.SetActive(false);

        // 씬 조명 끄고 로비 조명/안개 (이미 로비면 저장값 유지)
        if (!already)
        {
        lbDisabledLights.Clear();
        foreach (var l in FindObjectsByType<Light>(FindObjectsSortMode.None))
            if (l.enabled) { l.enabled = false; lbDisabledLights.Add(l); }
        lbPrevAmbient = RenderSettings.ambientLight; lbPrevFog = RenderSettings.fog;
        lbPrevFogColor = RenderSettings.fogColor; lbPrevFogDensity = RenderSettings.fogDensity; lbPrevBg = cam.backgroundColor;
        }
        RenderSettings.ambientLight = Hex("#a5b4fc") * 0.55f;
        RenderSettings.fog = true; RenderSettings.fogMode = FogMode.Exponential;
        RenderSettings.fogColor = Hex("#0b0720"); RenderSettings.fogDensity = 0.02f;
        cam.backgroundColor = Hex("#0b0720");

        lobbyRoot = new GameObject("Lobby").transform;
        lbObst.Clear();
        if (o["hall"] is JObject hall)
        {
            lbZoned = true;
            lbXMin = F(hall["xMin"], -10.5f); lbXMax = F(hall["xMax"], 10.5f); lbZH = F(hall["zHalf"], 8.1f); lbScale = F(hall["scale"], 1f);
            RenderSettings.fogDensity = 0.02f / lbScale; // 넓어진 홀 끝이 안개에 묻히지 않게
        }
        else
        {
            lbZoned = false;
            lbXMin = LB_X0 - 4.5f; lbXMax = -LB_X0 + 2.2f + LB_XEXT; lbZH = 4.7f;
        }
        if (lbZoned) BuildZonedHall(o); else BuildLobbyHall(o);
        var cabs = o["cabinets"] as JArray;
        if (cabs != null) foreach (var c in cabs) if (c is JObject co) BuildLobbyCabinet(co);
        if (o["booths"] is JArray bths) foreach (var b in bths) if (b is JObject bo) BuildLobbyBooth(bo);

        LbCamHome(out lbTarget, out lbYaw, out lbPitch, out lbDist);
        lbTargetGoal = lbTarget; lbYawGoal = lbYaw; lbPitchGoal = lbPitch; lbDistGoal = lbDist;
        lbFocusKey = null;
        Emit("lobby_ready", "{}");
    }

    public void JsLobbyExit()
    {
        if (!lobbyMode) return;
        LobbyTeardown();
        lobbyMode = false;
        foreach (var l in lbDisabledLights) if (l) l.enabled = true;
        lbDisabledLights.Clear();
        RenderSettings.ambientLight = lbPrevAmbient; RenderSettings.fog = lbPrevFog;
        RenderSettings.fogColor = lbPrevFogColor; RenderSettings.fogDensity = lbPrevFogDensity;
        if (cam) cam.backgroundColor = lbPrevBg;
        if (stageRoot) stageRoot.gameObject.SetActive(true);
        camBaseInit = false;
    }

    void LobbyTeardown()
    {
        LobbyExtrasTeardown(); HockeyTeardown(); HoopsTeardown();
        if (lobbyRoot) Destroy(lobbyRoot.gameObject);
        lobbyRoot = null;
        lbCabs.Clear(); lbAvatars.Clear(); lbNeon.Clear(); lbBooths.Clear();
        lbHoverKey = "";
        if (lbNearKey != "") { lbNearKey = ""; Emit("lobby_near", new JObject { ["key"] = "" }); }
    }

    /// {"cabinets":[{"key","status"}], "avatars":[{"name","tag","spot":"play|queue|watch|plaza","key","n"}]}
    public void JsLobbyState(string json)
    {
        if (!lobbyMode) return;
        JObject o;
        try { o = JObject.Parse(json); } catch { return; }
        if (o["cabinets"] is JArray cs)
            foreach (var c in cs)
                if (lbCabs.TryGetValue((string)c["key"] ?? "", out var cab)) cab.status = (string)c["status"] ?? "free";

        var seen = new HashSet<string>();
        if (o["avatars"] is JArray avs)
        {
            foreach (var a in avs)
            {
                string name = (string)a["name"]; if (string.IsNullOrEmpty(name)) continue;
                seen.Add(name);
                string spot = (string)a["spot"] ?? "plaza";
                bool isNew = !lbAvatars.TryGetValue(name, out var av);
                if (isNew) { av = SpawnAvatar(name, (string)a["color"], (string)a["tag"]); lbAvatars[name] = av; }
                // 👗 꾸미기가 바뀌었으면 몸을 다시 그린다
                var lookObj = a["look"] as JObject;
                string lookSig = lookObj != null ? lookObj.ToString(Newtonsoft.Json.Formatting.None) : "";
                if (lookSig != av.lookSig) ApplyAvatarLook(av, lookObj, lookSig);
                else if ((string)a["tag"] is string tg && tg != "" && tg != av.tagUrl) SetAvatarTag(av, tg);
                float ax = F(a["x"], float.NaN), az = F(a["z"], float.NaN);
                bool hasPos = !float.IsNaN(ax) && !float.IsNaN(az);
                if (spot == "me")
                {
                    // 내 캐릭터: 서버 배치를 따르지 않고 직접 조작. 처음 들어올 때만 마지막 위치에서 시작
                    av.mode = "me"; av.alive = true; av.sig = "me";
                    if (isNew)
                    {
                        // 저장된 자리가 없으면 화면 가운데 통로 입구 쪽에서 시작 (기계와 겹치면 통로로)
                        var p0 = hasPos ? LbClampHall(new Vector3(ax, 0, az)) : LbEntrancePoint();
                        if (LbBlocked(p0)) p0 = LbEntrancePoint(); // 예전 자리가 새 배치의 기계 속이면 입구에서
                        av.root.position = p0; av.target = p0;
                        av.root.rotation = Quaternion.Euler(0, hasPos ? F(a["yaw"], 90f) : 90f, 0);
                    }
                    if (isNew) EmitMe(av, true);
                }
                else if (spot == "free" && hasPos)
                {
                    av.alive = true;
                    var tp = LbClampHall(new Vector3(ax, 0, az));
                    if (isNew) av.root.position = tp; // 처음 보이는 사람은 그 자리에 바로
                    av.mode = "free"; av.sig = "free";
                    av.target = tp;
                    av.face = Quaternion.Euler(0, F(a["yaw"], 90f), 0);
                }
                else PlaceAvatar(av, spot, (string)a["key"], (int?)a["n"] ?? 0);
                // 채팅 말풍선
                string sayId = (string)a["sayId"] ?? "";
                if (sayId != "" && sayId != av.sayId && (string)a["say"] is string sayUrl && sayUrl != "")
                {
                    av.sayId = sayId;
                    ShowBubble(av, sayUrl);
                }
            }
        }
        var gone = new List<string>();
        foreach (var kv in lbAvatars) if (!seen.Contains(kv.Key)) gone.Add(kv.Key);
        foreach (var n in gone)
        {
            var av = lbAvatars[n];
            // 입구로 걸어 나가고 사라짐
            av.mode = "leave"; av.sig = ""; av.target = new Vector3(lbXMin + 0.2f, 0, Random.Range(-1f, 1f)); av.alive = false;
        }
    }

    /// "dYaw|dPitch|zoomFactor|panX|panY" (React 드래그/휠/핀치)
    public void JsLobbyCam(string s)
    {
        if (!lobbyMode) return;
        if (hpMode || plMode) return; // 12-08 농구·당구 중 확대/축소 → 로비 범위로 카메라가 끌려가 화면이 까매지던 문제
        var p = (s ?? "").Split('|');
        float G(int i) => p.Length > i && float.TryParse(p[i], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : 0f;
        if (p.Length > 0 && p[0] == "reset")
        {
            LbCamHome(out lbTargetGoal, out lbYawGoal, out lbPitchGoal, out lbDistGoal);
            lbFocusKey = null; lbFollow = false; lbUserZoomed = false;
            return;
        }
        lbFocusKey = null;
        if (Mathf.Abs(G(3)) + Mathf.Abs(G(4)) > 0.01f) lbFollow = false; // 손으로 화면을 옮기면 내 캐릭터 따라가기 해제
        lbYawGoal += G(0);
        lbPitchGoal = Mathf.Clamp(lbPitchGoal + G(1), 8f, 70f);
        float z = G(2); if (z > 0f) { lbDistGoal = Mathf.Clamp(lbDistGoal * z, 3.2f, lbZoned ? 26f * lbScale : 20f); if (Mathf.Abs(z - 1f) > 0.001f) lbUserZoomed = true; }
        var rot = Quaternion.Euler(0f, lbYawGoal, 0f);
        lbTargetGoal += rot * new Vector3(-G(3), 0f, G(4)) * lbDistGoal * 0.0018f;
        lbTargetGoal.x = Mathf.Clamp(lbTargetGoal.x, lbXMin + 0.8f, lbXMax - 0.6f);
        lbTargetGoal.z = Mathf.Clamp(lbTargetGoal.z, -lbZH + (lbZoned ? 0.8f : 2.5f), lbZH - (lbZoned ? 0.8f : 2.5f));
    }

    /// "x|y|click" (0~1 화면 좌표, y 는 위에서부터) → 호버/선택
    public void JsLobbyPoint(string s)
    {
        if (!lobbyMode || !cam) return;
        var p = (s ?? "").Split('|');
        if (p.Length < 2) return;
        float.TryParse(p[0], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out float nx);
        float.TryParse(p[1], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out float ny);
        bool click = p.Length > 2 && p[2] == "1";
        string key = "";
        if (nx >= 0f && ny >= 0f)
        {
            var ray = cam.ScreenPointToRay(new Vector3(nx * Screen.width, (1f - ny) * Screen.height, 0f));
            if (Physics.Raycast(ray, out var hit, 60f, 1 << L_LOBBY, QueryTriggerInteraction.Collide))
            {
                var t = hit.collider.transform;
                while (t && !t.name.StartsWith("Cab:")) t = t.parent;
                if (t) key = t.name.Substring(4);
            }
        }
        if (key != lbHoverKey)
        {
            lbHoverKey = key;
            Emit("lobby_hover", new JObject { ["key"] = key });
        }
        if (click && key != "") Emit("lobby_pick", new JObject { ["key"] = key });
    }

    /// 이 기기에서 조작하는 멤버 이름 (빈 문자열 = 구경만)
    // 🦘 12-08 점프 (데스크톱 Ctrl · 모바일 점프 버튼) — 몸만 위로 (내 화면)
    static float lbJumpY, lbJumpV;
    public void JsLobbyJump(string _)
    {
        if (!lobbyMode) return;
        if (lbJumpY <= 0.001f && lbJumpV == 0f) lbJumpV = 3.7f;
    }

    public void JsLobbyMe(string name)
    {
        lbMeName = name ?? "";
        lbMoveIn = Vector2.zero;
    }

    /// "x|y[|run]" (-1~1) 방향 입력: y+ = 화면 안쪽(카메라 앞), x+ = 오른쪽. 0|0 = 멈춤. 세 번째 값 1 = 달리기
    public void JsLobbyMove(string s)
    {
        if (!lobbyMode) return;
        var p = (s ?? "").Split('|');
        float G(int i) => p.Length > i && float.TryParse(p[i], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : 0f;
        lbMoveIn = Vector2.ClampMagnitude(new Vector2(G(0), G(1)), 1f);
        lbRun = G(2) > 0.5f;
        if (lbMoveIn.sqrMagnitude > 0.01f)
        {
            // 12-05: 걷기 시작할 때마다 기본 확대(＋3번)로 — 따라가는 중에 직접 확대/축소한 건 멈출 때까지 유지
            if (!lbFollow) lbDistGoal = LbBaseDist() * LB_FOLLOW_ZOOM;
            lbFollow = true; lbFocusKey = null;
        }
    }

    void EmitMe(LbAvatar av, bool force)
    {
        var p = av.root.position;
        if (!force && (p - lbMeLastSent).sqrMagnitude < 0.0004f) return;
        lbMeLastSent = p;
        Emit("lobby_me", new JObject { ["x"] = Mathf.Round(p.x * 100f) / 100f, ["z"] = Mathf.Round(p.z * 100f) / 100f, ["yaw"] = Mathf.Round(av.root.eulerAngles.y) });
    }

    static Vector3 LbClampHall(Vector3 p) => new Vector3(Mathf.Clamp(p.x, lbXMin + 0.4f, lbXMax - 0.35f), 0, Mathf.Clamp(p.z, -lbZH + 0.35f, lbZH - 0.35f));
    static Vector3 LbEntrancePoint() => new Vector3(lbXMin + 0.9f, 0, Random.Range(-0.9f, 0.9f));

    bool LbBlocked(Vector3 p)
    {
        if (p.x < lbXMin + 0.4f || p.x > lbXMax - 0.35f || Mathf.Abs(p.z) > lbZH - 0.35f) return true;
        // 기계·부스는 돌려 놓일 수 있으므로 각자의 로컬 좌표로 판정
        foreach (var c in lbCabs.Values)
        {
            var lp = c.root.InverseTransformPoint(p);
            if (Mathf.Abs(lp.x) < 0.68f + LB_AV_R && Mathf.Abs(lp.z) < 0.56f + LB_AV_R) return true;
        }
        foreach (var b in lbBooths.Values)
        {
            var lp = b.root.InverseTransformPoint(p);
            if (Mathf.Abs(lp.x) < 0.66f + LB_AV_R && Mathf.Abs(lp.z) < 0.42f + LB_AV_R) return true;
        }
        foreach (var o in lbObst)
        {
            float dx = p.x - o.x, dz = p.z - o.z, r = o.y + LB_AV_R;
            if (dx * dx + dz * dz < r * r) return true;
        }
        return false;
    }

    /// 벽·기계에 막히면 미끄러지듯 한 축으로만 이동
    Vector3 LbMove(Vector3 pos, Vector3 step)
    {
        var n = pos + step;
        if (LbBlocked(pos)) return LbClampHall(n); // 기계 안에 끼어 있으면 자유롭게 빠져나오게
        if (!LbBlocked(n)) return n;
        var nx = pos + new Vector3(step.x, 0, 0);
        if (!LbBlocked(nx)) return nx;
        var nz = pos + new Vector3(0, 0, step.z);
        if (!LbBlocked(nz)) return nz;
        return pos;
    }

    void SetAvatarTag(LbAvatar av, string url)
    {
        var old = av.tagMat;
        av.tagMat = UnlitMat("#0f172a", url);
        if (av.tag) av.tag.GetComponent<Renderer>().sharedMaterial = av.tagMat;
        if (old) Destroy(old);
        av.tagUrl = url;
    }

    void ShowBubble(LbAvatar av, string url)
    {
        if (!av.root) return;
        if (!av.bubble)
            av.bubble = V(av.root, MeshGen.PlaneDouble(1.95f, 0.61f), Std("#ffffff", 0f, 1f), new Vector3(0, 1.8f, 0), name: "Chat Bubble").transform;
        var old = av.bubbleMat;
        av.bubbleMat = UnlitMat("#ffffff", url);
        av.bubble.GetComponent<Renderer>().sharedMaterial = av.bubbleMat;
        if (old) Destroy(old);
        av.bubble.gameObject.SetActive(true);
        av.sayT = 7f;
    }

    /// 기계 앞으로 카메라를 날려 보낸 뒤 "lobby_arrive"
    public void JsLobbyFocus(string key)
    {
        if (!lobbyMode || !lbCabs.TryGetValue(key ?? "", out var c)) return;
        lbFocusKey = key; lbFocusT = 0f; lbFollow = false;
        lbTargetGoal = c.root.position + new Vector3(0, 1.3f, 0);
        lbYawGoal = Quaternion.LookRotation(-c.faceDir).eulerAngles.y;
        // 현재 yaw 와 가까운 쪽으로
        while (lbYawGoal - lbYaw > 180f) lbYawGoal -= 360f;
        while (lbYawGoal - lbYaw < -180f) lbYawGoal += 360f;
        lbPitchGoal = 14f; lbDistGoal = 3.4f;
    }

    // ======================================================================
    // 빌드
    // ======================================================================
    void BuildLobbyHall(JObject o)
    {
        float xMin = LB_X0 - 4.5f, xMax = -LB_X0 + 2.2f + LB_XEXT, len = xMax - xMin, cx = (xMin + xMax) / 2f;
        // 바닥 카펫 (JS 캔버스 무늬 반복)
        var floorMat = Std("#1e1b4b", 0f, 0.85f);
        var floor = V(lobbyRoot, MeshGen.BoxSingle(len, 0.1f, 9.2f), floorMat, new Vector3(cx, -0.05f, 0), name: "Floor");
        string carpet = (string)o["carpet"];
        if (!string.IsNullOrEmpty(carpet))
            LoadTex(carpet, t => { if (!floorMat) return; t.wrapMode = TextureWrapMode.Repeat; floorMat.mainTexture = t; floorMat.mainTextureScale = new Vector2(len / 2.2f, 9.2f / 2.2f); floorMat.color = Color.white; });
        // 통로 네온 라인
        var aisle = Std("#22d3ee", 0f, 0.4f, "#06b6d4", 1.4f);
        foreach (float z in new[] { -1.35f, 1.35f })
            lbNeon.Add(V(lobbyRoot, MeshGen.BoxSingle(len - 3f, 0.012f, 0.05f), aisle, new Vector3(cx + 1f, 0.006f, z), name: "Aisle Neon").GetComponent<Renderer>());

        // 벽 (뒤, 좌우) + 천장 조명 바
        var wall = Std("#140f2e", 0.1f, 0.8f);
        V(lobbyRoot, MeshGen.BoxSingle(0.2f, 4.2f, 9.2f), wall, new Vector3(xMax + 0.1f, 2.1f, 0), name: "Back Wall");
        foreach (float s in new[] { -1f, 1f })
        {
            V(lobbyRoot, MeshGen.BoxSingle(len, 4.2f, 0.2f), wall, new Vector3(cx, 2.1f, s * 4.7f), name: "Side Wall");
            var strip = Std("#f0abfc", 0f, 0.4f, s > 0 ? "#e879f9" : "#38bdf8", 1.8f);
            lbNeon.Add(V(lobbyRoot, MeshGen.BoxSingle(len, 0.06f, 0.04f), strip, new Vector3(cx, 3.6f, s * 4.58f), name: "Wall Neon").GetComponent<Renderer>());
            lbNeon.Add(V(lobbyRoot, MeshGen.BoxSingle(len, 0.04f, 0.04f), strip, new Vector3(cx, 0.08f, s * 4.58f), name: "Wall Neon Low").GetComponent<Renderer>());
        }
        // 뒷벽 간판
        string sign = (string)o["sign"];
        var signMat = UnlitMat("#7c3aed", sign);
        V(lobbyRoot, MeshGen.PlaneDouble(5.6f, 1.4f), signMat, new Vector3(xMax - 0.02f, 3.0f, 0), Quaternion.Euler(0, 90f, 0), name: "Arcade Sign");
        // 입구 아치
        var arch = Std("#fde047", 0.3f, 0.4f, "#facc15", 1.2f);
        foreach (float s in new[] { -1f, 1f })
            V(lobbyRoot, MeshGen.BoxSingle(0.18f, 3.4f, 0.18f), arch, new Vector3(xMin + 0.4f, 1.7f, s * 2.4f), name: "Arch Post");
        // 환영 문구는 뒷벽 간판 아래 (입구 위에 두면 휴대폰 시점에서 화면 아래를 가림)
        string welcome = (string)o["welcome"];
        V(lobbyRoot, MeshGen.PlaneDouble(4.2f, 0.7f), UnlitMat("#be185d", welcome), new Vector3(xMax - 0.03f, 1.75f, 0), Quaternion.Euler(0, 90f, 0), name: "Welcome");

        // 조명: 위에서 내려오는 따뜻한 빛 + 통로 컬러 포인트 4개 (모바일 고려해 최소)
        var dir = new GameObject("Lobby Key").AddComponent<Light>();
        dir.transform.SetParent(lobbyRoot, false);
        dir.type = LightType.Directional; dir.intensity = 0.55f; dir.color = Hex("#fde68a");
        dir.transform.rotation = Quaternion.Euler(62f, 70f, 0f);
        string[] cols = { "#ec4899", "#22d3ee", "#a855f7", "#f59e0b", "#ef4444" };
        for (int i = 0; i < 5; i++)
        {
            var l = new GameObject("Lobby Point").AddComponent<Light>();
            l.transform.SetParent(lobbyRoot, false);
            l.type = LightType.Point; l.color = Hex(cols[i]); l.intensity = 2.2f; l.range = 7.5f;
            l.transform.position = new Vector3(LB_X0 + 1f + i * 4f, 3.2f, 0f);
        }
    }

    void BuildLobbyCabinet(JObject c)
    {
        string key = (string)c["key"]; if (string.IsNullOrEmpty(key)) return;
        int row = (int?)c["row"] ?? 0, slot = (int?)c["slot"] ?? 0;
        string kind = (string)c["kind"] ?? "figure";
        var accent = Hex((string)c["accent"] ?? "#22d3ee", Color.cyan);
        float x = LB_X0 + slot * LB_SPACING;
        float z = row == 0 ? LB_ROW_Z : -LB_ROW_Z;
        bool placed = c["x"] != null && c["z"] != null;
        if (placed) { x = F(c["x"], x); z = F(c["z"], z); }
        var g = new GameObject("Cab:" + key) { layer = L_LOBBY };
        g.transform.SetParent(lobbyRoot, false);
        g.transform.position = new Vector3(x, 0, z);
        g.transform.rotation = Quaternion.Euler(0, placed ? F(c["yaw"], 0f) : row == 0 ? 180f : 0f, 0);   // 로컬 +z = 통로 쪽
        float sc = Mathf.Clamp(F(c["scale"], 1f), 0.5f, 2f);
        g.transform.localScale = Vector3.one * sc;
        var cab = new LbCab { key = key, kind = kind, root = g.transform, baseScale = sc };
        cab.faceDir = g.transform.forward;
        cab.front = g.transform.position + cab.faceDir * 0.95f * sc;

        var bc = g.AddComponent<BoxCollider>();
        bc.center = new Vector3(0, 1.35f, 0); bc.size = new Vector3(1.35f, 2.7f, 1.15f); bc.isTrigger = true;

        var t = g.transform;
        string hex = "#" + ColorUtility.ToHtmlStringRGB(accent);
        string dark = "#" + ColorUtility.ToHtmlStringRGB(Color.Lerp(accent, Color.black, 0.78f));
        var body = Std(dark, 0.35f, 0.45f);
        var trim = Std(hex, 0.2f, 0.4f, hex, 0.9f);
        var metal = Std("#cbd5e1", 0.9f, 0.25f);
        if (kind == "bigdoll") { BuildBigDollCabinet(t, c, cab, bc, hex); lbCabs[key] = cab; return; }
        bool crane = kind != "medal" && kind != "capsule" && kind != "slot" && kind != "janken" && kind != "pachinko" && kind != "roulette" && kind != "holdem" && kind != "darts";

        V(t, MeshGen.BoxSingle(1.3f, 1.0f, 1.05f), body, new Vector3(0, 0.5f, 0), name: "Body");
        V(t, MeshGen.BoxSingle(1.32f, 0.05f, 1.07f), trim, new Vector3(0, 1.0f, 0), name: "Trim");
        V(t, MeshGen.BoxSingle(1.32f, 0.05f, 1.07f), trim, new Vector3(0, 0.04f, 0), name: "Kick");
        // 조작 패널 + 조이스틱
        V(t, MeshGen.BoxSingle(1.25f, 0.1f, 0.34f), Std("#0f172a", 0.3f, 0.5f), new Vector3(0, 0.98f, 0.62f), Quaternion.Euler(18f, 0, 0), name: "Panel");
        V(t, MeshGen.Cylinder(0.018f, 0.018f, 0.16f, 8), metal, new Vector3(-0.25f, 1.1f, 0.62f), name: "Stick");
        V(t, MeshGen.Sphere(0.05f, 12, 8), Std("#ef4444", 0.1f, 0.3f, "#ef4444", 0.5f), new Vector3(-0.25f, 1.19f, 0.62f), name: "Knob");
        V(t, MeshGen.Cylinder(0.06f, 0.06f, 0.04f, 16), Std("#facc15", 0.1f, 0.3f, "#facc15", 1.0f), new Vector3(0.22f, 1.04f, 0.63f), name: "Button");
        // 유리 케이스 + 기둥
        V(t, MeshGen.BoxSingle(1.2f, 1.1f, 0.95f), Trans("#bae6fd", 0.16f), new Vector3(0, 1.58f, 0), name: "Glass");
        for (int i = 0; i < 4; i++)
            V(t, MeshGen.BoxSingle(0.05f, 1.12f, 0.05f), metal, new Vector3(i < 2 ? -0.6f : 0.6f, 1.58f, i % 2 == 0 ? -0.47f : 0.47f), name: "Post");
        V(t, MeshGen.BoxSingle(1.3f, 0.1f, 1.05f), body, new Vector3(0, 2.18f, 0), name: "Roof");

        // 안쪽 미니 상품 (종류별)
        BuildMiniPrize(t, kind, accent, cab);
        if (crane)
        {
            V(t, MeshGen.Cylinder(0.07f, 0.09f, 0.12f, 12), metal, new Vector3(0.1f, 1.95f, 0), name: "Mini Claw");
            V(t, MeshGen.Cylinder(0.006f, 0.006f, 0.18f, 6), metal, new Vector3(0.1f, 2.06f, 0), name: "Mini Cable");
        }

        // 위 간판 (JS 가 그린 이미지)
        var mq = UnlitMat(hex, (string)c["marquee"]);
        cab.marqueeMat = mq;
        V(t, MeshGen.BoxSingle(1.34f, 0.48f, 0.16f), body, new Vector3(0, 2.48f, 0.1f), name: "Marquee Box");
        cab.marquee = V(t, MeshGen.PlaneDouble(1.28f, 0.42f), mq, new Vector3(0, 2.48f, 0.185f), Quaternion.Euler(0, 180f, 0), name: "Marquee").GetComponent<Renderer>();

        // 바닥 상태 링 (빈자리 초록 · 플레이 중 주황 · 중단 회색)
        cab.ringMat = Std("#34d399", 0f, 0.4f, "#34d399", 1.6f);
        cab.ring = V(t, MeshGen.Ring(0.34f, 0.42f, 32), cab.ringMat, new Vector3(0, 0.015f, 0.98f), Quaternion.Euler(90f, 0, 0), name: "Status Ring").GetComponent<Renderer>();
        V(t, MeshGen.Ring(0.34f, 0.42f, 32), cab.ringMat, new Vector3(0, 0.016f, 0.98f), Quaternion.Euler(-90f, 0, 0), name: "Status Ring B");
        lbCabs[key] = cab;
    }

    /// 🧸 12-06 란기쿠 인형(대형): 사람 키만 한 세로 유리장 + 안에 큰 인형(누끼 이미지) + 아래 디지털 숫자판
    void BuildBigDollCabinet(Transform t, JObject c, LbCab cab, BoxCollider bc, string hex)
    {
        bc.center = new Vector3(0, 1.45f, 0); bc.size = new Vector3(1.25f, 2.9f, 1.0f);
        var body = Std("#2e1065", 0.35f, 0.45f);
        var neon = Std(hex, 0.1f, 0.4f, hex, 1.8f);
        var metal = Std("#e2e8f0", 0.9f, 0.25f);
        // 받침 + 조작부
        V(t, MeshGen.BoxSingle(1.15f, 0.42f, 0.95f), body, new Vector3(0, 0.21f, 0), name: "Base");
        V(t, MeshGen.BoxSingle(1.17f, 0.04f, 0.97f), neon, new Vector3(0, 0.43f, 0), name: "Base Trim");
        V(t, MeshGen.BoxSingle(0.62f, 0.16f, 0.03f), Std("#000000", 0f, 0.6f), new Vector3(0, 0.27f, 0.48f), name: "LED Panel");
        V(t, MeshGen.BoxSingle(0.5f, 0.09f, 0.01f), Std("#ff2a2a", 0f, 0.5f, "#ff1f1f", 2.4f), new Vector3(0, 0.27f, 0.497f), name: "LED Digits");
        V(t, MeshGen.Cylinder(0.07f, 0.07f, 0.04f, 18), Std("#ef4444", 0.1f, 0.3f, "#ef4444", 1.2f), new Vector3(0.42f, 0.12f, 0.49f), Quaternion.Euler(90f, 0, 0), name: "Stop Button");
        // 유리장 (높이 2.0) + 네온 기둥
        const float y0 = 0.45f, gh = 2.0f;
        V(t, MeshGen.BoxSingle(1.05f, gh, 0.85f), Trans("#fbcfe8", 0.12f), new Vector3(0, y0 + gh / 2f, 0), name: "Glass");
        V(t, MeshGen.BoxSingle(1.0f, gh - 0.04f, 0.02f), Std("#3b0a3a", 0.1f, 0.8f), new Vector3(0, y0 + gh / 2f, -0.41f), name: "Back Wall");
        V(t, MeshGen.BoxSingle(1.0f, 0.03f, 0.8f), Std("#9f1239", 0.05f, 0.9f), new Vector3(0, y0 + 0.02f, 0), name: "Velvet Floor");
        for (int i = 0; i < 4; i++)
            V(t, MeshGen.BoxSingle(0.05f, gh, 0.05f), i < 2 ? neon : metal, new Vector3(i % 2 == 0 ? -0.53f : 0.53f, y0 + gh / 2f, i < 2 ? 0.43f : -0.43f), name: "Post");
        V(t, MeshGen.BoxSingle(0.02f, gh - 0.1f, 0.02f), metal, new Vector3(0, y0 + gh / 2f, 0.43f), name: "Door Seam");
        V(t, MeshGen.BoxSingle(0.1f, 0.1f, 0.04f), Std("#fbbf24", 0.8f, 0.3f, "#f59e0b", 0.4f), new Vector3(0, y0 + gh * 0.5f, 0.45f), name: "Lock");
        V(t, MeshGen.BoxSingle(1.15f, 0.12f, 0.95f), body, new Vector3(0, y0 + gh + 0.06f, 0), name: "Roof");
        V(t, MeshGen.BoxSingle(1.17f, 0.04f, 0.97f), neon, new Vector3(0, y0 + gh, 0), name: "Roof Trim");
        // 인형 (누끼 이미지 — 양면 판, 앞 = +z)
        float dw = 0.92f, dh = dw * 943f / 600f;
        if (dh > gh - 0.12f) { dh = gh - 0.12f; dw = dh * 600f / 943f; }
        string img = (string)c["img"];
        // 12-06: 납작한 그림 대신 3D 모델 (앞/뒤 부푼 면) — 천천히 돌아 입체감이 보이게
        cab.spinner = BuildBigDollModel(t, new Vector3(0, y0 + 0.04f, -0.05f), dh, img);
        // 안쪽 핑크 조명
        var l = new GameObject("Doll Light").AddComponent<Light>();
        l.transform.SetParent(t, false); l.transform.localPosition = new Vector3(0, y0 + gh - 0.2f, 0.25f);
        l.type = LightType.Point; l.color = new Color(1f, 0.75f, 0.9f); l.intensity = 1.6f; l.range = 2.4f;

        // 위 간판 + 바닥 상태 링 (다른 기계와 같은 구성)
        var mq = UnlitMat(hex, (string)c["marquee"]);
        cab.marqueeMat = mq;
        V(t, MeshGen.BoxSingle(1.2f, 0.46f, 0.16f), body, new Vector3(0, y0 + gh + 0.38f, 0.1f), name: "Marquee Box");
        cab.marquee = V(t, MeshGen.PlaneDouble(1.14f, 0.4f), mq, new Vector3(0, y0 + gh + 0.38f, 0.185f), Quaternion.Euler(0, 180f, 0), name: "Marquee").GetComponent<Renderer>();
        cab.ringMat = Std("#34d399", 0f, 0.4f, "#34d399", 1.6f);
        cab.ring = V(t, MeshGen.Ring(0.34f, 0.42f, 32), cab.ringMat, new Vector3(0, 0.015f, 0.98f), Quaternion.Euler(90f, 0, 0), name: "Status Ring").GetComponent<Renderer>();
        V(t, MeshGen.Ring(0.34f, 0.42f, 32), cab.ringMat, new Vector3(0, 0.016f, 0.98f), Quaternion.Euler(-90f, 0, 0), name: "Status Ring B");
    }

    /// {"key":"booth:roulette","kind":"roulette|ladder|predict|fame|trade","x","z","accent","sign":blobUrl}
    void BuildLobbyBooth(JObject b)
    {
        string key = (string)b["key"]; if (string.IsNullOrEmpty(key)) return;
        string kind = (string)b["kind"] ?? "";
        float x = F(b["x"], 0f), z = F(b["z"], 0f);
        var accent = Hex((string)b["accent"] ?? "#f59e0b", Color.yellow);
        string hex = "#" + ColorUtility.ToHtmlStringRGB(accent);
        string dark = "#" + ColorUtility.ToHtmlStringRGB(Color.Lerp(accent, Color.black, 0.72f));
        var g = new GameObject("Cab:" + key) { layer = L_LOBBY };
        g.transform.SetParent(lobbyRoot, false);
        g.transform.position = new Vector3(x, 0, z);
        g.transform.rotation = Quaternion.Euler(0, b["yaw"] != null ? F(b["yaw"], 0f) : z > 0 ? 180f : 0f, 0); // 로컬 +z = 통로 쪽
        var bc = g.AddComponent<BoxCollider>();
        bc.center = new Vector3(0, 1.1f, 0); bc.size = new Vector3(1.3f, 2.2f, 0.9f); bc.isTrigger = true;
        var t = g.transform;
        var bo = new LbBooth { key = key, kind = kind, root = t, accent = accent };
        bo.front = t.position + t.forward * 0.8f;

        var body = Std(dark, 0.3f, 0.5f);
        var trim = Std(hex, 0.2f, 0.4f, hex, 1.1f);
        var gold = Std("#fbbf24", 0.85f, 0.25f, "#f59e0b", 0.4f);
        if (kind == "hockey")
        {
            // 🏒 12-05 에어하키 테이블 (긴 쪽 = 로컬 x) + 위에 매단 간판
            bc.size = new Vector3(2.1f, 1.2f, 1.2f); bc.center = new Vector3(0, 0.6f, 0);
            BuildHockeyTableModel(t, 2.0f, 1.1f, hex);
            V(t, MeshGen.BoxSingle(1.36f, 0.5f, 0.08f), body, new Vector3(0, 2.55f, 0), name: "Sign Box");
            V(t, MeshGen.PlaneDouble(1.24f, 0.44f), UnlitMat(hex, (string)b["sign"]), new Vector3(0, 2.55f, 0.045f), Quaternion.Euler(0, 180f, 0), name: "Sign");
            V(t, MeshGen.PlaneDouble(1.24f, 0.44f), UnlitMat(hex, (string)b["sign"]), new Vector3(0, 2.55f, -0.045f), name: "Sign B");
            foreach (float sx in new[] { -0.6f, 0.6f })
                V(t, MeshGen.Cylinder(0.01f, 0.01f, 1.4f, 4), Std("#94a3b8", 0.8f, 0.3f), new Vector3(sx, 3.5f, 0), name: "Sign Chain");
            foreach (float lx in new[] { -0.75f, 0f, 0.75f }) { var w = t.TransformPoint(new Vector3(lx, 0, 0)); lbObst.Add(new Vector3(w.x, 0.52f, w.z)); }
        }
        else if (kind == "hoops")
        {
            // 🏀 12-06 농구 슈팅 머신 (로컬 +z = 통로 쪽, 골대는 안쪽)
            bc.size = new Vector3(1.2f, 2.6f, 1.9f); bc.center = new Vector3(0, 1.3f, -0.35f);
            var net = Trans("#e0f2fe", 0.14f);
            V(t, MeshGen.BoxSingle(1.1f, 0.75f, 0.45f), body, new Vector3(0, 0.375f, 0.45f), name: "Front Base");
            V(t, MeshGen.BoxSingle(1.12f, 0.05f, 0.47f), trim, new Vector3(0, 0.77f, 0.45f), name: "Front Trim");
            V(t, MeshGen.BoxSingle(1.0f, 0.05f, 1.6f), Std("#16a34a", 0f, 0.7f), new Vector3(0, 0.78f, -0.35f), Quaternion.Euler(4f, 0, 0), name: "Ramp");
            foreach (float sx in new[] { -0.54f, 0.54f })
            {
                V(t, MeshGen.BoxSingle(0.04f, 1.8f, 1.6f), net, new Vector3(sx, 1.7f, -0.35f), name: "Side Net");
                V(t, MeshGen.BoxSingle(0.06f, 2.3f, 0.06f), trim, new Vector3(sx, 1.15f, 0.22f), name: "Post");
            }
            V(t, MeshGen.BoxSingle(1.1f, 2.4f, 0.08f), body, new Vector3(0, 1.2f, -1.15f), name: "Back Panel");
            V(t, MeshGen.BoxSingle(0.7f, 0.5f, 0.04f), Std("#f8fafc", 0.1f, 0.3f), new Vector3(0, 2.05f, -1.08f), name: "Backboard");
            V(t, MeshGen.BoxSingle(0.3f, 0.22f, 0.01f), Std("#ef4444", 0f, 0.5f, "#ef4444", 0.6f), new Vector3(0, 1.95f, -1.055f), name: "Board Box");
            V(t, MeshGen.Torus(0.15f, 0.012f, 8, 24), Std("#f97316", 0.6f, 0.3f, "#ea580c", 0.8f), new Vector3(0, 1.82f, -0.9f), Quaternion.Euler(90f, 0, 0), name: "Rim");
            V(t, MeshGen.Cylinder(0.15f, 0.1f, 0.22f, 12), Trans("#f8fafc", 0.35f), new Vector3(0, 1.71f, -0.9f), name: "Net");
            var ballM = Std("#ea580c", 0.05f, 0.6f);
            for (int i = 0; i < 4; i++) V(t, MeshGen.Sphere(0.09f, 12, 8), ballM, new Vector3(-0.3f + i * 0.2f, 0.9f, 0.05f - (i % 2) * 0.1f), name: "Ball");
            V(t, MeshGen.BoxSingle(1.1f, 0.42f, 0.08f), body, new Vector3(0, 2.7f, -1.1f), name: "Sign Box");
            V(t, MeshGen.PlaneDouble(1.0f, 0.36f), UnlitMat(hex, (string)b["sign"]), new Vector3(0, 2.7f, -1.055f), Quaternion.Euler(0, 180f, 0), name: "Sign");
            foreach (float lz in new[] { 0.35f, -0.35f, -0.95f }) { var w = t.TransformPoint(new Vector3(0, 0, lz)); lbObst.Add(new Vector3(w.x, 0.6f, w.z)); }
            bo.front = t.position + t.forward * 1.1f;
        }
        else if (kind == "pool")
        {
            // 🎱 12-08 당구대 (긴 쪽 = 로컬 x) + 위에 매단 간판 · 큐 걸이
            bc.size = new Vector3(2.2f, 1.2f, 1.25f); bc.center = new Vector3(0, 0.6f, 0);
            BuildPoolTableModel(t, 1.9f, 0.95f);
            string[] bcol = { "#facc15", "#2563eb", "#dc2626", "#7c3aed", "#f97316", "#16a34a", "#111827", "#f8fafc" };
            for (int i = 0; i < bcol.Length; i++)
                V(t, MeshGen.Sphere(0.028f, 12, 8), Std(bcol[i], 0.1f, 0.3f), i == 7 ? new Vector3(-0.47f, 0.85f, 0f) : new Vector3(0.4f + (i < 3 ? 0 : i < 5 ? 0.05f : 0.1f), 0.85f, (i < 3 ? (i - 1) : i < 5 ? (i - 3.5f) : (i - 5.5f)) * 0.058f), name: "Mini Ball");
            V(t, MeshGen.Cylinder(0.008f, 0.012f, 1.25f, 8), Std("#d6a35c", 0.2f, 0.5f), new Vector3(0.05f, 0.88f, 0.12f), Quaternion.Euler(0, 0, 88f), name: "Mini Cue");
            V(t, MeshGen.BoxSingle(1.36f, 0.5f, 0.08f), body, new Vector3(0, 2.55f, 0), name: "Sign Box");
            V(t, MeshGen.PlaneDouble(1.24f, 0.44f), UnlitMat(hex, (string)b["sign"]), new Vector3(0, 2.55f, 0.045f), Quaternion.Euler(0, 180f, 0), name: "Sign");
            V(t, MeshGen.PlaneDouble(1.24f, 0.44f), UnlitMat(hex, (string)b["sign"]), new Vector3(0, 2.55f, -0.045f), name: "Sign B");
            foreach (float sx in new[] { -0.6f, 0.6f })
                V(t, MeshGen.Cylinder(0.01f, 0.01f, 1.4f, 4), Std("#94a3b8", 0.8f, 0.3f), new Vector3(sx, 3.5f, 0), name: "Sign Chain");
            V(t, MeshGen.BoxSingle(1.2f, 0.06f, 0.3f), Std("#166534", 0.3f, 0.4f), new Vector3(0, 1.75f, 0), name: "Lamp Shade");
            V(t, MeshGen.BoxSingle(1.1f, 0.01f, 0.24f), Std("#fef9c3", 0f, 0.3f, "#fde68a", 1.4f), new Vector3(0, 1.72f, 0), name: "Lamp Glow");
            foreach (float lx in new[] { -0.8f, 0f, 0.8f }) { var w = t.TransformPoint(new Vector3(lx, 0, 0)); lbObst.Add(new Vector3(w.x, 0.62f, w.z)); }
            bo.front = t.position + t.forward * 1.0f;
        }
        else {
        // 카운터
        V(t, MeshGen.BoxSingle(1.25f, 0.95f, 0.75f), body, new Vector3(0, 0.475f, 0), name: "Counter");
        V(t, MeshGen.BoxSingle(1.31f, 0.06f, 0.81f), trim, new Vector3(0, 0.97f, 0), name: "Counter Top");
        V(t, MeshGen.BoxSingle(1.27f, 0.05f, 0.05f), trim, new Vector3(0, 0.5f, 0.39f), name: "Front Neon");
        // 간판 기둥 + 간판
        foreach (float sx in new[] { -0.58f, 0.58f })
            V(t, MeshGen.BoxSingle(0.05f, 1.45f, 0.05f), Std("#cbd5e1", 0.9f, 0.25f), new Vector3(sx, 1.7f, -0.3f), name: "Sign Post");
        V(t, MeshGen.BoxSingle(1.3f, 0.5f, 0.08f), body, new Vector3(0, 2.45f, -0.3f), name: "Sign Box");
        V(t, MeshGen.PlaneDouble(1.24f, 0.44f), UnlitMat(hex, (string)b["sign"]), new Vector3(0, 2.45f, -0.255f), Quaternion.Euler(0, 180f, 0), name: "Sign");
        }

        // 종류별 장식
        switch (kind)
        {
            case "room":
            {
                // 🏠 마이룸 입구: 카운터 위 작은 집 + 뒤쪽 문
                var house = Std("#fef3c7", 0.1f, 0.5f);
                V(t, MeshGen.Box(0.42f, 0.3f, 0.34f), house, new Vector3(0, 1.17f, 0), name: "House");
                V(t, MeshGen.Cylinder(0f, 0.34f, 0.24f, 4), Std("#dc2626", 0.1f, 0.5f), new Vector3(0, 1.43f, 0), rot: Quaternion.Euler(0, 45f, 0), name: "Roof");
                V(t, MeshGen.Box(0.1f, 0.17f, 0.02f), Std("#78350f", 0.1f, 0.6f), new Vector3(0, 1.1f, 0.175f), name: "Door");
                V(t, MeshGen.Box(0.08f, 0.08f, 0.02f), Std("#fde68a", 0f, 0.3f, "#facc15", 1.2f), new Vector3(0.13f, 1.2f, 0.175f), name: "Window");
                V(t, MeshGen.BoxSingle(0.9f, 2.1f, 0.08f), Std("#78350f", 0.1f, 0.6f), new Vector3(0, 1.05f, -0.42f), name: "Big Door");
                V(t, MeshGen.Sphere(0.04f, 8, 6), Std("#facc15", 0.8f, 0.25f), new Vector3(0.32f, 1.05f, -0.37f), name: "Knob");
                break;
            }
            case "roulette":
            {
                var wheel = new GameObject("Wheel").transform; wheel.SetParent(t, false);
                wheel.localPosition = new Vector3(0, 1.62f, -0.28f);
                var spin = new GameObject("Spin").transform; spin.SetParent(wheel, false);
                string[] wc = { "#ef4444", "#f8fafc", "#22c55e", "#f8fafc", "#3b82f6", "#f8fafc", "#a855f7", "#fbbf24" };
                for (int i = 0; i < 8; i++)
                {
                    var seg = V(spin, MeshGen.BoxSingle(0.05f, 0.27f, 0.02f), Std(wc[i], 0.1f, 0.4f, wc[i], 0.5f), Vector3.zero, Quaternion.Euler(0, 0, i * 45f), name: "Seg");
                    seg.transform.localPosition = Quaternion.Euler(0, 0, i * 45f) * new Vector3(0, 0.15f, 0);
                    V(spin, MeshGen.Sphere(0.045f, 8, 6), Std(wc[i], 0.1f, 0.3f, wc[i], 0.9f), Quaternion.Euler(0, 0, i * 45f + 22.5f) * new Vector3(0, 0.22f, 0), name: "Dot");
                }
                V(wheel, MeshGen.Cylinder(0.05f, 0.05f, 0.06f, 12), gold, Vector3.zero, Quaternion.Euler(90f, 0, 0), name: "Hub");
                V(wheel, MeshGen.Ring(0.3f, 0.34f, 32), trim, new Vector3(0, 0, 0.01f), name: "Rim");
                V(wheel, MeshGen.Ring(0.3f, 0.34f, 32), trim, new Vector3(0, 0, -0.01f), Quaternion.Euler(0, 180f, 0), name: "Rim B");
                bo.spin = spin;
                break;
            }
            case "ladder":
            {
                var rail = Std("#fde68a", 0.3f, 0.4f, "#fbbf24", 0.6f);
                for (int i = 0; i < 4; i++)
                    V(t, MeshGen.BoxSingle(0.03f, 0.8f, 0.03f), rail, new Vector3(-0.36f + i * 0.24f, 1.5f, -0.28f), name: "Rail");
                int[] rr = { 0, 2, 1, 0, 2, 1 };
                for (int j = 0; j < rr.Length; j++)
                    V(t, MeshGen.BoxSingle(0.24f, 0.025f, 0.025f), rail, new Vector3(-0.24f + rr[j] * 0.24f, 1.22f + j * 0.11f, -0.28f), name: "Rung");
                break;
            }
            case "predict":
            {
                // 투표함 + 물음표 구슬
                V(t, MeshGen.BoxSingle(0.5f, 0.4f, 0.4f), Trans("#bae6fd", 0.3f), new Vector3(0, 1.2f, -0.05f), name: "Ballot Box");
                V(t, MeshGen.BoxSingle(0.22f, 0.02f, 0.04f), Std("#0f172a", 0.2f, 0.5f), new Vector3(0, 1.41f, -0.05f), name: "Slit");
                var orb = V(t, MeshGen.Sphere(0.1f, 12, 8), Std(hex, 0.2f, 0.3f, hex, 1.4f), new Vector3(0, 1.62f, -0.05f), name: "Orb");
                bo.spin = orb.transform;
                break;
            }
            case "fame":
            {
                // 트로피
                var cup = new GameObject("Trophy").transform; cup.SetParent(t, false); cup.localPosition = new Vector3(0, 0.98f, -0.05f);
                V(cup, MeshGen.BoxSingle(0.24f, 0.08f, 0.24f), Std("#1f2937", 0.4f, 0.4f), new Vector3(0, 0.04f, 0), name: "Base");
                V(cup, MeshGen.Cylinder(0.03f, 0.04f, 0.18f, 10), gold, new Vector3(0, 0.17f, 0), name: "Stem");
                V(cup, MeshGen.Cylinder(0.15f, 0.07f, 0.24f, 16), gold, new Vector3(0, 0.38f, 0), name: "Cup");
                V(cup, MeshGen.Ring(0.05f, 0.075f, 16), gold, new Vector3(0.16f, 0.4f, 0), Quaternion.Euler(0, 90f, 0), name: "Handle");
                V(cup, MeshGen.Ring(0.05f, 0.075f, 16), gold, new Vector3(-0.16f, 0.4f, 0), Quaternion.Euler(0, -90f, 0), name: "Handle");
                bo.spin = cup;
                break;
            }
            case "trade":
            {
                // 시세 모니터 2대 (막대 차트)
                for (int m = 0; m < 2; m++)
                {
                    float mx = m == 0 ? -0.3f : 0.3f;
                    V(t, MeshGen.BoxSingle(0.52f, 0.36f, 0.04f), Std("#0f172a", 0.3f, 0.4f), new Vector3(mx, 1.3f, -0.2f), Quaternion.Euler(-8f, 0, 0), name: "Monitor");
                    for (int k = 0; k < 5; k++)
                    {
                        float h = 0.06f + ((k * 37 + m * 11) % 5) * 0.045f;
                        string col = ((k + m) % 3 == 0) ? "#ef4444" : "#22c55e";
                        V(t, MeshGen.BoxSingle(0.06f, h, 0.01f), Std(col, 0f, 0.4f, col, 1.5f), new Vector3(mx - 0.18f + k * 0.09f, 1.18f + h / 2f, -0.175f), name: "Bar");
                    }
                }
                break;
            }
        }
        // 바닥 링
        bo.ringMat = Std(hex, 0f, 0.4f, hex, 1.4f);
        V(t, MeshGen.Ring(0.34f, 0.42f, 32), bo.ringMat, new Vector3(0, 0.015f, 0.8f), Quaternion.Euler(90f, 0, 0), name: "Booth Ring");
        V(t, MeshGen.Ring(0.34f, 0.42f, 32), bo.ringMat, new Vector3(0, 0.016f, 0.8f), Quaternion.Euler(-90f, 0, 0), name: "Booth Ring B");
        // 부스 위 컬러 조명 (작게)
        var l = new GameObject("Booth Light").AddComponent<Light>();
        l.transform.SetParent(t, false); l.transform.localPosition = new Vector3(0, 2.2f, 0.6f);
        l.type = LightType.Point; l.color = accent; l.intensity = 1.4f; l.range = 2.6f;
        lbBooths[key] = bo;
    }

    void BuildMiniPrize(Transform t, string kind, Color accent, LbCab cab)
    {
        string hex = "#" + ColorUtility.ToHtmlStringRGB(accent);
        switch (kind)
        {
            case "plush":
                for (int i = 0; i < 3; i++)
                {
                    var c = Std(i == 0 ? "#f9a8d4" : i == 1 ? "#fde68a" : "#a5b4fc", 0f, 0.8f);
                    V(t, MeshGen.Sphere(0.13f, 14, 10), c, new Vector3(-0.3f + i * 0.3f, 1.18f, (i - 1) * 0.12f), scale: new Vector3(1.2f, 0.8f, 1f), name: "Mini Plush");
                }
                break;
            case "pusher":
            case "medal":
                for (int i = 0; i < 14; i++)
                    V(t, MeshGen.Cylinder(0.07f, 0.07f, 0.02f, 14), Std("#facc15", 0.85f, 0.3f), new Vector3(-0.4f + (i % 7) * 0.13f, 1.15f + (i / 7) * 0.025f, -0.1f + (i / 7) * 0.18f), Quaternion.Euler(Random.Range(-8f, 8f), 0, Random.Range(-8f, 8f)), name: "Mini Coin");
                V(t, MeshGen.BoxSingle(1.0f, 0.08f, 0.3f), Std("#94a3b8", 0.8f, 0.3f), new Vector3(0, 1.17f, -0.32f), name: "Mini Pusher");
                break;
            case "capsule":
                string[] cs = { "#fda4af", "#fde047", "#93c5fd", "#86efac", "#c4b5fd" };
                for (int i = 0; i < 12; i++)
                    V(t, MeshGen.Sphere(0.09f, 12, 8), Std(cs[i % 5], 0.1f, 0.25f), new Vector3(-0.42f + (i % 6) * 0.17f, 1.18f + (i / 6) * 0.15f, (i % 2) * 0.12f - 0.06f), name: "Mini Capsule");
                break;
            case "turntable":
            {
                var sp = new GameObject("Mini Turntable").transform;
                sp.SetParent(t, false); sp.localPosition = new Vector3(0.05f, 1.1f, 0);
                V(sp, MeshGen.Cylinder(0.4f, 0.4f, 0.03f, 32), Std("#7c3aed", 0.2f, 0.4f, "#6d28d9", 0.4f), Vector3.zero, name: "Disc");
                for (int i = 0; i < 3; i++)
                {
                    float a = i * Mathf.PI * 2f / 3f;
                    V(sp, MeshGen.Sphere(0.1f, 12, 8), Std(i == 0 ? "#f9a8d4" : i == 1 ? "#fde68a" : "#93c5fd", 0f, 0.8f), new Vector3(Mathf.Cos(a) * 0.24f, 0.08f, Mathf.Sin(a) * 0.24f), name: "Mini Plush");
                }
                cab.spinner = sp;
                break;
            }
            case "gimmick":
                V(t, MeshGen.BoxSingle(0.22f, 0.18f, 0.22f), Std("#475569", 0.85f, 0.3f), new Vector3(-0.3f, 1.14f, 0.1f), name: "Mini Heavy");
                V(t, MeshGen.BoxSingle(0.2f, 0.16f, 0.24f), Trans("#a5f3fc", 0.8f), new Vector3(0.05f, 1.13f, -0.15f), name: "Mini Ice");
                V(t, MeshGen.Sphere(0.1f, 12, 8), Std("#22c55e", 0.05f, 0.35f), new Vector3(0.32f, 1.15f, 0.12f), name: "Mini Ball");
                V(t, MeshGen.BoxSingle(0.16f, 0.12f, 0.16f), Std("#f59e0b", 0.05f, 0.4f), new Vector3(0.05f, 1.11f, 0.22f), name: "Mini Tower");
                V(t, MeshGen.BoxSingle(0.16f, 0.12f, 0.16f), Std("#ef4444", 0.05f, 0.4f), new Vector3(0.05f, 1.23f, 0.22f), name: "Mini Tower");
                break;
            // ---- 🎰 미니게임 코너 (12-05) ----
            case "slot":
            {
                // 릴 3개 (가로 원통) + 7 표시 + 옆 레버
                string[] sy = { "#ef4444", "#facc15", "#ef4444" };
                for (int i = 0; i < 3; i++)
                {
                    V(t, MeshGen.Cylinder(0.14f, 0.14f, 0.24f, 18), Std("#f8fafc", 0.1f, 0.35f), new Vector3(-0.32f + i * 0.32f, 1.5f, 0.05f), Quaternion.Euler(0, 0, 90f), name: "Mini Reel");
                    V(t, MeshGen.BoxSingle(0.1f, 0.14f, 0.02f), Std(sy[i], 0.1f, 0.3f, sy[i], 0.9f), new Vector3(-0.32f + i * 0.32f, 1.5f, 0.2f), name: "Mini Seven");
                }
                V(t, MeshGen.BoxSingle(1.0f, 0.36f, 0.06f), Std("#0f172a", 0.3f, 0.5f), new Vector3(0, 1.5f, -0.12f), name: "Mini Reel Back");
                V(t, MeshGen.Cylinder(0.02f, 0.02f, 0.5f, 8), Std("#cbd5e1", 0.9f, 0.25f), new Vector3(0.7f, 1.45f, 0.1f), name: "Mini Lever");
                V(t, MeshGen.Sphere(0.07f, 12, 8), Std("#ef4444", 0.1f, 0.3f, "#ef4444", 0.6f), new Vector3(0.7f, 1.72f, 0.1f), name: "Mini Lever Knob");
                V(t, MeshGen.BoxSingle(0.9f, 0.05f, 0.4f), Std("#facc15", 0.85f, 0.3f), new Vector3(0, 1.12f, 0.05f), name: "Mini Coin Tray");
                break;
            }
            case "janken":
            {
                // 가위·바위·보 + 가운데 LED 판
                V(t, MeshGen.BoxSingle(0.9f, 0.5f, 0.05f), Std("#1e3a8a", 0.2f, 0.4f, "#3b82f6", 0.7f), new Vector3(0, 1.62f, -0.2f), name: "Mini LED");
                V(t, MeshGen.Sphere(0.12f, 14, 10), Std("#94a3b8", 0.2f, 0.6f), new Vector3(-0.32f, 1.24f, 0.1f), name: "Mini Rock");
                V(t, MeshGen.BoxSingle(0.05f, 0.26f, 0.03f), Std("#fbbf24", 0.1f, 0.4f), new Vector3(-0.03f, 1.28f, 0.1f), Quaternion.Euler(0, 0, 14f), name: "Mini Scissor");
                V(t, MeshGen.BoxSingle(0.05f, 0.26f, 0.03f), Std("#fbbf24", 0.1f, 0.4f), new Vector3(0.03f, 1.28f, 0.1f), Quaternion.Euler(0, 0, -14f), name: "Mini Scissor");
                V(t, MeshGen.BoxSingle(0.26f, 0.3f, 0.03f), Std("#fde68a", 0.05f, 0.6f), new Vector3(0.32f, 1.28f, 0.1f), name: "Mini Paper");
                for (int i = 0; i < 3; i++)
                    V(t, MeshGen.Cylinder(0.05f, 0.05f, 0.03f, 14), Std(i == 0 ? "#ef4444" : i == 1 ? "#facc15" : "#3b82f6", 0.1f, 0.3f, i == 0 ? "#ef4444" : i == 1 ? "#facc15" : "#3b82f6", 0.9f), new Vector3(-0.32f + i * 0.32f, 1.07f, 0.4f), name: "Mini Hand Button");
                break;
            }
            case "pachinko":
            {
                // 세운 핀판 + 은구슬
                V(t, MeshGen.BoxSingle(1.0f, 0.9f, 0.04f), Std("#064e3b", 0.2f, 0.5f, "#10b981", 0.25f), new Vector3(0, 1.55f, -0.25f), name: "Mini Board");
                for (int r = 0; r < 5; r++)
                    for (int i = 0; i < 6; i++)
                        V(t, MeshGen.Cylinder(0.012f, 0.012f, 0.06f, 6), Std("#fde68a", 0.9f, 0.2f), new Vector3(-0.4f + i * 0.16f + (r % 2) * 0.08f, 1.25f + r * 0.14f, -0.2f), Quaternion.Euler(90f, 0, 0), name: "Mini Pin");
                for (int i = 0; i < 6; i++)
                    V(t, MeshGen.Sphere(0.035f, 10, 8), Std("#e2e8f0", 0.95f, 0.1f), new Vector3(-0.3f + i * 0.12f, 1.16f + (i % 2) * 0.05f, -0.15f), name: "Mini Ball");
                V(t, MeshGen.Cylinder(0.08f, 0.08f, 0.03f, 16), Std("#f43f5e", 0.1f, 0.3f, "#f43f5e", 1.0f), new Vector3(0, 1.45f, -0.2f), Quaternion.Euler(90f, 0, 0), name: "Mini Chucker");
                break;
            }
            case "roulette":
            {
                // 비스듬히 세운 룰렛판 (천천히 회전)
                var tilt = new GameObject("Mini Roulette Tilt").transform;
                tilt.SetParent(t, false); tilt.localPosition = new Vector3(0, 1.5f, -0.05f); tilt.localRotation = Quaternion.Euler(70f, 0, 0);
                var sp = new GameObject("Mini Roulette").transform;
                sp.SetParent(tilt, false);
                V(sp, MeshGen.Cylinder(0.42f, 0.42f, 0.04f, 36), Std("#1f2937", 0.3f, 0.4f), Vector3.zero, name: "Wheel");
                for (int i = 0; i < 12; i++)
                {
                    float a = i * 30f;
                    string col = i % 2 == 0 ? "#ef4444" : "#0f172a";
                    if (i == 0) col = "#22c55e";
                    V(sp, MeshGen.BoxSingle(0.07f, 0.01f, 0.34f), Std(col, 0.1f, 0.35f, col, i == 0 ? 0.8f : 0.2f), Quaternion.Euler(0, a, 0) * new Vector3(0, 0.025f, 0.2f), Quaternion.Euler(0, a, 0), name: "Seg");
                }
                V(sp, MeshGen.Cylinder(0.07f, 0.07f, 0.06f, 16), Std("#facc15", 0.9f, 0.25f), new Vector3(0, 0.03f, 0), name: "Hub");
                cab.spinner = sp;
                break;
            }
            case "holdem":
            {
                // 초록 펠트 테이블 + 커뮤니티 카드 5장 + 칩 더미
                V(t, MeshGen.Cylinder(0.5f, 0.5f, 0.05f, 32), Std("#15803d", 0.05f, 0.85f), new Vector3(0, 1.12f, 0), Quaternion.Euler(0, 0, 0), name: "Mini Felt");
                V(t, MeshGen.Cylinder(0.53f, 0.53f, 0.04f, 32), Std("#78350f", 0.2f, 0.5f), new Vector3(0, 1.1f, 0), name: "Mini Rail");
                for (int i = 0; i < 5; i++)
                    V(t, MeshGen.BoxSingle(0.1f, 0.01f, 0.14f), Std("#f8fafc", 0.05f, 0.5f), new Vector3(-0.24f + i * 0.12f, 1.155f, -0.05f), name: "Mini Card");
                V(t, MeshGen.BoxSingle(0.1f, 0.01f, 0.14f), Std("#b91c1c", 0.05f, 0.5f), new Vector3(-0.06f, 1.155f, -0.3f), Quaternion.Euler(0, 8f, 0), name: "Mini Card Back");
                V(t, MeshGen.BoxSingle(0.1f, 0.01f, 0.14f), Std("#b91c1c", 0.05f, 0.5f), new Vector3(0.06f, 1.155f, -0.3f), Quaternion.Euler(0, -8f, 0), name: "Mini Card Back");
                string[] chipCol = { "#facc15", "#ef4444", "#3b82f6" };
                for (int c = 0; c < 3; c++)
                    for (int h = 0; h < 2 + c; h++)
                        V(t, MeshGen.Cylinder(0.045f, 0.045f, 0.02f, 16), Std(chipCol[c], 0.2f, 0.4f), new Vector3(-0.18f + c * 0.18f, 1.16f + h * 0.022f, 0.22f), name: "Mini Chip");
                break;
            }
            case "darts":
            {
                // 🎯 12-06 세워 놓은 다트판 (앞 = 로컬 +z) + 꽂힌 다트 3개
                var bd = new GameObject("Mini Dartboard").transform;
                bd.SetParent(t, false); bd.localPosition = new Vector3(0, 1.62f, -0.2f); bd.localRotation = Quaternion.Euler(90f, 0, 0);
                V(bd, MeshGen.Cylinder(0.4f, 0.4f, 0.05f, 40), Std("#111827", 0.1f, 0.8f), Vector3.zero, name: "Surround");
                V(bd, MeshGen.Cylinder(0.32f, 0.32f, 0.055f, 40), Std("#1c1917", 0.05f, 0.85f), Vector3.zero, name: "Board");
                V(bd, MeshGen.Cylinder(0.3f, 0.3f, 0.058f, 40), Std("#dc2626", 0.05f, 0.6f), Vector3.zero, name: "Double");
                V(bd, MeshGen.Cylinder(0.285f, 0.285f, 0.06f, 40), Std("#f5e9c8", 0.05f, 0.8f), Vector3.zero, name: "Outer Single");
                V(bd, MeshGen.Cylinder(0.19f, 0.19f, 0.062f, 40), Std("#16a34a", 0.05f, 0.6f), Vector3.zero, name: "Treble");
                V(bd, MeshGen.Cylinder(0.175f, 0.175f, 0.064f, 40), Std("#1c1917", 0.05f, 0.85f), Vector3.zero, name: "Inner Single");
                V(bd, MeshGen.Cylinder(0.035f, 0.035f, 0.066f, 20), Std("#16a34a", 0.05f, 0.5f), Vector3.zero, name: "Outer Bull");
                V(bd, MeshGen.Cylinder(0.016f, 0.016f, 0.068f, 16), Std("#dc2626", 0.05f, 0.5f, "#dc2626", 0.6f), Vector3.zero, name: "Bull");
                Vector2[] dp = { new Vector2(0.02f, 0.05f), new Vector2(-0.12f, 0.15f), new Vector2(0.1f, -0.09f) };
                foreach (var q in dp)
                {
                    var dart = new GameObject("Mini Dart").transform; dart.SetParent(t, false);
                    dart.localPosition = new Vector3(q.x, 1.62f + q.y, -0.16f);
                    dart.localRotation = Quaternion.Euler(80f, 0, Random.Range(-10f, 10f));
                    V(dart, MeshGen.Cylinder(0.012f, 0.012f, 0.09f, 8), Std("#94a3b8", 0.9f, 0.25f), new Vector3(0, 0.045f, 0), name: "Barrel");
                    V(dart, MeshGen.BoxSingle(0.06f, 0.05f, 0.004f), Std("#f43f5e", 0f, 0.5f, "#f43f5e", 0.5f), new Vector3(0, 0.11f, 0), name: "Flight");
                    V(dart, MeshGen.BoxSingle(0.004f, 0.05f, 0.06f), Std("#f43f5e", 0f, 0.5f, "#f43f5e", 0.5f), new Vector3(0, 0.11f, 0), name: "Flight");
                }
                break;
            }
            default: // figure
                V(t, MeshGen.Cylinder(0.025f, 0.025f, 0.9f, 8), Std("#e2e8f0", 0.9f, 0.2f), new Vector3(0, 1.2f, -0.12f), Quaternion.Euler(0, 0, 90f), name: "Mini Bar");
                V(t, MeshGen.Cylinder(0.025f, 0.025f, 0.9f, 8), Std("#e2e8f0", 0.9f, 0.2f), new Vector3(0, 1.2f, 0.12f), Quaternion.Euler(0, 0, 90f), name: "Mini Bar");
                V(t, MeshGen.BoxSingle(0.26f, 0.3f, 0.42f), Std(hex, 0.2f, 0.35f), new Vector3(0, 1.38f, 0), Quaternion.Euler(0, 12f, 0), name: "Mini Box");
                break;
        }
    }

    // ---- 아바타 ----
    LbAvatar SpawnAvatar(string name, string colorHex, string tagUrl)
    {
        var root = new GameObject("Avatar " + name).transform;
        root.SetParent(lobbyRoot, false);
        root.position = new Vector3(lbXMin + 0.5f, 0, Random.Range(-1.2f, 1.2f));   // 입구에서 등장
        var av = new LbAvatar { name = name, root = root, phase = Random.Range(0f, 10f), target = root.position, face = Quaternion.Euler(0, 90f, 0) };
        var body = new GameObject("Body").transform; body.SetParent(root, false);
        av.body = body;
        av.color = colorHex ?? "";
        BuildAvatarBody(body, colorHex, null);
        av.tagMat = UnlitMat("#0f172a", tagUrl);
        av.tagUrl = tagUrl ?? "";
        av.tag = V(root, MeshGen.PlaneDouble(0.78f, 0.2f), av.tagMat, new Vector3(0, 1.32f, 0), name: "Name Tag").transform;
        return av;
    }

    void ApplyAvatarLook(LbAvatar av, JObject look, string sig)
    {
        av.lookSig = sig;
        if (!av.body) return;
        float extra = BuildAvatarBody(av.body, av.color, look);
        if (av.tag) av.tag.localPosition = new Vector3(0, 1.32f + extra, 0);
    }

    void PlaceAvatar(LbAvatar av, string spot, string key, int n)
    {
        av.alive = true;
        LbCab cab = null;
        if (!string.IsNullOrEmpty(key)) lbCabs.TryGetValue(key, out cab);
        if (cab == null && spot != "plaza") spot = "plaza";
        string sig = spot == "plaza" ? "plaza" : spot + ":" + key + ":" + n;
        if (av.sig == sig) return;
        av.sig = sig;
        av.mode = spot;
        switch (spot)
        {
            case "play":
                av.target = cab.front;
                av.face = Quaternion.LookRotation(-cab.faceDir);
                break;
            case "queue":
                av.target = cab.front + cab.faceDir * (0.55f * (Mathf.Min(n, 2) + 1)) + cab.root.right * (n > 2 ? 0.35f : 0f);
                av.face = Quaternion.LookRotation(-cab.faceDir);
                break;
            case "watch":
            {
                float side = (n % 2 == 0 ? 1f : -1f) * (0.62f + 0.18f * (n / 2));
                av.target = cab.front + cab.faceDir * 0.35f + cab.root.right * side;
                av.face = Quaternion.LookRotation((cab.root.position + Vector3.up - av.target).WithY0());
                break;
            }
            default:
                av.target = LbPlazaPoint();
                av.face = Quaternion.Euler(0, Random.Range(0f, 360f), 0);
                av.wanderT = Random.Range(3f, 7f);
                av.mode = "plaza";
                break;
        }
    }

    // ======================================================================
    /// 광장 = 통로 가운데를 따라 서성이는 자리 (기계 사이를 구경 다니는 느낌)
    Vector3 LbPlazaPoint()
    {
        if (!lbZoned) return new Vector3(Random.Range(LB_X0 - 0.6f, -LB_X0 - 1.5f), 0, Random.Range(-0.75f, 0.75f));
        // 구역 배치: 입구 광장 · 카지노 앞 통로 · 피규어/인형 사이 · 피규어/밀판 사이 를 돌아다님
        for (int tries = 0; tries < 12; tries++)
        {
            float r = Random.value;
            Vector3 p = r < 0.4f ? new Vector3(Random.Range(lbXMin + 1.4f, lbXMin + 4.4f), 0, Random.Range(-1.8f, 1.8f))
                : r < 0.6f ? new Vector3(Random.Range(3.6f, 5.6f), 0, Random.Range(-2.6f, 2.6f))
                : r < 0.8f ? new Vector3(Random.Range(-3.4f, 3.0f), 0, Random.Range(2.0f, 2.8f))
                : new Vector3(Random.Range(-3.4f, 3.0f), 0, Random.Range(-4.6f, -2.0f));
            if (!LbBlocked(p)) return p;
        }
        return LbEntrancePoint();
    }

    void LobbyUpdate()
    {
        float dt = Time.deltaTime, tm = Time.time;
        // 카메라
        float k = 1f - Mathf.Exp(-dt * (lbFocusKey != null ? 3.2f : 7f));
        lbYaw = Mathf.Lerp(lbYaw, lbYawGoal, k);
        lbPitch = Mathf.Lerp(lbPitch, lbPitchGoal, k);
        lbDist = Mathf.Lerp(lbDist, lbDistGoal, k);
        lbTarget = Vector3.Lerp(lbTarget, lbTargetGoal, k);
        var rot = Quaternion.Euler(lbPitch, lbYaw, 0f);
        cam.transform.position = lbTarget - rot * Vector3.forward * lbDist;
        cam.transform.rotation = rot;
        cam.fieldOfView = Mathf.Lerp(cam.fieldOfView, 50f, k);
        if (lbFocusKey != null)
        {
            lbFocusT += dt;
            if (lbFocusT > 1.05f)
            {
                Emit("lobby_arrive", new JObject { ["key"] = lbFocusKey });
                lbFocusKey = null;
            }
        }

        // 기계: 상태 링 색 · 호버 강조 · 회전판 미니어처 회전
        foreach (var c in lbCabs.Values)
        {
            c.hover = Mathf.MoveTowards(c.hover, c.key == lbHoverKey || c.key == lbNearKey ? 1f : 0f, dt * 5f);
            string rc = c.status == "busy" ? "#fb923c" : c.status == "off" ? "#475569" : c.status == "empty" ? "#64748b" : "#34d399";
            float pulse = c.status == "busy" ? 1.2f + Mathf.Sin(tm * 6f) * 0.6f : 1.4f;
            if (c.ringMat)
            {
                var col = Hex(rc);
                c.ringMat.color = col;
                c.ringMat.SetColor("_EmissionColor", col * (pulse + c.hover * 1.5f));
            }
            if (c.root) c.root.localScale = Vector3.one * c.baseScale * (1f + c.hover * 0.035f);
            if (c.marqueeMat && c.marqueeMat.HasProperty("_EmissionColor") && c.marqueeMat.GetTexture("_EmissionMap"))
                c.marqueeMat.SetColor("_EmissionColor", Color.white * (c.status == "off" ? 0.35f : 0.9f + c.hover * 0.5f + Mathf.Sin(tm * 2.2f + c.root.position.x) * 0.08f));
            if (c.spinner) c.spinner.localRotation = Quaternion.Euler(0, tm * 25f, 0);
        }

        foreach (var b in lbBooths.Values)
        {
            bool on = b.key == lbHoverKey || b.key == lbNearKey;
            b.hover = Mathf.MoveTowards(b.hover, on ? 1f : 0f, dt * 5f);
            if (b.ringMat) b.ringMat.SetColor("_EmissionColor", b.accent * (1.3f + Mathf.Sin(tm * 3f + b.root.position.x) * 0.3f + b.hover * 1.8f));
            if (b.root) b.root.localScale = Vector3.one * (1f + b.hover * 0.035f);
            if (b.spin)
            {
                if (b.kind == "roulette") b.spin.localRotation = Quaternion.Euler(0, 0, tm * (40f + b.hover * 260f));
                else if (b.kind == "predict") b.spin.localPosition = new Vector3(0, 1.62f + Mathf.Sin(tm * 2.4f) * 0.04f, -0.05f);
                else if (b.kind == "fame") b.spin.localRotation = Quaternion.Euler(0, tm * 35f, 0);
            }
        }

        // 아바타: 목표로 걸어가기 · 도착하면 바라보기 · 광장은 가끔 서성임
        var dead = new List<string>();
        foreach (var av in lbAvatars.Values)
        {
            if (!av.root) continue;
            // 말풍선 (7초 뒤 사라짐, 카메라를 향함)
            if (av.bubble && av.bubble.gameObject.activeSelf)
            {
                av.sayT -= dt;
                if (av.sayT <= 0f) av.bubble.gameObject.SetActive(false);
                else if (cam) av.bubble.rotation = Quaternion.LookRotation(av.bubble.position - cam.transform.position);
            }
            if (av.mode == "me" && av.name == lbMeName)
            {
                bool moving = lbMoveIn.sqrMagnitude > 0.01f;
                LbMeSit(av, moving, dt);
                if (moving && cam)
                {
                    var fwd = cam.transform.forward; fwd.y = 0; fwd = fwd.sqrMagnitude < 1e-4f ? Vector3.forward : fwd.normalized;
                    var right = cam.transform.right; right.y = 0; right = right.sqrMagnitude < 1e-4f ? Vector3.right : right.normalized;
                    var dir = right * lbMoveIn.x + fwd * lbMoveIn.y;
                    var np = LbMove(av.root.position, dir * (LB_ME_SPEED * (lbRun ? LB_RUN_MUL : 1f) * dt));
                    av.root.position = np;
                    if (dir.sqrMagnitude > 1e-4f) av.root.rotation = Quaternion.Slerp(av.root.rotation, Quaternion.LookRotation(dir.normalized), 1f - Mathf.Exp(-dt * 12f));
                    av.target = np;
                }
                if (lbFollow) lbTargetGoal = av.root.position + new Vector3(0, 0.9f, 0);
                lbMeEmitT -= dt; lbMeHeartT -= dt;
                if (moving && lbMeEmitT <= 0f) { lbMeEmitT = 0.16f; EmitMe(av, false); }
                if (!moving && lbMeHeartT <= 0f) { lbMeHeartT = 2f; EmitMe(av, true); }
                if (!moving && lbMeEmitT > -0.5f && lbMeEmitT <= 0f) EmitMe(av, false); // 멈춘 자리 한 번 더 확정
                lbNearT -= dt;
                if (lbNearT <= 0f) { lbNearT = 0.12f; UpdateNear(av.root.position); }
                av.phase += dt * (moving ? (lbRun ? 17f : 11f) : 2.2f);
                if (av.body) av.body.localPosition = new Vector3(0, moving ? Mathf.Abs(Mathf.Sin(av.phase)) * (lbRun ? 0.09f : 0.06f) : Mathf.Sin(av.phase) * 0.012f, 0);
                LbSitApply(av);
                if (lbJumpV != 0f || lbJumpY > 0f)
                {
                    lbJumpV -= 11.5f * dt; lbJumpY += lbJumpV * dt;
                    if (lbJumpY <= 0f) { lbJumpY = 0f; lbJumpV = 0f; }
                }
                if (av.body && lbJumpY > 0f) av.body.localPosition += new Vector3(0, lbJumpY, 0);
                if (av.tag && cam) av.tag.rotation = Quaternion.LookRotation(av.tag.position - cam.transform.position);
                continue;
            }
            var pos = av.root.position;
            var to = av.target - pos; to.y = 0;
            float d = to.magnitude;
            bool walking = d > 0.04f;
            if (av.mode == "free" && d > 5f) { av.root.position = av.target; pos = av.target; d = 0f; walking = false; }
            if (walking)
            {
                float sp = av.mode == "free" ? Mathf.Clamp(d * 2.2f, 1.6f, 6.5f) : 1.6f; // 12-05: 달리는 사람(4.9/s)도 따라가게
                var np = av.mode == "free" ? pos + to.normalized * Mathf.Min(d, sp * dt) : LbSteer(pos, to.normalized, Mathf.Min(d, sp * dt), d, ref av.steerSide);
                var mv = np - pos; mv.y = 0;
                pos = np;
                av.root.position = pos;
                if (mv.sqrMagnitude > 1e-8f) av.root.rotation = Quaternion.Slerp(av.root.rotation, Quaternion.LookRotation(mv.normalized), 1f - Mathf.Exp(-dt * 10f));
            }
            else
            {
                av.root.rotation = Quaternion.Slerp(av.root.rotation, av.face, 1f - Mathf.Exp(-dt * 6f));
                if (!av.alive) { dead.Add(av.name); continue; }
                if (av.mode == "plaza")
                {
                    av.wanderT -= dt;
                    if (av.wanderT <= 0f)
                    {
                        av.target = LbPlazaPoint();
                        av.face = Quaternion.Euler(0, Random.Range(0f, 360f), 0);
                        av.wanderT = Random.Range(4f, 9f);
                    }
                }
            }
            av.phase += dt * (walking ? 11f : 2.2f);
            bool playing = av.mode == "play";
            float bob = walking ? Mathf.Abs(Mathf.Sin(av.phase)) * 0.06f : playing ? Mathf.Abs(Mathf.Sin(av.phase * 2.6f)) * 0.03f : Mathf.Sin(av.phase) * 0.012f;
            if (av.body) av.body.localPosition = new Vector3(0, bob, 0);
            LbSitApply(av);
            if (av.tag && cam) av.tag.rotation = Quaternion.LookRotation(av.tag.position - cam.transform.position);
        }
        foreach (var n in dead) { StopEmote(n); if (lbAvatars.TryGetValue(n, out var a) && a.root) Destroy(a.root.gameObject); lbAvatars.Remove(n); }
        RoomTick(dt); EmoteTick(dt); CelebrateTick(dt); HockeyTick(dt); PetTick(dt); XmasTick(dt); LobbyEventsTick(dt); HoopsTick(dt); PoolTick(dt);
    }

    /// 내 캐릭터 근처(앞쪽 1.15m)의 기계·부스 → "lobby_near" (바뀔 때만)
    void UpdateNear(Vector3 p)
    {
        string best = ""; float bd = 1.15f;
        foreach (var c in lbCabs.Values)
        {
            float d = Vector2.Distance(new Vector2(p.x, p.z), new Vector2(c.front.x, c.front.z));
            if (d < bd) { bd = d; best = c.key; }
        }
        foreach (var b in lbBooths.Values)
        {
            float d = Vector2.Distance(new Vector2(p.x, p.z), new Vector2(b.front.x, b.front.z));
            if (d < bd) { bd = d; best = b.key; }
        }
        if (best == lbNearKey) return;
        lbNearKey = best;
        Emit("lobby_near", new JObject { ["key"] = best });
    }

    /// 근처 기계/부스를 바라보게 (스페이스 상호작용 직후 연출)
    /// 12-05: 접속자 목록에서 이름 누르기 → 그 사람 바로 옆으로 순간이동 (뒤쪽·옆·앞 순서로 빈자리 찾기)
    public void JsLobbyGoTo(string name)
    {
        if (!lobbyMode || string.IsNullOrEmpty(name) || name == lbMeName) return;
        if (!lbAvatars.TryGetValue(name, out var t) || !t.root || !lbAvatars.TryGetValue(lbMeName, out var me) || !me.root) return;
        var tp = t.root.position; tp.y = 0;
        var back = (-t.root.forward).WithY0().normalized;
        var side = Vector3.Cross(Vector3.up, back);
        Vector3 spot = tp;
        bool found = false;
        foreach (var r in new[] { 0.85f, 1.25f, 1.7f })
        {
            foreach (var d in new[] { back, (back + side).normalized, (back - side).normalized, side, -side, -back })
            {
                var c = LbClampHall(tp + d * r);
                if ((c - (tp + d * r)).sqrMagnitude > 0.01f || LbBlocked(c)) continue;
                spot = c; found = true; break;
            }
            if (found) break;
        }
        if (!found) spot = LbClampHall(tp + back * 0.85f);
        me.root.position = spot;
        me.target = spot;
        var look = tp - spot; look.y = 0;
        if (look.sqrMagnitude > 1e-4f) me.root.rotation = Quaternion.LookRotation(look.normalized);
        lbFollow = true; lbFocusKey = null;
        lbDistGoal = LbBaseDist() * LB_FOLLOW_ZOOM;
        lbTargetGoal = spot + new Vector3(0, 0.9f, 0);
        EmitMe(me, true);
        lbNearT = 0f;
    }

    public void JsLobbyFaceNear(string _)
    {
        if (!lobbyMode || lbNearKey == "" || !lbAvatars.TryGetValue(lbMeName, out var me) || !me.root) return;
        Vector3 target = lbCabs.TryGetValue(lbNearKey, out var c) ? c.root.position : lbBooths.TryGetValue(lbNearKey, out var b) ? b.root.position : me.root.position;
        var dir = target - me.root.position; dir.y = 0;
        if (dir.sqrMagnitude > 1e-4f) me.root.rotation = Quaternion.LookRotation(dir.normalized);
    }
}

static class LobbyVecExt
{
    public static Vector3 WithY0(this Vector3 v) { v.y = 0; return v.sqrMagnitude < 1e-6f ? Vector3.forward : v; }
}
