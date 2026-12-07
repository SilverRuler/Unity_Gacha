using System.Collections.Generic;
using UnityEngine;
using static GachaConfig;

/// <summary>
/// "진짜 오락실 크레인" 연출 레이어 (게임 규칙/판정과 무관한 비주얼·카메라·조명·사운드 이벤트).
///  - 크롬 알루미늄 프레임 + 반사 자국이 보이는 아크릴 유리 + 백라이트 백보드 + 프린트 바닥 매트
///  - 기둥/백보드 LED 스트립: 대기(무지개 흐름) / 조준(시안 맥동) / 자동 진행(앰버 체이스) / 당첨(골드 섬광)
///  - UFO 돔 헤드(LED 링), 크롬 로드 + 고무 팁 집게, 꼬인 강철 케이블, 브릿지 봉 지지대
///  - 실시간 반사 프로브(크롬/유리), 카메라 미세 호흡 + 충격 흔들림
/// 모든 좌표는 Three(오른손) 좌표 — stageVis/dynVis 등 Mirror 노드 아래에서 생성.
/// </summary>
public partial class CraneGame
{
    struct LedSeg { public Renderer r; public float u; }

    readonly List<LedSeg> leds = new List<LedSeg>();
    MaterialPropertyBlock ledMpb;
    Material ledMat;
    Light ledLightL, ledLightR, chuteFlash;
    float winFlashUntil, chuteFlashAmp;
    Material domeLedMat;
    string backboardUrl, floorUrl;
    Vector3 camBasePos; Quaternion camBaseRot; bool camBaseInit;
    float shakeAmp;
    ReflectionProbe probe; int probeFrames = -1;
    static Texture2D streakTex;

    // ---- 재질 ----
    Material Chrome() => Std("#e5e7eb", 0.95f, 0.12f);
    Material DarkMetal() => Std("#1f2937", 0.75f, 0.35f);

    Material backboardMat, floorMatMat;
    float backboardI = 1.35f, floorI = 0.55f;

    /// JS 가 blob URL 로 그린 백보드/바닥 매트 (data URL 은 System.Uri 길이 제한에 걸림)
    public void JsSetCabinetArt(string json)
    {
        var o = Newtonsoft.Json.Linq.JObject.Parse(json);
        backboardUrl = (string)o["backboard"]; floorUrl = (string)o["floorMat"];
        ApplyBacklitTex(backboardMat, backboardUrl, backboardI);
        ApplyBacklitTex(floorMatMat, floorUrl, floorI);
    }

    void ApplyBacklitTex(Material m, string url, float intensity)
    {
        if (!m || string.IsNullOrEmpty(url)) return;
        LoadTex(url, t =>
        {
            if (!m) return;
            m.mainTexture = t; m.color = new Color(0.35f, 0.35f, 0.35f);
            m.SetTexture("_EmissionMap", t); m.SetColor("_EmissionColor", Color.white * intensity);
        });
    }

    Material Backlit(string url, string fallbackHex, float intensity)
    {
        var m = new Material(matNeon) { color = Hex(fallbackHex) * 0.25f };
        m.SetFloat("_Glossiness", 0.55f);
        m.SetFloat("_Metallic", 0f);
        m.SetColor("_EmissionColor", Hex(fallbackHex) * 0.4f);
        ApplyBacklitTex(m, url, intensity);
        return m;
    }

    /// 아크릴 유리: 거의 투명 + 사선 반사 자국/먼지
    Material StreakGlass(float alpha)
    {
        if (!streakTex)
        {
            const int N = 256;
            streakTex = new Texture2D(N, N, TextureFormat.RGBA32, true) { wrapMode = TextureWrapMode.Repeat, name = "glass streak" };
            var px = new Color32[N * N];
            var rnd = new System.Random(7);
            for (int y = 0; y < N; y++)
                for (int x = 0; x < N; x++)
                {
                    float u = (float)x / N, v = (float)y / N;
                    float d = u * 0.85f + v * 0.55f;
                    float b1 = Mathf.Repeat(d * 1.15f, 1f) - 0.5f, b2 = Mathf.Repeat(d * 2.3f + 0.37f, 1f) - 0.5f;
                    float a = 0.02f + 0.06f * Mathf.Exp(-b1 * b1 / 0.0035f) + 0.03f * Mathf.Exp(-b2 * b2 / 0.0012f);
                    if (rnd.NextDouble() < 0.004) a += 0.25f;      // 먼지/지문 점
                    px[y * N + x] = new Color32(255, 255, 255, (byte)Mathf.Clamp(a * 255f, 0, 255));
                }
            streakTex.SetPixels32(px);
            streakTex.Apply(true);
        }
        var m = new Material(matGlass) { color = new Color(0.9f, 0.97f, 1f, alpha), mainTexture = streakTex };
        m.SetFloat("_Glossiness", 0.82f);
        m.SetFloat("_Metallic", 0f);
        return m;
    }

    // ---- 캐비닛 ----
    void BuildRealCabinet()
    {
        ledMpb ??= new MaterialPropertyBlock();
        leds.Clear();
        ledMat = new Material(matNeon) { color = Color.white };
        ledMat.SetColor("_EmissionColor", Color.white);

        var chrome = Chrome();
        var dark = DarkMetal();
        var body = Std(IsPusher ? "#7c2d12" : IsPlush ? "#831843" : "#0f3d5e", 0.35f, 0.4f);

        // 바닥 매트 (프린트)
        float backZ = FourProng ? -2.02f : -2.24f, frontZ = FourProng ? 2.04f : 2.24f;
        float px0 = CABINET_HALF_X + 0.12f;
        var floor = floorMatMat = Backlit(floorUrl, "#111827", floorI);
        V(stageVis, MeshGen.BoxSingle(px0 * 2f, 0.12f, frontZ - backZ), floor, new Vector3(0, -1.51f, (frontZ + backZ) / 2), name: "Floor Mat");
        // 하부 캐비닛 몸체
        V(stageVis, MeshGen.BoxSingle(px0 * 2f + 0.3f, 1.7f, frontZ - backZ + 0.3f), body, new Vector3(0, -2.42f, (frontZ + backZ) / 2), name: "Lower Cabinet");
        V(stageVis, MeshGen.BoxSingle(px0 * 2f + 0.34f, 0.06f, frontZ - backZ + 0.34f), chrome, new Vector3(0, -1.57f, (frontZ + backZ) / 2), name: "Deck Trim");

        // 백보드 (백라이트 인쇄 패널) + 뒤판
        V(stageVis, MeshGen.Plane(px0 * 2f - 0.1f, 4.6f), backboardMat = Backlit(backboardUrl, "#1e1b4b", backboardI), new Vector3(0, 0.75f, backZ + 0.02f), name: "Backboard");
        V(stageVis, MeshGen.BoxSingle(px0 * 2f + 0.2f, 5.7f, 0.08f), body, new Vector3(0, 1.2f, backZ - 0.06f), name: "Back Panel");

        // 아크릴 유리 (측면 2 + 정면 1)
        var glass = StreakGlass(0.55f);
        foreach (var sx in new[] { -px0 + 0.04f, px0 - 0.04f })
            V(stageVis, MeshGen.PlaneDouble(frontZ - backZ, 4.7f), glass, new Vector3(sx, 0.75f, (frontZ + backZ) / 2), ThreeEuler(0, Mathf.PI / 2, 0), name: "Side Glass");
        V(stageVis, MeshGen.PlaneDouble(px0 * 2f, 4.7f), StreakGlass(0.45f), new Vector3(0, 0.75f, frontZ), name: "Front Glass");

        // 크롬 사각 기둥 + 상단 프레임 링 (천장은 없음 → 항공뷰 확보)
        foreach (var (px, pz) in new[] { (-px0, backZ), (px0, backZ), (-px0, frontZ), (px0, frontZ) })
        {
            V(stageVis, MeshGen.BoxSingle(0.12f, 5.75f, 0.12f), chrome, new Vector3(px, 1.15f, pz), name: "Pillar");
            // 기둥 안쪽 면 LED
            float ix = px - Mathf.Sign(px) * 0.065f;
            AddLedStrip(new Vector3(ix, -1.45f, pz), new Vector3(ix, 3.75f, pz), 24, pz > 0 ? 0f : 0.5f, new Vector3(0.012f, 0.16f, 0.05f));
        }
        // 상단 사각 프레임은 제거 (45° 까치발 시야를 가림 — 사용자 요청)

        // 백보드 상/하단 LED + 실내 상단 LED 조명 바
        AddLedStrip(new Vector3(-px0 + 0.15f, 3.08f, backZ + 0.05f), new Vector3(px0 - 0.15f, 3.08f, backZ + 0.05f), 28, 0.25f, new Vector3(0.1f, 0.03f, 0.03f));
        AddLedStrip(new Vector3(-px0 + 0.15f, -1.38f, backZ + 0.05f), new Vector3(px0 - 0.15f, -1.38f, backZ + 0.05f), 28, 0.75f, new Vector3(0.1f, 0.03f, 0.03f));
        V(stageVis, MeshGen.BoxSingle(3.4f, 0.05f, 0.16f), Std("#ffffff", 0f, 0.3f, "#fff7ed", 2.2f), new Vector3(0, 3.6f, backZ + 0.12f), name: "Top LED Light");

        // 레일 + 갠트리 (크롬 빔, 모터 트롤리)
        foreach (var rx in new[] { -px0 + 0.06f, px0 - 0.06f })
        {
            V(stageVis, MeshGen.BoxSingle(0.08f, 0.1f, frontZ - backZ), chrome, new Vector3(rx, 3.82f, (frontZ + backZ) / 2), name: "Rail");
            V(stageVis, MeshGen.BoxSingle(0.03f, 0.04f, frontZ - backZ), dark, new Vector3(rx, 3.74f, (frontZ + backZ) / 2), name: "Belt");
        }
        var beam = V(dynVis, MeshGen.BoxSingle(px0 * 2f - 0.12f, 0.09f, 0.12f), chrome, new Vector3(0, 3.82f, homeZ), name: "Gantry Beam");
        gantryBeam = beam.transform;
        foreach (var ex in new[] { -px0 + 0.06f, px0 - 0.06f })
            V(beam.transform, MeshGen.BoxSingle(0.16f, 0.16f, 0.22f), dark, new Vector3(ex, 0, 0), name: "Beam Carriage");
        var trol = V(dynVis, MeshGen.BoxSingle(0.26f, 0.14f, 0.24f), dark, new Vector3(homeX, 3.82f, homeZ), name: "Trolley");
        trolley = trol.transform;
        V(trol.transform, MeshGen.Cylinder(0.07f, 0.07f, 0.16f, 16), chrome, new Vector3(0, 0.1f, 0), ThreeEuler(0, 0, Mathf.PI / 2), name: "Winch Drum");
        V(trol.transform, MeshGen.BoxSingle(0.1f, 0.05f, 0.02f), Std("#22c55e", 0f, 0.3f, "#22c55e", 2f), new Vector3(0.06f, 0.02f, 0.125f), name: "Status LED");

        // 조명: 기둥 LED 색을 실내에 번지게 하는 포인트 라이트 2개 + 당첨 시 배출구 섬광
        ledLightL = AddPointLight(R(-1.6f, 1.6f, frontZ - 0.25f), 1.2f, 4.5f);
        ledLightR = AddPointLight(R(1.6f, 1.6f, frontZ - 0.25f), 1.2f, 4.5f);
        chuteFlash = AddPointLight(R(IsFigureChuteX(), -1.1f, IsFigureChuteZ()), 0f, 4f);
        chuteFlash.color = Hex("#fde68a");

        // 실시간 반사 프로브 (크롬·유리 반사)
        var pg = new GameObject("Reflection Probe");
        pg.transform.SetParent(stageRoot, false);
        pg.transform.position = new Vector3(0, 1.2f, 0);
        probe = pg.AddComponent<ReflectionProbe>();
        probe.mode = UnityEngine.Rendering.ReflectionProbeMode.Realtime;
        probe.refreshMode = UnityEngine.Rendering.ReflectionProbeRefreshMode.ViaScripting;
        probe.timeSlicingMode = UnityEngine.Rendering.ReflectionProbeTimeSlicingMode.NoTimeSlicing;
        probe.size = new Vector3(5f, 7f, 6f);
        probe.resolution = 128;
        probe.clearFlags = UnityEngine.Rendering.ReflectionProbeClearFlags.SolidColor;
        probe.backgroundColor = Hex("#0b1220");
        probeFrames = 3;
    }

    float IsFigureChuteX() => IsPusher ? PUSHER_CHUTE_CENTER_X : CutMode ? 0f : IsPlush ? PlushChuteHomeX : 0f;
    float IsFigureChuteZ() => IsPusher ? PUSHER_CHUTE_CENTER_Z : CutMode ? cutRz : IsPlush ? PlushChuteHomeZ : 0f;

    Light AddPointLight(Vector3 posU, float intensity, float range)
    {
        var l = new GameObject("LED Light").AddComponent<Light>();
        l.transform.SetParent(stageRoot, false);
        l.type = LightType.Point; l.intensity = intensity; l.range = range; l.color = Color.white;
        l.transform.position = posU;
        return l;
    }

    void AddLedStrip(Vector3 a, Vector3 b, int n, float uStart, Vector3 segSize)
    {
        for (int i = 0; i < n; i++)
        {
            float t = (i + 0.5f) / n;
            var g = V(stageVis, MeshGen.BoxSingle(segSize.x, segSize.y, segSize.z), ledMat, Vector3.Lerp(a, b, t), name: "LED");
            var r = g.GetComponent<Renderer>();
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            leds.Add(new LedSeg { r = r, u = uStart + t * 0.5f });
        }
    }

    /// 브릿지 봉 지지대 (바닥 레일 + 기둥 + 클램프)
    void BuildBarSupports()
    {
        var dark = DarkMetal();
        var chrome = Chrome();
        foreach (var sx in new[] { -1.66f, 1.66f })
        {
            V(stageVis, MeshGen.BoxSingle(0.1f, 0.06f, 2.5f), dark, new Vector3(sx, -1.52f, 0), name: "Stand Rail");
            foreach (var (y, z, sign, red) in new[] { (BAR_Y, -redBarHalfZ, -1, true), (BAR_Y, redBarHalfZ, 1, true), (outerBarY, -outerBarHalfZ, -1, false), (outerBarY, outerBarHalfZ, 1, false) })
            {
                float h = y + 1.52f;
                var post = V(stageVis, MeshGen.Cylinder(0.032f, 0.032f, h, 12), chrome, new Vector3(sx, -1.52f + h / 2, z), name: "Bar Post");
                var clamp = V(stageVis, MeshGen.BoxSingle(0.14f, 0.2f, 0.22f), dark, new Vector3(sx, y, z), name: "Bar Clamp");
                if (red) { redBarParts.Add((post.transform, sign, false)); redBarParts.Add((clamp.transform, sign, false)); }
            }
        }
    }

    // ---- 크레인 헤드 / 집게 ----
    void BuildRealHead(Transform vis)
    {
        var chrome = Chrome();
        domeLedMat = new Material(matNeon) { color = Color.white };
        domeLedMat.SetColor("_EmissionColor", Hex("#22d3ee") * 2f);
        if (FourProng)
        {
            var accent = IsPusher ? "#f59e0b" : "#ec4899";
            V(vis, MeshGen.Cylinder(0.24f, 0.28f, 0.30f, 28), Std("#cbd5e1", 0.85f, 0.28f), new Vector3(0, 0.12f, 0), name: "Motor Housing");
            foreach (var y in new[] { 0.05f, 0.12f, 0.19f })
                V(vis, MeshGen.Torus(0.262f, 0.01f, 8, 32), DarkMetal(), new Vector3(0, y, 0), ThreeEuler(Mathf.PI / 2, 0, 0), name: "Vent");
            V(vis, MeshGen.Cylinder(0.17f, 0.24f, 0.09f, 28), Std(accent, 0.4f, 0.3f, accent, 0.35f), new Vector3(0, 0.31f, 0), name: "Cap");
            V(vis, MeshGen.Torus(0.29f, 0.022f, 10, 40), domeLedMat, new Vector3(0, -0.03f, 0), ThreeEuler(Mathf.PI / 2, 0, 0), name: "LED Ring");
            V(vis, MeshGen.Cylinder(0.21f, 0.16f, 0.06f, 24), DarkMetal(), new Vector3(0, -0.07f, 0), name: "Hub");
            V(vis, MeshGen.BoxSingle(0.1f, 0.08f, 0.1f), chrome, new Vector3(0, 0.4f, 0), name: "Hook");
        }
        else
        {
            V(vis, MeshGen.Cylinder(0.33f, 0.41f, 0.15f, 36), chrome, new Vector3(0, 0.0f, 0), name: "UFO Body");
            V(vis, MeshGen.Torus(0.41f, 0.032f, 10, 48), domeLedMat, new Vector3(0, -0.07f, 0), ThreeEuler(Mathf.PI / 2, 0, 0), name: "LED Ring");
            V(vis, MeshGen.Sphere(0.30f, 28, 16), Trans("#a5f3fc", 0.22f), new Vector3(0, 0.07f, 0), scale: new Vector3(1f, 0.62f, 1f), name: "Clear Dome");
            V(vis, MeshGen.Cylinder(0.075f, 0.1f, 0.2f, 16), Std("#fef9c3", 0f, 0.3f, "#facc15", 1.3f), new Vector3(0, 0.13f, 0), name: "Core Light");
            V(vis, MeshGen.Cylinder(0.27f, 0.27f, 0.03f, 28), DarkMetal(), new Vector3(0, -0.095f, 0), name: "Bottom Plate");
            V(vis, MeshGen.BoxSingle(0.12f, 0.08f, 0.12f), chrome, new Vector3(0, 0.3f, 0), name: "Hook");
        }
    }

    void BuildArmVisual(Transform vis, int side, bool zAxis)
    {
        var chrome = Chrome();
        var rubber = Std("#27272a", 0f, 0.9f);
        V(vis, MeshGen.BoxSingle(zAxis ? 0.09f : 0.06f, 0.07f, zAxis ? 0.06f : 0.09f), DarkMetal(), new Vector3(0, 0.01f, 0), name: "Hinge Bracket");
        V(vis, MeshGen.Cylinder(0.022f, 0.022f, 0.13f, 12), chrome, Vector3.zero, zAxis ? ThreeEuler(0, 0, Mathf.PI / 2) : ThreeEuler(Mathf.PI / 2, 0, 0), name: "Pin");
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
            if (seg.isTip)
            {
                V(vis, MeshGen.BoxSingle(size.x, size.y * 1.15f, size.z), rubber, cR, qR, name: "Rubber Tip");
                V(vis, MeshGen.BoxSingle(size.x * 0.92f, size.y * 0.35f, size.z * 0.92f), chrome, cR + qR * new Vector3(0, size.y * 0.7f, 0), qR, name: "Tip Plate");
            }
            else
            {
                float r = Mathf.Min(size.x, size.z) * 0.45f;
                V(vis, MeshGen.Cylinder(r, r, size.y, 14), chrome, cR, qR, name: "Rod");
                V(vis, MeshGen.Sphere(r * 1.35f, 12, 8), chrome, cR + qR * new Vector3(0, size.y / 2, 0), name: "Knuckle");
                V(vis, MeshGen.Sphere(r * 1.35f, 12, 8), chrome, cR - qR * new Vector3(0, size.y / 2, 0), name: "Knuckle");
            }
        }
    }

    // ---- 프레임별 연출 ----
    public void Shake(float amp) { shakeAmp = Mathf.Max(shakeAmp, amp); }

    void OnPrizeWon()
    {
        winFlashUntil = Time.time + 3.2f;
        chuteFlashAmp = 6f;
        Shake(0.55f);
    }

    void UpdateDressing()
    {
        if (probe && probeFrames >= 0 && --probeFrames < 0) probe.RenderProbe();
        if (ledMpb == null || leds.Count == 0) return;
        float t = Time.time;
        bool win = t < winFlashUntil;
        string ph = spectating && spectateFrame != null ? ((string)spectateFrame["phase"] ?? "") : phase;
        bool auto = AutoPhases.Contains(ph), aim = AimPhases.Contains(ph);
        Color avg = Color.black;
        foreach (var l in leds)
        {
            Color c;
            if (win)
            {
                bool on = Mathf.Repeat(t * 9f + l.u * 4f, 1f) < 0.5f;
                c = on ? Color.HSVToRGB(Mathf.Repeat(0.12f + l.u * 0.3f + t * 0.5f, 1f), 0.6f, 1f) * 3f : Color.white * 0.4f;
            }
            else if (auto)
            {
                bool head = Mathf.Repeat(l.u * 6f - t * 2.2f, 1f) < 0.22f;
                c = new Color(1f, 0.5f, 0.08f) * (head ? 2.6f : 0.5f);
            }
            else if (aim)
                c = new Color(0.15f, 0.85f, 1f) * (1.3f + 0.6f * Mathf.Sin(t * 4f + l.u * 6f));
            else
                c = Color.HSVToRGB(Mathf.Repeat(l.u * 1.4f - t * 0.18f, 1f), 0.85f, 1f) * 1.7f;
            ledMpb.SetColor("_EmissionColor", c);
            ledMpb.SetColor("_Color", c * 0.25f);
            l.r.SetPropertyBlock(ledMpb);
            avg += c;
        }
        avg /= leds.Count;
        float lum = Mathf.Max(avg.r, Mathf.Max(avg.g, avg.b));
        var lc = lum > 0.001f ? avg / lum : Color.white;
        foreach (var l in new[] { ledLightL, ledLightR }) if (l) { l.color = lc; l.intensity = 0.6f + Mathf.Min(1.6f, lum) * 0.5f; }
        if (domeLedMat) domeLedMat.SetColor("_EmissionColor", lc * (win ? 3.5f : auto ? 2.6f : 1.8f));
        chuteFlashAmp = Mathf.MoveTowards(chuteFlashAmp, 0f, Time.deltaTime * 2.2f);
        if (chuteFlash) chuteFlash.intensity = chuteFlashAmp * (0.6f + 0.4f * Mathf.Sin(t * 30f));
    }

    /// 카메라 기본 자세(원본 프리셋) 위에 사람이 서서 보는 듯한 미세 호흡 + 충격 흔들림을 얹는다
    void ApplyCameraFeel(Vector3 pos, Quaternion rot, float fov, bool snap)
    {
        ApplyWinPunch(ref pos, ref rot, ref fov);
        float k = snap || !camBaseInit ? 1f : Mathf.Min(1f, Time.unscaledDeltaTime * 8.5f);
        camBaseInit = true;
        camBasePos = Vector3.Lerp(camBasePos, pos, k);
        camBaseRot = Quaternion.Slerp(camBaseRot, rot, k);
        cam.fieldOfView = Mathf.Lerp(cam.fieldOfView, fov, k);
        float t = Time.unscaledTime;
        var breath = camView == "top" ? Vector3.zero : new Vector3(Mathf.Sin(t * 0.53f) * 0.012f, Mathf.Sin(t * 0.81f + 1.3f) * 0.009f, 0f);
        shakeAmp *= Mathf.Exp(-5.5f * Time.unscaledDeltaTime);
        var shake = new Vector3(Mathf.PerlinNoise(t * 23f, 0.3f) - 0.5f, Mathf.PerlinNoise(0.7f, t * 23f) - 0.5f, 0f) * shakeAmp * 0.07f;
        cam.transform.position = camBasePos + camBaseRot * (breath + shake);
        cam.transform.rotation = camBaseRot * Quaternion.Euler(shake.y * 14f, shake.x * 14f, shake.x * 6f);
    }
}
