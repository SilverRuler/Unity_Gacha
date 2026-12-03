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
        public float hover;
    }
    readonly Dictionary<string, LbCab> lbCabs = new Dictionary<string, LbCab>();
    readonly List<Renderer> lbNeon = new List<Renderer>();

    class LbAvatar
    {
        public string name; public Transform root, body, tag; public Material tagMat;
        public Vector3 target; public Quaternion face; public string mode = "plaza", sig = "";
        public float wanderT, phase; public bool alive = true;
    }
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
        BuildLobbyHall(o);
        var cabs = o["cabinets"] as JArray;
        if (cabs != null) foreach (var c in cabs) if (c is JObject co) BuildLobbyCabinet(co);

        lbTarget = lbTargetGoal = new Vector3(-0.5f, 0.9f, 0f);
        lbYaw = lbYawGoal = 90f; lbPitch = lbPitchGoal = 24f;
        float aspect = (float)Screen.width / Mathf.Max(1, Screen.height);
        lbDist = lbDistGoal = aspect < 1f ? 15f : 11f;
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
        if (lobbyRoot) Destroy(lobbyRoot.gameObject);
        lobbyRoot = null;
        lbCabs.Clear(); lbAvatars.Clear(); lbNeon.Clear();
        lbHoverKey = "";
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
                if (!lbAvatars.TryGetValue(name, out var av)) { av = SpawnAvatar(name, (string)a["color"], (string)a["tag"]); lbAvatars[name] = av; }
                PlaceAvatar(av, (string)a["spot"] ?? "plaza", (string)a["key"], (int?)a["n"] ?? 0);
            }
        }
        var gone = new List<string>();
        foreach (var kv in lbAvatars) if (!seen.Contains(kv.Key)) gone.Add(kv.Key);
        foreach (var n in gone)
        {
            var av = lbAvatars[n];
            // 입구로 걸어 나가고 사라짐
            av.mode = "leave"; av.sig = ""; av.target = new Vector3(LB_X0 - 4.2f, 0, Random.Range(-1f, 1f)); av.alive = false;
        }
    }

    /// "dYaw|dPitch|zoomFactor|panX|panY" (React 드래그/휠/핀치)
    public void JsLobbyCam(string s)
    {
        if (!lobbyMode) return;
        var p = (s ?? "").Split('|');
        float G(int i) => p.Length > i && float.TryParse(p[i], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : 0f;
        if (p.Length > 0 && p[0] == "reset")
        {
            lbTargetGoal = new Vector3(-0.5f, 0.9f, 0f); lbYawGoal = 90f; lbPitchGoal = 24f;
            float aspect = (float)Screen.width / Mathf.Max(1, Screen.height);
            lbDistGoal = aspect < 1f ? 15f : 11f; lbFocusKey = null;
            return;
        }
        lbFocusKey = null;
        lbYawGoal += G(0);
        lbPitchGoal = Mathf.Clamp(lbPitchGoal + G(1), 8f, 70f);
        float z = G(2); if (z > 0f) lbDistGoal = Mathf.Clamp(lbDistGoal * z, 3.2f, 20f);
        var rot = Quaternion.Euler(0f, lbYawGoal, 0f);
        lbTargetGoal += rot * new Vector3(-G(3), 0f, G(4)) * lbDistGoal * 0.0018f;
        lbTargetGoal.x = Mathf.Clamp(lbTargetGoal.x, LB_X0 - 3.5f, -LB_X0 + 1.5f);
        lbTargetGoal.z = Mathf.Clamp(lbTargetGoal.z, -2.2f, 2.2f);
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

    /// 기계 앞으로 카메라를 날려 보낸 뒤 "lobby_arrive"
    public void JsLobbyFocus(string key)
    {
        if (!lobbyMode || !lbCabs.TryGetValue(key ?? "", out var c)) return;
        lbFocusKey = key; lbFocusT = 0f;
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
        float xMin = LB_X0 - 4.5f, xMax = -LB_X0 + 2.2f, len = xMax - xMin, cx = (xMin + xMax) / 2f;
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
        string[] cols = { "#ec4899", "#22d3ee", "#a855f7", "#f59e0b" };
        for (int i = 0; i < 4; i++)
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
        var g = new GameObject("Cab:" + key) { layer = L_LOBBY };
        g.transform.SetParent(lobbyRoot, false);
        g.transform.position = new Vector3(x, 0, z);
        g.transform.rotation = Quaternion.Euler(0, row == 0 ? 180f : 0f, 0);   // 로컬 +z = 통로 쪽
        var cab = new LbCab { key = key, kind = kind, root = g.transform };
        cab.faceDir = g.transform.forward;
        cab.front = g.transform.position + cab.faceDir * 0.95f;

        var bc = g.AddComponent<BoxCollider>();
        bc.center = new Vector3(0, 1.35f, 0); bc.size = new Vector3(1.35f, 2.7f, 1.15f); bc.isTrigger = true;

        var t = g.transform;
        string hex = "#" + ColorUtility.ToHtmlStringRGB(accent);
        string dark = "#" + ColorUtility.ToHtmlStringRGB(Color.Lerp(accent, Color.black, 0.78f));
        var body = Std(dark, 0.35f, 0.45f);
        var trim = Std(hex, 0.2f, 0.4f, hex, 0.9f);
        var metal = Std("#cbd5e1", 0.9f, 0.25f);
        bool crane = kind != "medal" && kind != "capsule";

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
        root.position = new Vector3(LB_X0 - 4.0f, 0, Random.Range(-1.2f, 1.2f));   // 입구에서 등장
        var av = new LbAvatar { name = name, root = root, phase = Random.Range(0f, 10f), target = root.position, face = Quaternion.Euler(0, 90f, 0) };
        var body = new GameObject("Body").transform; body.SetParent(root, false);
        av.body = body;
        var col = Std(string.IsNullOrEmpty(colorHex) ? "#38bdf8" : colorHex, 0.05f, 0.55f);
        V(body, MeshGen.Cylinder(0.15f, 0.19f, 0.56f, 14), col, new Vector3(0, 0.46f, 0), name: "Torso");
        V(body, MeshGen.Sphere(0.16f, 16, 12), Std("#fde3c4", 0f, 0.7f), new Vector3(0, 0.9f, 0), name: "Head");
        V(body, MeshGen.Sphere(0.165f, 16, 8), col, new Vector3(0, 0.95f, -0.01f), scale: new Vector3(1f, 0.55f, 1f), name: "Hair");
        var eye = Std("#0f172a", 0f, 0.3f);
        V(body, MeshGen.Sphere(0.022f, 8, 6), eye, new Vector3(-0.055f, 0.91f, 0.145f), name: "Eye");
        V(body, MeshGen.Sphere(0.022f, 8, 6), eye, new Vector3(0.055f, 0.91f, 0.145f), name: "Eye");
        foreach (float s in new[] { -1f, 1f })
            V(body, MeshGen.Cylinder(0.05f, 0.05f, 0.18f, 8), Std("#1e293b", 0.1f, 0.6f), new Vector3(s * 0.08f, 0.09f, 0), name: "Leg");
        av.tagMat = UnlitMat("#0f172a", tagUrl);
        av.tag = V(root, MeshGen.PlaneDouble(0.78f, 0.2f), av.tagMat, new Vector3(0, 1.32f, 0), name: "Name Tag").transform;
        return av;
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
                av.target = cab.front + cab.faceDir * (0.55f * (Mathf.Min(n, 2) + 1)) + Vector3.right * (n > 2 ? 0.35f : 0f);
                av.face = Quaternion.LookRotation(-cab.faceDir);
                break;
            case "watch":
            {
                float side = (n % 2 == 0 ? 1f : -1f) * (0.62f + 0.18f * (n / 2));
                av.target = cab.front + cab.faceDir * 0.35f + Vector3.right * side;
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
    static Vector3 LbPlazaPoint() => new Vector3(Random.Range(LB_X0 - 0.6f, -LB_X0 - 1.5f), 0, Random.Range(-0.75f, 0.75f));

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
            c.hover = Mathf.MoveTowards(c.hover, c.key == lbHoverKey ? 1f : 0f, dt * 5f);
            string rc = c.status == "busy" ? "#fb923c" : c.status == "off" ? "#475569" : c.status == "empty" ? "#64748b" : "#34d399";
            float pulse = c.status == "busy" ? 1.2f + Mathf.Sin(tm * 6f) * 0.6f : 1.4f;
            if (c.ringMat)
            {
                var col = Hex(rc);
                c.ringMat.color = col;
                c.ringMat.SetColor("_EmissionColor", col * (pulse + c.hover * 1.5f));
            }
            if (c.root) c.root.localScale = Vector3.one * (1f + c.hover * 0.035f);
            if (c.marqueeMat && c.marqueeMat.HasProperty("_EmissionColor") && c.marqueeMat.GetTexture("_EmissionMap"))
                c.marqueeMat.SetColor("_EmissionColor", Color.white * (c.status == "off" ? 0.35f : 0.9f + c.hover * 0.5f + Mathf.Sin(tm * 2.2f + c.root.position.x) * 0.08f));
            if (c.spinner) c.spinner.localRotation = Quaternion.Euler(0, tm * 25f, 0);
        }


        // 아바타: 목표로 걸어가기 · 도착하면 바라보기 · 광장은 가끔 서성임
        var dead = new List<string>();
        foreach (var av in lbAvatars.Values)
        {
            if (!av.root) continue;
            var pos = av.root.position;
            var to = av.target - pos; to.y = 0;
            float d = to.magnitude;
            bool walking = d > 0.04f;
            if (walking)
            {
                float sp = 1.6f;
                pos += to.normalized * Mathf.Min(d, sp * dt);
                av.root.position = pos;
                av.root.rotation = Quaternion.Slerp(av.root.rotation, Quaternion.LookRotation(to.normalized), 1f - Mathf.Exp(-dt * 10f));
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
            if (av.tag && cam) av.tag.rotation = Quaternion.LookRotation(av.tag.position - cam.transform.position);
        }
        foreach (var n in dead) { if (lbAvatars.TryGetValue(n, out var a) && a.root) Destroy(a.root.gameObject); lbAvatars.Remove(n); }
    }
}

static class LobbyVecExt
{
    public static Vector3 WithY0(this Vector3 v) { v.y = 0; return v.sqrMagnitude < 1e-6f ? Vector3.forward : v; }
}
