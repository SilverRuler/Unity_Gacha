using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;
using static GachaConfig;

/// 당첨 연출 + 레어 상품(황금/무지개) 표시.
/// - 레어 상품: 상품을 따라다니는 점광원 + 주위를 도는 반짝이
/// - 당첨: 슬로모션(본인 플레이 때만) + 배출구 쪽 카메라 줌인 + 색종이 폭발 + (레어) 빛기둥
/// ParticleSystem/전용 셰이더 없이 기존 Neon 재질과 메시만 써서 WebGL 빌드에서 셰이더 누락 걱정이 없다.
public partial class CraneGame
{
    // ---------------- 레어 상품 표시 ----------------
    class RareGlow
    {
        public Prize p; public string rarity; public Light light;
        public Transform[] sparks; public Material[] sparkMats; public float radius;
        public Material frameMat;
    }
    readonly List<RareGlow> rareGlows = new List<RareGlow>();
    Transform fxRoot;

    static readonly Color GoldA = new Color(1f, 0.70f, 0.08f), GoldB = new Color(1f, 0.86f, 0.30f);

    Transform FxRoot()
    {
        var host = medalMode && medalRoot ? medalRoot : stageRoot;
        if (!fxRoot) { fxRoot = new GameObject("Win FX").transform; fxRoot.SetParent(host, false); }
        else if (fxRoot.parent != host) fxRoot.SetParent(host, false);
        return fxRoot;
    }

    Material GlowMat(Color c, float em)
    {
        var m = new Material(matNeon) { color = c };
        m.SetColor("_EmissionColor", c * em);
        return m;
    }

    void AttachRareGlow(Prize p, string rarity)
    {
        if (rarity != "gold" && rarity != "rainbow") return;
        var root = FxRoot();
        var g = new RareGlow { p = p, rarity = rarity };

        // 상품 로컬 외곽(콜라이더 기준) → 모서리를 따라 빛나는 테두리 (상품과 함께 회전)
        Vector3 mn = Vector3.one * 1e9f, mx = Vector3.one * -1e9f;
        foreach (var bc in p.rb.GetComponents<BoxCollider>())
        {
            mn = Vector3.Min(mn, bc.center - bc.size * 0.5f);
            mx = Vector3.Max(mx, bc.center + bc.size * 0.5f);
        }
        foreach (var sc in p.rb.GetComponents<SphereCollider>())
        {
            mn = Vector3.Min(mn, sc.center - Vector3.one * sc.radius);
            mx = Vector3.Max(mx, sc.center + Vector3.one * sc.radius);
        }
        if (mn.x > mx.x)
        {
            float r0 = PUSHER_CAPSULE_RADIUS, h0 = PUSHER_CAPSULE_HEIGHT;
            mn = new Vector3(-r0, -h0 * 0.5f, -r0); mx = new Vector3(r0, h0 * 0.5f, r0);
        }
        bool compactRare = p.kind == Kind.Pusher || p.kind == Kind.Capsule;
        float pad = compactRare ? 0.02f : 0.035f;
        mn -= Vector3.one * pad; mx += Vector3.one * pad;
        var size = mx - mn; var ctr = (mn + mx) * 0.5f;
        g.frameMat = GlowMat(rarity == "gold" ? GoldA : Color.HSVToRGB(0f, 0.8f, 1f), 2.4f);
        float th = compactRare ? 0.02f : p.kind == Kind.Plush ? 0.032f : 0.042f;
        var frame = new GameObject("Rare Frame").transform;
        frame.SetParent(p.rb.transform, false);
        frame.localPosition = ctr;
        for (int ax = 0; ax < 3; ax++)
            for (int a = -1; a <= 1; a += 2)
                for (int b = -1; b <= 1; b += 2)
                {
                    Vector3 sz, pos;
                    if (ax == 0) { sz = new Vector3(size.x + th, th, th); pos = new Vector3(0, a * size.y * 0.5f, b * size.z * 0.5f); }
                    else if (ax == 1) { sz = new Vector3(th, size.y + th, th); pos = new Vector3(a * size.x * 0.5f, 0, b * size.z * 0.5f); }
                    else { sz = new Vector3(th, th, size.z + th); pos = new Vector3(a * size.x * 0.5f, b * size.y * 0.5f, 0); }
                    V(frame, MeshGen.BoxSingle(1f, 1f, 1f), g.frameMat, pos, scale: sz, name: "Rare Edge");
                }
        g.radius = Mathf.Clamp(new Vector2(size.x, size.z).magnitude * 0.5f + 0.1f, 0.2f, 0.95f);
        var l = new GameObject("Rare Light").AddComponent<Light>();
        l.transform.SetParent(root, false);
        l.type = LightType.Point; l.range = g.radius * 4.5f + 0.8f; l.intensity = 2f;
        l.color = rarity == "gold" ? GoldA : Color.white;
        g.light = l;
        int n = rarity == "rainbow" ? 10 : 8;
        g.sparks = new Transform[n]; g.sparkMats = new Material[n];
        for (int i = 0; i < n; i++)
        {
            var m = GlowMat(rarity == "gold" ? (i % 2 == 0 ? GoldA : GoldB) : Color.HSVToRGB(i / (float)n, 0.8f, 1f), 3.2f);
            float s = (p.kind == Kind.Pusher || p.kind == Kind.Capsule) ? 0.035f : 0.06f;
            var t = V(root, MeshGen.BoxSingle(s, s, s), m, Vector3.zero, name: "Rare Spark").transform;
            g.sparks[i] = t; g.sparkMats[i] = m;
        }
        rareGlows.Add(g);
    }

    void UpdateRareGlows()
    {
        float t = Time.unscaledTime;
        for (int gi = rareGlows.Count - 1; gi >= 0; gi--)
        {
            var g = rareGlows[gi];
            if (g.p == null || !g.p.rb || (!prizes.ContainsKey(g.p.id) && !medalPrizes.ContainsKey(g.p.id)))
            {
                if (g.light) Destroy(g.light.gameObject);
                foreach (var s in g.sparks) if (s) Destroy(s.gameObject);
                rareGlows.RemoveAt(gi);
                continue;
            }
            var c = g.p.rb.transform.position;
            bool rb = g.rarity == "rainbow";
            if (g.light)
            {
                g.light.transform.position = c + Vector3.up * 0.15f;
                g.light.intensity = (rb ? 2.6f : 2.0f) + Mathf.Sin(t * 4.2f) * 0.8f;
                if (rb) g.light.color = Color.HSVToRGB(Mathf.Repeat(t * 0.35f, 1f), 0.75f, 1f);
            }
            if (g.frameMat)
            {
                float pulse = 1.1f + 0.9f * (0.5f + 0.5f * Mathf.Sin(t * 5f));
                var fc = rb ? Color.HSVToRGB(Mathf.Repeat(t * 0.3f, 1f), 0.85f, 1f) : Color.Lerp(GoldA, GoldB, 0.5f + 0.5f * Mathf.Sin(t * 3f));
                g.frameMat.color = fc; g.frameMat.SetColor("_EmissionColor", fc * pulse);
            }
            int n = g.sparks.Length;
            for (int i = 0; i < n; i++)
            {
                if (!g.sparks[i]) continue;
                float a = t * (rb ? 1.9f : 1.5f) + i * Mathf.PI * 2f / n;
                float bob = Mathf.Sin(t * 3.1f + i * 1.7f) * 0.09f;
                float tilt = (i % 2 == 0 ? 1f : -1f) * 0.12f;
                g.sparks[i].position = c + new Vector3(Mathf.Cos(a) * g.radius, 0.08f + bob + Mathf.Sin(a) * tilt, Mathf.Sin(a) * g.radius);
                g.sparks[i].rotation = Quaternion.Euler(t * 140f + i * 30f, t * 90f, 0f);
                float tw = 0.65f + 0.35f * Mathf.Sin(t * 9f + i * 2.3f);
                g.sparks[i].localScale = Vector3.one * tw;
                if (rb)
                {
                    var col = Color.HSVToRGB(Mathf.Repeat(t * 0.4f + i / (float)n, 1f), 0.8f, 1f);
                    g.sparkMats[i].color = col; g.sparkMats[i].SetColor("_EmissionColor", col * 3.4f);
                }
            }
        }
    }

    // ---------------- 당첨 연출 ----------------
    class FxBit { public Transform t; public Vector3 v, spin; public float life, max; public Material m; public bool rainbow; }
    readonly List<FxBit> fxBits = new List<FxBit>();
    Material[] confettiMats;
    float tuneTimeScale = 1f, slowMoEndReal = -1f, slowMoFactor = 1f;
    float camPunch, camPunchTarget; Vector3 camPunchPos;
    Transform winBeam; Material winBeamMat; float winBeamStart = -1f, winBeamDur; string winBeamRarity;

    Vector3 ChuteFxPosU() => fxOriginOverride ?? R(new Vector3(IsFigureChuteX(), IsPusher ? 0.75f : IsPlush ? 0.6f : 0.35f, IsFigureChuteZ()));

    /// 당첨 연출 실행. localPlay=true 면 본인 플레이(슬로모션 포함), false 면 관전 화면.
    void PlayWinFx(string rarity, bool localPlay)
    {
        bool gold = rarity == "gold", rainbow = rarity == "rainbow";
        var origin = ChuteFxPosU();

        // 1) 슬로모션 (물리까지 느려지므로 본인 플레이 화면에서만)
        if (localPlay)
        {
            slowMoFactor = rainbow ? 0.22f : gold ? 0.28f : 0.38f;
            slowMoEndReal = Time.unscaledTime + (rainbow ? 1.8f : gold ? 1.4f : 0.9f);
            Time.timeScale = tuneTimeScale * slowMoFactor;
        }

        // 2) 카메라 줌인 (배출구 쪽으로 살짝 다가감)
        camPunchPos = origin;
        camPunchTarget = rainbow ? 1f : gold ? 0.85f : 0.6f;

        // 3) 색종이
        if (confettiMats == null)
        {
            var hexes = new[] { "#f43f5e", "#f59e0b", "#facc15", "#34d399", "#38bdf8", "#a78bfa", "#f472b6", "#ffffff" };
            confettiMats = new Material[hexes.Length];
            for (int i = 0; i < hexes.Length; i++) confettiMats[i] = GlowMat(Hex(hexes[i]), 1.4f);
        }
        int count = rainbow ? 150 : gold ? 110 : 70;
        var root = FxRoot();
        for (int i = 0; i < count; i++)
        {
            Material m = gold && i % 3 != 0 ? GlowMat(i % 2 == 0 ? GoldA : GoldB, 2.2f) : confettiMats[i % confettiMats.Length];
            float w = Random.Range(0.06f, 0.1f), h = Random.Range(0.035f, 0.06f);
            var t = V(root, MeshGen.PlaneDouble(w, h), m, Vector3.zero, name: "Confetti").transform;
            t.position = origin + Random.insideUnitSphere * 0.12f;
            t.rotation = Random.rotation;
            var dir = new Vector3(Random.Range(-1f, 1f), Random.Range(2.2f, 3.6f), Random.Range(-1f, 1f)).normalized;
            float speed = Random.Range(3.2f, rainbow ? 6.4f : 5.4f);
            fxBits.Add(new FxBit
            {
                t = t, v = dir * speed, spin = Random.insideUnitSphere * 720f,
                life = 0f, max = Random.Range(1.8f, 2.8f), m = gold && i % 3 != 0 ? m : null, rainbow = rainbow && i % 2 == 0,
            });
        }

        // 4) 레어: 배출구에서 하늘로 솟는 빛기둥
        if (gold || rainbow)
        {
            if (!winBeam)
            {
                winBeamMat = GlowMat(GoldA, 3f);
                winBeam = V(root, MeshGen.Cylinder(1f, 1f, 1f, 24), winBeamMat, Vector3.zero, name: "Win Beam").transform;
            }
            winBeam.gameObject.SetActive(true);
            winBeamRarity = rarity;
            winBeamStart = Time.unscaledTime; winBeamDur = rainbow ? 3.6f : 2.8f;
        }

        // 5) 조명·흔들림·소리
        winFlashUntil = Time.time + (rainbow ? 4.5f : gold ? 3.8f : 3.2f);
        chuteFlashAmp = rainbow ? 9f : gold ? 7.5f : 6f;
        Shake(rainbow ? 0.9f : gold ? 0.7f : 0.55f);
        float[] notes = rainbow ? new[] { 523f, 659f, 784f, 1047f, 1319f } : gold ? new[] { 659f, 784f, 1047f } : new[] { 784f, 1047f };
        for (int i = 0; i < notes.Length; i++) pendingTones.Add((Time.unscaledTime + i * 0.09f, notes[i]));
    }

    readonly List<(float at, float freq)> pendingTones = new List<(float, float)>();

    /// React → Unity: 관전 화면에서 당첨 연출만 재생
    public void JsWinFx(string rarity) { PlayWinFx(rarity ?? "", false); }

    void UpdateWinFx()
    {
        float now = Time.unscaledTime, udt = Time.unscaledDeltaTime, dt = Time.deltaTime;

        // 슬로모션 해제 (0.35초에 걸쳐 원래 속도로)
        if (slowMoEndReal > 0f)
        {
            if (now >= slowMoEndReal)
            {
                float k = Mathf.Clamp01((now - slowMoEndReal) / 0.35f);
                Time.timeScale = tuneTimeScale * Mathf.Lerp(slowMoFactor, 1f, k);
                if (k >= 1f) { slowMoEndReal = -1f; Time.timeScale = tuneTimeScale; }
            }
        }

        // 카메라 줌인 (빠르게 다가갔다가 천천히 복귀)
        if (camPunchTarget > 0f)
        {
            camPunch = Mathf.MoveTowards(camPunch, camPunchTarget, udt * 4f);
            if (camPunch >= camPunchTarget - 0.001f) camPunchTarget = 0f;
        }
        else camPunch = Mathf.MoveTowards(camPunch, 0f, udt * 0.55f);

        // 색종이 (중력 + 공기저항 + 회전, 끝에 작아지며 사라짐)
        for (int i = fxBits.Count - 1; i >= 0; i--)
        {
            var b = fxBits[i];
            b.life += dt;
            if (!b.t || b.life >= b.max)
            {
                if (b.t) Destroy(b.t.gameObject);
                if (b.m) Destroy(b.m);
                fxBits.RemoveAt(i);
                continue;
            }
            b.v += Vector3.down * 5.5f * dt;
            b.v *= Mathf.Exp(-1.6f * dt);
            b.t.position += b.v * dt;
            b.t.rotation *= Quaternion.Euler(b.spin * dt);
            float fade = Mathf.Clamp01((b.max - b.life) / 0.45f);
            b.t.localScale = Vector3.one * fade;
            if (b.rainbow && b.t.TryGetComponent<MeshRenderer>(out var mr))
            {
                if (!b.m) { b.m = new Material(mr.sharedMaterial); mr.sharedMaterial = b.m; }
                var col = Color.HSVToRGB(Mathf.Repeat(now * 0.8f + i * 0.013f, 1f), 0.8f, 1f);
                b.m.color = col; b.m.SetColor("_EmissionColor", col * 1.8f);
            }
        }

        // 빛기둥
        if (winBeam && winBeamStart > 0f)
        {
            float u = (now - winBeamStart) / winBeamDur;
            if (u >= 1f) { winBeam.gameObject.SetActive(false); winBeamStart = -1f; }
            else
            {
                float grow = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(u * 5f));
                float shrink = 1f - Mathf.SmoothStep(0f, 1f, Mathf.Clamp01((u - 0.6f) / 0.4f));
                float r = (winBeamRarity == "rainbow" ? 0.075f : 0.06f) * grow * shrink * (0.85f + 0.15f * Mathf.Sin(now * 25f));
                float h = 7f * grow;
                var basePos = ChuteFxPosU();
                winBeam.position = basePos + Vector3.up * (h * 0.5f - 0.6f);
                winBeam.localScale = new Vector3(Mathf.Max(0.001f, r), h, Mathf.Max(0.001f, r));
                var col = winBeamRarity == "rainbow" ? Color.HSVToRGB(Mathf.Repeat(now * 0.6f, 1f), 0.95f, 1f) : new Color(1f, 0.72f, 0.08f);
                winBeamMat.color = col; winBeamMat.SetColor("_EmissionColor", col * 1.15f);
            }
        }

        // 효과음 아르페지오
        for (int i = pendingTones.Count - 1; i >= 0; i--)
        {
            if (now >= pendingTones[i].at) { Tone(pendingTones[i].freq, 0.16f, "triangle", 0.07f); pendingTones.RemoveAt(i); }
        }
    }

    /// 카메라 자세에 당첨 줌인을 섞는다 (ApplyCameraFeel 에서 호출)
    void ApplyWinPunch(ref Vector3 pos, ref Quaternion rot, ref float fov)
    {
        if (camPunch <= 0.001f) return;
        float k = Mathf.SmoothStep(0f, 1f, camPunch);
        var to = camPunchPos - pos;
        pos += to * (0.22f * k);
        var look = Quaternion.LookRotation((camPunchPos - pos).normalized, Vector3.up);
        rot = Quaternion.Slerp(rot, look, 0.28f * k);
        fov -= 7f * k;
    }
}
