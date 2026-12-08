using System;
using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// 🎄 12월 크리스마스 로비 + 🌗 시간대 조명 (2026-12-06)
///  - 한국 시간 기준: 낮(7~17시) 밝고 따뜻 · 저녁(17~20시) 노을빛 · 밤(20~7시) 어둡고 푸른빛 → 네온이 도드라짐
///  - 12월에는 입구 쪽에 트리·선물상자, 양쪽 벽에 깜빡이는 전구, 로비 전체에 눈이 내린다.
///  눈은 메시 하나(사각형 여러 장)를 매 프레임 움직여 그린다 → 드로우콜 1개, 파티클 셰이더 불필요.
/// </summary>
public partial class CraneGame
{
    Light lbKeyLight;
    float lbTodCheck;
    string lbTod = "";
    // 눈
    Mesh lbSnowMesh; Vector3[] lbSnowV; Vector3[] lbSnowP; float[] lbSnowS; int lbSnowN;
    // 전구 깜빡임
    readonly List<Material> lbBulbMats = new List<Material>();
    readonly List<Color> lbBulbCols = new List<Color>();
    Light lbTreeLight;

    static DateTime KstNow() => DateTime.UtcNow.AddHours(9);

    /// 시간대 조명 적용 (로비 만들 때 + 1분마다)
    void ApplyTimeOfDay(bool force)
    {
        int h = KstNow().Hour;
        string tod = h >= 7 && h < 17 ? "day" : h >= 17 && h < 20 ? "evening" : "night";
        if (!force && tod == lbTod) return;
        lbTod = tod;
        if (!lobbyMode) return;
        switch (tod)
        {
            case "day":
                RenderSettings.ambientLight = Hex("#c7d2fe") * 0.7f;
                RenderSettings.fogColor = Hex("#1b1640"); RenderSettings.fogDensity = 0.016f;
                if (lbKeyLight) { lbKeyLight.intensity = 0.8f; lbKeyLight.color = Hex("#fff7ed"); }
                if (cam) cam.backgroundColor = Hex("#1b1640");
                break;
            case "evening":
                RenderSettings.ambientLight = Hex("#fdba74") * 0.5f;
                RenderSettings.fogColor = Hex("#2a1030"); RenderSettings.fogDensity = 0.02f;
                if (lbKeyLight) { lbKeyLight.intensity = 0.6f; lbKeyLight.color = Hex("#fb923c"); }
                if (cam) cam.backgroundColor = Hex("#2a1030");
                break;
            default:
                RenderSettings.ambientLight = Hex("#6366f1") * 0.38f;
                RenderSettings.fogColor = Hex("#060418"); RenderSettings.fogDensity = 0.024f;
                if (lbKeyLight) { lbKeyLight.intensity = 0.32f; lbKeyLight.color = Hex("#93c5fd"); }
                if (cam) cam.backgroundColor = Hex("#060418");
                break;
        }
    }

    bool IsXmasSeason() { var d = KstNow(); return d.Month == 12 || (d.Month == 1 && d.Day <= 1); }

    void BuildXmas()
    {
        lbBulbMats.Clear(); lbBulbCols.Clear(); lbSnowMesh = null; lbTreeLight = null;
        if (!IsXmasSeason()) return;
        // 🎄 트리 (입구와 피규어 섬 사이)
        var tp = new Vector3(-5.1f * lbScale, 0f, 0f); // 12-08 로비 확장 배율 · 피규어 존과의 사이로 지나갈 수 있게 입구 쪽으로
        var tree = new GameObject("Xmas Tree").transform; tree.SetParent(lobbyRoot, false); tree.position = tp;
        V(tree, MeshGen.Cylinder(0.42f, 0.5f, 0.32f, 16), Std("#b91c1c", 0.2f, 0.5f), new Vector3(0, 0.16f, 0), name: "Pot");
        V(tree, MeshGen.Cylinder(0.09f, 0.11f, 0.4f, 10), Std("#78350f", 0f, 0.8f), new Vector3(0, 0.5f, 0), name: "Trunk");
        var green = Std("#166534", 0f, 0.75f);
        float[] ty = { 0.62f, 1.22f, 1.78f }, tr = { 0.85f, 0.66f, 0.46f }, th = { 0.85f, 0.72f, 0.62f };
        for (int i = 0; i < 3; i++) V(tree, MeshGen.Cylinder(0f, tr[i], th[i], 18), green, new Vector3(0, ty[i] + th[i] / 2f, 0), name: "Tree Cone");
        V(tree, MeshGen.Sphere(0.12f, 14, 10), Std("#fde047", 0.6f, 0.2f, "#facc15", 2.2f), new Vector3(0, 2.5f, 0), name: "Star");
        string[] oc = { "#ef4444", "#facc15", "#38bdf8", "#f472b6", "#a3e635", "#f8fafc" };
        var rnd = new System.Random(1225);
        for (int i = 0; i < 26; i++)
        {
            int layer = i % 3;
            float y = ty[layer] + (float)rnd.NextDouble() * th[layer] * 0.75f;
            float rr = tr[layer] * (1f - (y - ty[layer]) / th[layer]) + 0.03f;
            float a = (float)rnd.NextDouble() * Mathf.PI * 2f;
            string c = oc[i % oc.Length];
            var m = Std(c, 0.5f, 0.25f, c, 1.2f);
            lbBulbMats.Add(m); lbBulbCols.Add(Hex(c));
            V(tree, MeshGen.Sphere(0.05f, 10, 8), m, new Vector3(Mathf.Cos(a) * rr, y, Mathf.Sin(a) * rr), name: "Ornament");
        }
        // 선물상자
        string[] gc = { "#dc2626", "#2563eb", "#16a34a", "#9333ea", "#f59e0b" };
        for (int i = 0; i < 5; i++)
        {
            float a = i * 72f * Mathf.Deg2Rad + 0.4f;
            float s = 0.22f + (i % 3) * 0.06f;
            var gp = new Vector3(Mathf.Cos(a) * 0.78f, s / 2f, Mathf.Sin(a) * 0.78f);
            var rot = Quaternion.Euler(0, i * 37f, 0);
            V(tree, MeshGen.BoxSingle(s, s, s), Std(gc[i], 0.1f, 0.5f), gp, rot, name: "Gift");
            V(tree, MeshGen.BoxSingle(s + 0.01f, s + 0.01f, 0.04f), Std("#fde047", 0.6f, 0.3f), gp, rot, name: "Ribbon");
            V(tree, MeshGen.BoxSingle(0.04f, s + 0.01f, s + 0.01f), Std("#fde047", 0.6f, 0.3f), gp, rot, name: "Ribbon");
        }
        lbObst.Add(new Vector3(tp.x, 0.88f, tp.z)); // 선물상자(0.78)까지
        lbTreeLight = new GameObject("Tree Light").AddComponent<Light>();
        lbTreeLight.transform.SetParent(tree, false); lbTreeLight.type = LightType.Point; lbTreeLight.range = 4f; lbTreeLight.intensity = 1.6f;
        lbTreeLight.color = Hex("#fcd34d"); lbTreeLight.transform.localPosition = new Vector3(0, 1.6f, 0);

        // 💡 양쪽 벽 전구 (늘어진 줄)
        string[] bc = { "#ef4444", "#22c55e", "#facc15", "#3b82f6" };
        var bm = new Material[4];
        for (int i = 0; i < 4; i++) { bm[i] = Std(bc[i], 0.2f, 0.3f, bc[i], 1.6f); lbBulbMats.Add(bm[i]); lbBulbCols.Add(Hex(bc[i])); }
        var wire = Std("#14532d", 0f, 0.8f);
        foreach (float s in new[] { -1f, 1f })
        {
            float z = s * (lbZH - 0.08f);
            float x0 = lbXMin + 0.6f, x1 = lbXMax - 0.6f;
            int n = Mathf.FloorToInt((x1 - x0) / 0.55f);
            for (int i = 0; i <= n; i++)
            {
                float x = x0 + i * 0.55f;
                float u = Mathf.Repeat((x - x0) / 2.75f, 1f);
                float y = 3.35f - Mathf.Sin(u * Mathf.PI) * 0.35f;
                V(lobbyRoot, MeshGen.Sphere(0.045f, 8, 6), bm[i % 4], new Vector3(x, y, z), name: "Bulb");
                V(lobbyRoot, MeshGen.BoxSingle(0.55f, 0.012f, 0.012f), wire, new Vector3(x + 0.275f, y + 0.03f, z), name: "Wire");
            }
        }
        // 입구 아치 위 리스
        var wreath = Std("#15803d", 0f, 0.7f);
        V(lobbyRoot, MeshGen.Torus(0.36f, 0.09f, 10, 24), wreath, new Vector3(lbXMin + 0.05f, 3.4f, 0), Quaternion.Euler(0, 90f, 90f), name: "Wreath");
        V(lobbyRoot, MeshGen.Sphere(0.09f, 10, 8), Std("#dc2626", 0.2f, 0.4f, "#ef4444", 0.6f), new Vector3(lbXMin - 0.02f, 3.05f, 0), name: "Wreath Bow");

        // ❄️ 눈 (사각형 lbSnowN 장을 한 메시에)
        lbSnowN = 260;
        lbSnowP = new Vector3[lbSnowN]; lbSnowS = new float[lbSnowN];
        lbSnowV = new Vector3[lbSnowN * 4];
        var tris = new int[lbSnowN * 6];
        for (int i = 0; i < lbSnowN; i++)
        {
            lbSnowP[i] = new Vector3(UnityEngine.Random.Range(lbXMin, lbXMax), UnityEngine.Random.Range(0f, 4.2f), UnityEngine.Random.Range(-lbZH, lbZH));
            lbSnowS[i] = UnityEngine.Random.Range(0.35f, 0.75f);
            int v = i * 4, t = i * 6;
            tris[t] = v; tris[t + 1] = v + 1; tris[t + 2] = v + 2; tris[t + 3] = v; tris[t + 4] = v + 2; tris[t + 5] = v + 3;
        }
        lbSnowMesh = new Mesh { name = "Snow" };
        lbSnowMesh.MarkDynamic();
        lbSnowMesh.vertices = lbSnowV;
        lbSnowMesh.triangles = tris;
        lbSnowMesh.bounds = new Bounds(new Vector3((lbXMin + lbXMax) / 2f, 2f, 0), new Vector3(lbXMax - lbXMin + 2f, 6f, lbZH * 2f + 2f));
        var sg = new GameObject("Snow") { layer = L_LOBBY };
        sg.transform.SetParent(lobbyRoot, false);
        sg.AddComponent<MeshFilter>().sharedMesh = lbSnowMesh;
        var sr = sg.AddComponent<MeshRenderer>();
        sr.sharedMaterial = Std("#ffffff", 0f, 1f, "#e0f2fe", 1.3f);
        sr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
    }

    void XmasTick(float dt)
    {
        if (!lobbyMode) return;
        lbTodCheck -= dt;
        if (lbTodCheck <= 0f) { lbTodCheck = 60f; ApplyTimeOfDay(false); }
        float t = Time.time;
        // 전구 깜빡임 (색마다 다른 박자)
        for (int i = 0; i < lbBulbMats.Count; i++)
        {
            var m = lbBulbMats[i]; if (!m) continue;
            float k = 0.35f + 0.65f * Mathf.Clamp01(Mathf.Sin(t * 2.2f + i * 1.7f) * 1.4f + 0.4f);
            m.SetColor("_EmissionColor", lbBulbCols[i] * (1.6f * k));
        }
        if (lbTreeLight) lbTreeLight.intensity = 1.3f + Mathf.Sin(t * 1.3f) * 0.35f;
        // 눈
        if (lbSnowMesh == null || !cam) return;
        var right = cam.transform.right * 0.022f; var up = cam.transform.up * 0.022f;
        for (int i = 0; i < lbSnowN; i++)
        {
            var p = lbSnowP[i];
            p.y -= lbSnowS[i] * dt;
            p.x += Mathf.Sin(t * 0.7f + i) * 0.12f * dt;
            p.z += Mathf.Cos(t * 0.5f + i * 0.3f) * 0.12f * dt;
            if (p.y < 0f) { p.y = 4.2f; p.x = UnityEngine.Random.Range(lbXMin, lbXMax); p.z = UnityEngine.Random.Range(-lbZH, lbZH); }
            lbSnowP[i] = p;
            int v = i * 4;
            lbSnowV[v] = p - right - up; lbSnowV[v + 1] = p - right + up; lbSnowV[v + 2] = p + right + up; lbSnowV[v + 3] = p + right - up;
        }
        lbSnowMesh.vertices = lbSnowV;
    }
}
