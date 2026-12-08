using Newtonsoft.Json.Linq;
using UnityEngine;

/// <summary>
/// 🗺️ 구역별 오락실 홀 (2026-12-05) — React(lobbyLayout.ts) 가 "hall"·"zones"·"decor" 를 넘기면
///  일자 통로 대신 넓은 홀 + 구역 네온 테두리 + 천장 구역 간판 + 기둥/화분/벤치/자판기/소파를 만든다.
///  장식은 lbObst(원형) 로 부딪힘 판정.
/// </summary>
public partial class CraneGame
{
    void BuildZonedHall(JObject o)
    {
        float xMin = lbXMin, xMax = lbXMax, zH = lbZH, len = xMax - xMin, cx = (xMin + xMax) / 2f, wid = zH * 2f;
        lbSeats.Clear(); lbMeSeat = -1; lbSitOrig.Clear(); lbSitParts.Clear();
        // 바닥 카펫
        var floorMat = Std("#1e1b4b", 0f, 0.85f);
        V(lobbyRoot, MeshGen.BoxSingle(len, 0.1f, wid), floorMat, new Vector3(cx, -0.05f, 0), name: "Floor");
        string carpet = (string)o["carpet"];
        if (!string.IsNullOrEmpty(carpet))
            LoadTex(carpet, t => { if (!floorMat) return; t.wrapMode = TextureWrapMode.Repeat; floorMat.mainTexture = t; floorMat.mainTextureScale = new Vector2(len / 2.2f, wid / 2.2f); floorMat.color = Color.white; });

        // 벽 + 벽 네온
        var wall = Std("#140f2e", 0.1f, 0.8f);
        V(lobbyRoot, MeshGen.BoxSingle(0.2f, 4.2f, wid + 0.4f), wall, new Vector3(xMax + 0.1f, 2.1f, 0), name: "Back Wall");
        foreach (float s in new[] { -1f, 1f })
        {
            V(lobbyRoot, MeshGen.BoxSingle(len, 4.2f, 0.2f), wall, new Vector3(cx, 2.1f, s * (zH + 0.1f)), name: "Side Wall");
            var strip = Std("#f0abfc", 0f, 0.4f, s > 0 ? "#e879f9" : "#38bdf8", 1.8f);
            lbNeon.Add(V(lobbyRoot, MeshGen.BoxSingle(len, 0.06f, 0.04f), strip, new Vector3(cx, 3.6f, s * (zH - 0.02f)), name: "Wall Neon").GetComponent<Renderer>());
            lbNeon.Add(V(lobbyRoot, MeshGen.BoxSingle(len, 0.04f, 0.04f), strip, new Vector3(cx, 0.08f, s * (zH - 0.02f)), name: "Wall Neon Low").GetComponent<Renderer>());
            // 입구 쪽 벽 (가운데만 뚫림)
            float half = (zH - 2.6f) / 2f;
            V(lobbyRoot, MeshGen.BoxSingle(0.2f, 4.2f, zH - 2.6f), wall, new Vector3(xMin - 0.1f, 2.1f, s * (2.6f + half)), name: "Front Wall");
        }
        var backStrip = Std("#fde047", 0f, 0.4f, "#facc15", 1.6f);
        lbNeon.Add(V(lobbyRoot, MeshGen.BoxSingle(0.04f, 0.06f, wid), backStrip, new Vector3(xMax - 0.02f, 4.15f, 0), name: "Back Neon").GetComponent<Renderer>());

        // 12-05: 뒷벽 = 📺 전광판 (React 가 그린 화면, 처음엔 환영 문구) + 위에 오락실 간판
        V(lobbyRoot, MeshGen.PlaneDouble(3.4f, 0.85f), UnlitMat("#7c3aed", (string)o["sign"]), new Vector3(xMax - 0.02f, 3.72f, 0), Quaternion.Euler(0, 90f, 0), name: "Arcade Sign");
        V(lobbyRoot, MeshGen.BoxSingle(0.12f, 2.05f, 5.5f), Std("#0f172a", 0.4f, 0.4f), new Vector3(xMax - 0.06f, 2.12f, 0), name: "Board Frame");
        lbNeon.Add(V(lobbyRoot, MeshGen.BoxSingle(0.04f, 2.12f, 5.58f), Std("#22d3ee", 0f, 0.4f, "#06b6d4", 1.4f), new Vector3(xMax - 0.03f, 2.12f, 0), name: "Board Neon").GetComponent<Renderer>());
        lbBoardMat = UnlitMat("#0b0720", (string)o["welcome"]);
        V(lobbyRoot, MeshGen.PlaneDouble(5.3f, 1.9f), lbBoardMat, new Vector3(xMax - 0.13f, 2.12f, 0), Quaternion.Euler(0, 90f, 0), name: "Board");
        // 입구 아치
        var arch = Std("#fde047", 0.3f, 0.4f, "#facc15", 1.2f);
        foreach (float s in new[] { -1f, 1f })
            V(lobbyRoot, MeshGen.BoxSingle(0.18f, 3.4f, 0.18f), arch, new Vector3(xMin + 0.1f, 1.7f, s * 2.5f), name: "Arch Post");
        V(lobbyRoot, MeshGen.BoxSingle(0.18f, 0.18f, 5.18f), arch, new Vector3(xMin + 0.1f, 3.4f, 0), name: "Arch Top");

        // 구역: 바닥 네온 테두리 + 천장에 매단 간판
        if (o["zones"] is JArray zones)
            foreach (var zt in zones)
            {
                if (!(zt is JObject z)) continue;
                float zx = F(z["x"], 0f), zz = F(z["z"], 0f), w = F(z["w"], 4f), d = F(z["d"], 4f);
                string col = (string)z["color"] ?? "#22d3ee";
                var neon = Std(col, 0f, 0.4f, col, 1.5f);
                lbNeon.Add(V(lobbyRoot, MeshGen.BoxSingle(w, 0.012f, 0.06f), neon, new Vector3(zx, 0.007f, zz + d / 2f), name: "Zone Edge").GetComponent<Renderer>());
                lbNeon.Add(V(lobbyRoot, MeshGen.BoxSingle(w, 0.012f, 0.06f), neon, new Vector3(zx, 0.007f, zz - d / 2f), name: "Zone Edge").GetComponent<Renderer>());
                lbNeon.Add(V(lobbyRoot, MeshGen.BoxSingle(0.06f, 0.012f, d), neon, new Vector3(zx + w / 2f, 0.007f, zz), name: "Zone Edge").GetComponent<Renderer>());
                lbNeon.Add(V(lobbyRoot, MeshGen.BoxSingle(0.06f, 0.012f, d), neon, new Vector3(zx - w / 2f, 0.007f, zz), name: "Zone Edge").GetComponent<Renderer>());
                // 은은한 바닥 색 (카펫 위에 얇게)
                var tint = Std(col, 0f, 0.9f); var tc = Hex(col); tc.a = 1f;
                tint.color = Color.Lerp(tc, Hex("#0b0720"), 0.82f);
                V(lobbyRoot, MeshGen.BoxSingle(w - 0.08f, 0.004f, d - 0.08f), tint, new Vector3(zx, 0.002f, zz), name: "Zone Tint");
                string sign = (string)z["sign"];
                if (!string.IsNullOrEmpty(sign))
                {
                    var sp = new Vector3(zx, 3.35f, zz);
                    V(lobbyRoot, MeshGen.BoxSingle(0.1f, 0.92f, 2.52f), Std("#0f172a", 0.3f, 0.5f), sp + new Vector3(0.06f, 0, 0), name: "Zone Sign Box");
                    V(lobbyRoot, MeshGen.PlaneDouble(2.4f, 0.845f), UnlitMat(col, sign), sp, Quaternion.Euler(0, 90f, 0), name: "Zone Sign");
                    foreach (float s in new[] { -1f, 1f })
                        V(lobbyRoot, MeshGen.Cylinder(0.012f, 0.012f, 0.5f, 4), Std("#94a3b8", 0.8f, 0.3f), sp + new Vector3(0.06f, 0.71f, s * 1.1f), name: "Zone Chain");
                    var pl = new GameObject("Zone Light").AddComponent<Light>();
                    pl.transform.SetParent(lobbyRoot, false);
                    pl.type = LightType.Point; pl.color = Hex(col); pl.intensity = 2.0f; pl.range = Mathf.Clamp(Mathf.Max(w, d) * 0.7f, 5f, 8.5f * lbScale); // 12-08 확장 배율
                    pl.transform.position = new Vector3(zx, 3.0f, zz);
                }
            }

        var key = new GameObject("Lobby Key").AddComponent<Light>();
        key.transform.SetParent(lobbyRoot, false);
        key.type = LightType.Directional; key.intensity = 0.6f; key.color = Hex("#fde68a");
        key.transform.rotation = Quaternion.Euler(58f, 70f, 0f);
        lbKeyLight = key;
        BuildXmas();          // 🎄 12월 장식 (12-06)
        ApplyTimeOfDay(true); // 🌗 한국 시간 조명

        if (o["decor"] is JArray decor)
            foreach (var dt in decor) if (dt is JObject dd) BuildLobbyDecor(dd);
    }

    void BuildLobbyDecor(JObject d)
    {
        string type = (string)d["type"] ?? "";
        float x = F(d["x"], 0f), z = F(d["z"], 0f), yaw = F(d["yaw"], 0f);
        string col = (string)d["color"] ?? "#7c3aed";
        var g = new GameObject("Decor:" + type) { layer = L_LOBBY };
        g.transform.SetParent(lobbyRoot, false);
        g.transform.SetPositionAndRotation(new Vector3(x, 0, z), Quaternion.Euler(0, yaw, 0));
        var t = g.transform;
        void Obst(float lx, float lz, float r) { var w = t.TransformPoint(new Vector3(lx, 0, lz)); lbObst.Add(new Vector3(w.x, r, w.z)); }
        switch (type)
        {
            case "pillar":
            {
                V(t, MeshGen.Cylinder(0.28f, 0.28f, 4.2f, 18), Std("#1e1b4b", 0.4f, 0.4f), new Vector3(0, 2.1f, 0), name: "Pillar");
                var n = Std(col, 0f, 0.4f, col, 1.8f);
                foreach (float y in new[] { 0.15f, 1.2f, 3.6f })
                    lbNeon.Add(V(t, MeshGen.Cylinder(0.3f, 0.3f, 0.05f, 18), n, new Vector3(0, y, 0), name: "Pillar Neon").GetComponent<Renderer>());
                Obst(0, 0, 0.32f);
                break;
            }
            case "plant":
            {
                V(t, MeshGen.Cylinder(0.22f, 0.17f, 0.42f, 14), Std("#78350f", 0.1f, 0.6f), new Vector3(0, 0.21f, 0), name: "Pot");
                var leaf = Std("#16a34a", 0f, 0.6f);
                V(t, MeshGen.Sphere(0.3f, 12, 10), leaf, new Vector3(0, 0.72f, 0), name: "Leaf");
                V(t, MeshGen.Sphere(0.22f, 12, 10), Std("#22c55e", 0f, 0.6f), new Vector3(0.12f, 0.98f, 0.05f), name: "Leaf");
                V(t, MeshGen.Sphere(0.2f, 12, 10), leaf, new Vector3(-0.1f, 1.08f, -0.08f), name: "Leaf");
                Obst(0, 0, 0.3f);
                break;
            }
            case "bench":
            {
                var m = Std(col, 0.1f, 0.5f);
                V(t, MeshGen.BoxSingle(1.3f, 0.1f, 0.42f), m, new Vector3(0, 0.42f, 0), name: "Seat");
                V(t, MeshGen.BoxSingle(1.3f, 0.4f, 0.08f), m, new Vector3(0, 0.7f, -0.19f), name: "Back");
                foreach (float s in new[] { -0.55f, 0.55f })
                    V(t, MeshGen.BoxSingle(0.08f, 0.4f, 0.36f), Std("#cbd5e1", 0.8f, 0.3f), new Vector3(s, 0.2f, 0), name: "Leg");
                Obst(-0.4f, 0, 0.3f); Obst(0.4f, 0, 0.3f);
                AddSeat(t, -0.35f, 0.02f, 0.62f, 0.47f); AddSeat(t, 0.35f, 0.02f, 0.62f, 0.47f);
                break;
            }
            case "vending":
            {
                V(t, MeshGen.BoxSingle(0.75f, 1.9f, 0.6f), Std(col, 0.3f, 0.4f), new Vector3(0, 0.95f, 0), name: "Vending");
                V(t, MeshGen.BoxSingle(0.6f, 1.1f, 0.02f), Std("#e0f2fe", 0.1f, 0.2f, "#bae6fd", 0.9f), new Vector3(-0.04f, 1.2f, 0.305f), name: "Glass");
                for (int r = 0; r < 4; r++)
                    for (int c = 0; c < 4; c++)
                    {
                        string[] cc = { "#ef4444", "#facc15", "#22c55e", "#3b82f6" };
                        V(t, MeshGen.Cylinder(0.035f, 0.035f, 0.13f, 8), Std(cc[(r + c) % 4], 0.2f, 0.4f), new Vector3(-0.25f + c * 0.14f, 0.82f + r * 0.25f, 0.26f), name: "Can");
                    }
                V(t, MeshGen.BoxSingle(0.5f, 0.14f, 0.04f), Std("#0f172a", 0.3f, 0.5f), new Vector3(-0.04f, 0.35f, 0.3f), name: "Slot");
                Obst(0, 0, 0.45f);
                break;
            }
            case "sofa":
            {
                var m = Std(col, 0.05f, 0.7f);
                V(t, MeshGen.BoxSingle(1.7f, 0.42f, 0.78f), m, new Vector3(0, 0.21f, 0), name: "Base");
                V(t, MeshGen.BoxSingle(1.7f, 0.5f, 0.2f), m, new Vector3(0, 0.62f, -0.3f), name: "Back");
                foreach (float s in new[] { -1f, 1f })
                    V(t, MeshGen.BoxSingle(0.18f, 0.32f, 0.78f), m, new Vector3(s * 0.84f, 0.5f, 0), name: "Arm");
                V(t, MeshGen.BoxSingle(1.4f, 0.08f, 0.55f), Std("#fbcfe8", 0f, 0.8f), new Vector3(0, 0.46f, 0.08f), name: "Cushion");
                Obst(-0.55f, 0, 0.42f); Obst(0, 0, 0.42f); Obst(0.55f, 0, 0.42f);
                AddSeat(t, -0.5f, 0.06f, 0.82f, 0.5f); AddSeat(t, 0f, 0.06f, 0.82f, 0.5f); AddSeat(t, 0.5f, 0.06f, 0.82f, 0.5f);
                break;
            }
        }
    }

    /// NPC 아바타 길찾기(간단): 앞이 막히면 좌우로 각도를 틀어 돌아간다. 다 막히면 그냥 직진.
    Vector3 LbSteer(Vector3 pos, Vector3 dir, float step, float distLeft, ref float side)
    {
        var straight = pos + dir * step;
        if (!lbZoned || distLeft < 0.45f || LbBlocked(pos)) return straight;
        if (!LbBlocked(pos + dir * 0.35f)) return straight;
        if (side == 0f) side = Random.value < 0.5f ? 1f : -1f;
        for (int k = 1; k <= 5; k++)
            foreach (float sg in new[] { side, -side })
            {
                var d2 = Quaternion.Euler(0, sg * k * 30f, 0) * dir;
                if (!LbBlocked(pos + d2 * 0.35f)) { side = sg; return pos + d2 * step; }
            }
        return straight;
    }
}
