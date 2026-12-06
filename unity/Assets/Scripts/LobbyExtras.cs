using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;

/// <summary>
/// 🎉 로비 추가 기능 (2026-12-05)
///  1) 감정표현: JsLobbyEmote {name, emote, img} — 팔 들기/춤/좌절 동작 + 머리 위 이모지
///  2) 전광판: JsLobbyBoard(url) — 뒷벽 큰 화면 (React 가 그림을 그려 넘김)
///  3) 축하 연출: JsLobbyCelebrate {name, level} — 색종이 + 조명 + 환호 동작
///  4) 마이룸: JsRoomEnter {owner, color, look, items[], trophies, sign} / JsRoomExit
/// </summary>
public partial class CraneGame
{
    // ───────────────────────── 1) 감정표현 ─────────────────────────
    class LbEmoteState
    {
        public string kind; public float t, dur = 2.8f;
        public readonly List<(Transform tr, Vector3 pos, Quaternion rot, int side)> parts = new List<(Transform, Vector3, Quaternion, int)>();
        public Transform icon; public Material iconMat;
    }
    readonly Dictionary<string, LbEmoteState> lbEmotes = new Dictionary<string, LbEmoteState>();

    public void JsLobbyEmote(string json)
    {
        if (!lobbyMode) return;
        JObject o; try { o = JObject.Parse(json); } catch { return; }
        string name = (string)o["name"] ?? "", kind = (string)o["emote"] ?? "", img = (string)o["img"] ?? "";
        Transform body = null; Transform root = null; float extra = 0f;
        if (roomMode && roomAvatar && roomOwner == name) { body = roomAvatar; root = roomAvatar.parent; extra = roomExtra; }
        else if (lbAvatars.TryGetValue(name, out var av) && av.body) { body = av.body; root = av.root; extra = av.tag ? av.tag.localPosition.y - 1.32f : 0f; }
        if (!body) return;
        StartEmote(name, body, root, kind, img, extra);
    }

    void StartEmote(string key, Transform body, Transform root, string kind, string img, float extra)
    {
        StopEmote(key);
        var e = new LbEmoteState { kind = kind };
        for (int i = 0; i < body.childCount; i++)
        {
            var c = body.GetChild(i);
            if (c.name == "Arm" || c.name == "Hand" || c.name == "Cuff" || c.name == "HeldR")
            {
                int side = c.name == "HeldR" ? 1 : c.localPosition.x >= 0f ? 1 : -1;
                e.parts.Add((c, c.localPosition, c.localRotation, side));
            }
        }
        if (!string.IsNullOrEmpty(img))
        {
            e.iconMat = UnlitMat("#ffffff", img);
            e.icon = V(root, MeshGen.PlaneDouble(0.42f, 0.42f), e.iconMat, new Vector3(0, 1.62f + extra, 0), name: "Emote Icon").transform;
        }
        lbEmotes[key] = e;
        lbEmoteBody[key] = body;
    }
    readonly Dictionary<string, Transform> lbEmoteBody = new Dictionary<string, Transform>();

    void StopEmote(string key)
    {
        if (!lbEmotes.TryGetValue(key, out var e)) return;
        foreach (var p in e.parts) if (p.tr) { p.tr.localPosition = p.pos; p.tr.localRotation = p.rot; }
        if (lbEmoteBody.TryGetValue(key, out var b) && b) b.localRotation = Quaternion.identity;
        if (e.icon) Destroy(e.icon.gameObject);
        if (e.iconMat) Destroy(e.iconMat);
        lbEmotes.Remove(key); lbEmoteBody.Remove(key);
    }

    static readonly Vector3 LbShoulder = new Vector3(0.2f, 0.71f, 0f);
    void EmoteTick(float dt)
    {
        if (lbEmotes.Count == 0) return;
        List<string> done = null;
        foreach (var kv in lbEmotes)
        {
            var e = kv.Value; e.t += dt;
            lbEmoteBody.TryGetValue(kv.Key, out var body);
            if (e.t >= e.dur || !body) { (done ??= new List<string>()).Add(kv.Key); continue; }
            float t = e.t, fade = Mathf.Clamp01(Mathf.Min(t / 0.18f, (e.dur - t) / 0.3f));
            float angR = 0f, angL = 0f, jump = 0f, yaw = 0f, pitch = 0f;
            switch (e.kind)
            {
                case "wave": angR = 150f + Mathf.Sin(t * 12f) * 22f; break;
                case "cheer": angR = angL = 165f; jump = Mathf.Abs(Mathf.Sin(t * 7f)) * 0.14f; break;
                case "dance": angR = 70f + Mathf.Sin(t * 8f) * 60f; angL = 70f - Mathf.Sin(t * 8f) * 60f; yaw = t * 300f; jump = Mathf.Abs(Mathf.Sin(t * 8f)) * 0.05f; break;
                case "sad": pitch = 28f; jump = -0.06f; angR = angL = -4f; break;
                case "thumbs": angR = 100f; jump = Mathf.Abs(Mathf.Sin(t * 5f)) * 0.03f; break;
                case "heart": angR = angL = 150f + Mathf.Sin(t * 4f) * 6f; yaw = Mathf.Sin(t * 3f) * 12f; break;
            }
            foreach (var p in e.parts)
            {
                if (!p.tr) continue;
                float a = (p.side > 0 ? angR : -angL) * fade;
                var piv = new Vector3(p.side * LbShoulder.x, LbShoulder.y, 0f);
                var q = Quaternion.Euler(0, 0, a);
                p.tr.localPosition = piv + q * (p.pos - piv);
                p.tr.localRotation = q * p.rot;
            }
            body.localRotation = Quaternion.Euler(pitch * fade, yaw * fade, 0);
            body.localPosition += new Vector3(0, jump * fade, 0);
            if (e.icon)
            {
                float s = Mathf.Min(1f, t * 6f) * (1f + Mathf.Sin(t * 6f) * 0.06f);
                e.icon.localScale = Vector3.one * s;
                e.icon.localPosition = new Vector3(0, e.icon.localPosition.y + dt * 0.05f, 0);
                if (cam) e.icon.rotation = Quaternion.LookRotation(e.icon.position - cam.transform.position);
            }
        }
        if (done != null) foreach (var k in done) StopEmote(k);
    }

    // ───────────────────────── 2) 전광판 ─────────────────────────
    Material lbBoardMat;
    public void JsLobbyBoard(string url)
    {
        if (!lobbyMode || !lbBoardMat || string.IsNullOrEmpty(url)) return;
        var m = lbBoardMat;
        LoadTex(url, t => { if (!m) return; var old = m.mainTexture; m.mainTexture = t; m.color = Color.white; if (old && old != t) Destroy(old); });
    }

    // ───────────────────────── 3) 축하 연출 ─────────────────────────
    class LbConfetti { public Transform tr; public Vector3 v, spin; public float life; }
    readonly List<LbConfetti> lbConfetti = new List<LbConfetti>();
    readonly List<Material> lbConfettiMats = new List<Material>();
    Light lbCelebLight; float lbCelebT;

    public void JsLobbyCelebrate(string json)
    {
        if (!lobbyMode || !lobbyRoot) return;
        JObject o; try { o = JObject.Parse(json); } catch { return; }
        string name = (string)o["name"] ?? ""; int level = (int?)o["level"] ?? 1;
        Vector3 at = new Vector3(0, 0, 0);
        if (lbAvatars.TryGetValue(name, out var av) && av.root) at = av.root.position;
        if (lbConfettiMats.Count == 0)
            foreach (var h in new[] { "#f43f5e", "#facc15", "#22c55e", "#3b82f6", "#a855f7", "#f472b6", "#ffffff" })
                lbConfettiMats.Add(Std(h, 0.2f, 0.4f, h, 1.2f));
        int n = level >= 2 ? 160 : 70;
        for (int i = 0; i < n && lbConfetti.Count < 320; i++)
        {
            var g = V(lobbyRoot, MeshGen.PlaneDouble(0.07f, 0.045f), lbConfettiMats[Random.Range(0, lbConfettiMats.Count)], at + new Vector3(0, 2.2f, 0), name: "Confetti");
            var dir = Random.insideUnitSphere; dir.y = Mathf.Abs(dir.y) * 1.4f + 0.6f;
            lbConfetti.Add(new LbConfetti { tr = g.transform, v = dir * Random.Range(2.2f, level >= 2 ? 5.5f : 4f), spin = Random.insideUnitSphere * 720f, life = Random.Range(2.6f, 4f) });
        }
        if (!lbCelebLight)
        {
            lbCelebLight = new GameObject("Celebrate Light").AddComponent<Light>();
            lbCelebLight.transform.SetParent(lobbyRoot, false);
            lbCelebLight.type = LightType.Point; lbCelebLight.range = 9f;
        }
        lbCelebLight.transform.position = at + new Vector3(0, 3f, 0);
        lbCelebT = level >= 2 ? 3.5f : 2f;
        if (av != null && av.body) StartEmote(name, av.body, av.root, "cheer", (string)o["img"] ?? "", av.tag ? av.tag.localPosition.y - 1.32f : 0f);
    }

    void CelebrateTick(float dt)
    {
        for (int i = lbConfetti.Count - 1; i >= 0; i--)
        {
            var c = lbConfetti[i];
            c.life -= dt;
            if (c.life <= 0f || !c.tr) { if (c.tr) Destroy(c.tr.gameObject); lbConfetti.RemoveAt(i); continue; }
            c.v += new Vector3(0, -6f, 0) * dt; c.v *= 1f - dt * 1.6f;
            var p = c.tr.position + c.v * dt;
            if (p.y < 0.02f) { p.y = 0.02f; c.v = Vector3.zero; c.spin = Vector3.zero; }
            c.tr.position = p;
            c.tr.Rotate(c.spin * dt);
        }
        if (lbCelebLight)
        {
            lbCelebT -= dt;
            lbCelebLight.intensity = lbCelebT > 0f ? 4f : 0f;
            lbCelebLight.color = Color.HSVToRGB(Mathf.Repeat(Time.time * 0.8f, 1f), 0.8f, 1f);
        }
    }

    // ───────────────────────── 4) 마이룸 ─────────────────────────
    Transform roomRoot, roomAvatar; string roomOwner = ""; float roomExtra; bool roomMode;
    Vector3 roomPrevTarget; float roomPrevYaw, roomPrevPitch, roomPrevDist;

    public void JsRoomEnter(string json)
    {
        if (!lobbyMode) return;
        JObject o; try { o = JObject.Parse(json); } catch { return; }
        bool wasRoom = roomMode;
        RoomTeardown();
        roomMode = true;
        roomOwner = (string)o["owner"] ?? "";
        if (!wasRoom) { roomPrevTarget = lbTargetGoal; roomPrevYaw = lbYawGoal; roomPrevPitch = lbPitchGoal; roomPrevDist = lbDistGoal; }
        if (lobbyRoot) lobbyRoot.gameObject.SetActive(false);
        roomRoot = new GameObject("MyRoom").transform;
        var r = roomRoot;
        string wallCol = (string)o["wall"] ?? "#312e81";
        // 바닥 · 벽
        V(r, MeshGen.BoxSingle(7f, 0.1f, 7f), Std("#7c4a2d", 0.05f, 0.7f), new Vector3(0, -0.05f, 0), name: "Floor");
        for (int i = 0; i < 7; i++) V(r, MeshGen.BoxSingle(7f, 0.004f, 0.02f), Std("#5b3420", 0f, 0.8f), new Vector3(0, 0.002f, -3.5f + i + 0.5f), name: "Plank");
        var wm = Std(wallCol, 0.05f, 0.85f);
        V(r, MeshGen.BoxSingle(0.2f, 3.4f, 7.2f), wm, new Vector3(3.6f, 1.7f, 0), name: "Back Wall");
        foreach (float s in new[] { -1f, 1f })
        {
            V(r, MeshGen.BoxSingle(7.2f, 3.4f, 0.2f), wm, new Vector3(0, 1.7f, s * 3.6f), name: "Side Wall");
            V(r, MeshGen.BoxSingle(7.2f, 0.12f, 0.04f), Std("#fef3c7", 0.1f, 0.5f), new Vector3(0, 0.06f, s * 3.48f), name: "Baseboard");
        }
        V(r, MeshGen.BoxSingle(0.04f, 0.12f, 7f), Std("#fef3c7", 0.1f, 0.5f), new Vector3(3.48f, 0.06f, 0), name: "Baseboard");
        // 러그
        V(r, MeshGen.Cylinder(1.5f, 1.5f, 0.012f, 40), Std((string)o["color"] ?? "#a855f7", 0f, 0.9f), new Vector3(0.6f, 0.006f, 0), name: "Rug");
        V(r, MeshGen.Cylinder(1.25f, 1.25f, 0.014f, 40), Std("#fdf4ff", 0f, 0.9f), new Vector3(0.6f, 0.008f, 0), name: "Rug In");
        // 방 이름 간판
        string sign = (string)o["sign"];
        if (!string.IsNullOrEmpty(sign))
            V(r, MeshGen.PlaneDouble(2.6f, 0.65f), UnlitMat("#7c3aed", sign), new Vector3(3.48f, 2.95f, 0), Quaternion.Euler(0, 90f, 0), name: "Room Sign");

        // 진열장 (뒷벽): 7칸 × 3단
        var wood = Std("#f5f5f4", 0.1f, 0.5f);
        float colW = 0.88f; int cols = 7;
        float[] shelfY = { 0.55f, 1.25f, 1.95f };
        // 12-05 fix: 뒤판은 얇게 (예전엔 0.42m 통짜 상자라 피규어가 그 안에 파묻혀 안 보였다)
        V(r, MeshGen.BoxSingle(0.04f, 2.25f, cols * colW + 0.1f), Std("#1e1b4b", 0.1f, 0.6f), new Vector3(3.47f, 1.32f, 0), name: "Cabinet Back");
        foreach (float y in shelfY)
        {
            V(r, MeshGen.BoxSingle(0.45f, 0.04f, cols * colW + 0.12f), wood, new Vector3(3.25f, y - 0.02f, 0), name: "Shelf");
            lbNeonRoom(r, new Vector3(3.03f, y - 0.03f, 0), cols * colW);
        }
        V(r, MeshGen.BoxSingle(0.45f, 0.04f, cols * colW + 0.12f), wood, new Vector3(3.25f, 2.46f, 0), name: "Shelf Top");
        foreach (float s in new[] { -1f, 1f })
            V(r, MeshGen.BoxSingle(0.45f, 2.3f, 0.05f), wood, new Vector3(3.25f, 1.3f, s * (cols * colW / 2f + 0.04f)), name: "Cabinet Side");

        if (o["items"] is JArray items)
        {
            // 🧸 12-06 란기쿠 인형(대형)은 선반 대신 바닥의 실물 크기 유리 진열장 (못 얻었으면 빈 진열장)
            int slotN = 0;
            foreach (var tok in items)
            {
                if (!(tok is JObject it)) continue;
                string ik = (string)it["key"];
                if (ik == "bigdoll" || ik == "bigreze") { BuildRoomBigDoll(r, it, ik == "bigreze"); continue; }
                if (slotN >= cols * 3) continue;
                int row = slotN / cols, col = slotN % cols;
                slotN++;
                var pos = new Vector3(3.22f, shelfY[2 - row], (col - (cols - 1) / 2f) * colW);
                BuildRoomItem(r, it, pos);
            }
        }

        // 트로피 테이블 (업적 개수)
        int trophies = (int?)o["trophies"] ?? 0;
        var tt = new Vector3(1.6f, 0, 2.5f);
        V(r, MeshGen.Cylinder(0.55f, 0.55f, 0.05f, 24), Std("#fef3c7", 0.1f, 0.5f), tt + new Vector3(0, 0.72f, 0), name: "Table");
        V(r, MeshGen.Cylinder(0.06f, 0.1f, 0.7f, 12), Std("#78350f", 0.2f, 0.5f), tt + new Vector3(0, 0.35f, 0), name: "Table Leg");
        var gold = Std("#fde047", 0.9f, 0.2f, "#f59e0b", 0.5f);
        for (int k = 0; k < Mathf.Min(trophies, 14); k++)
        {
            float a = k / (float)Mathf.Max(1, Mathf.Min(trophies, 14)) * Mathf.PI * 2f, rr = k == 0 && trophies == 1 ? 0f : 0.32f;
            var tp = tt + new Vector3(Mathf.Cos(a) * rr, 0.745f, Mathf.Sin(a) * rr);
            V(r, MeshGen.Box(0.07f, 0.03f, 0.07f), Std("#78350f", 0.2f, 0.5f), tp + new Vector3(0, 0.015f, 0), name: "Trophy Base");
            V(r, MeshGen.Cylinder(0.01f, 0.01f, 0.05f, 6), gold, tp + new Vector3(0, 0.055f, 0), name: "Trophy Stem");
            V(r, MeshGen.Cylinder(0.05f, 0.022f, 0.08f, 12), gold, tp + new Vector3(0, 0.12f, 0), name: "Trophy Cup");
        }
        // 소품: 화분, 스탠드 조명, 소파
        V(r, MeshGen.Cylinder(0.2f, 0.16f, 0.38f, 14), Std("#b45309", 0.1f, 0.6f), new Vector3(3.0f, 0.19f, -3.1f), name: "Pot");
        V(r, MeshGen.Sphere(0.34f, 12, 10), Std("#16a34a", 0f, 0.6f), new Vector3(3.0f, 0.68f, -3.1f), name: "Leaf");
        V(r, MeshGen.Cylinder(0.02f, 0.02f, 1.5f, 8), Std("#334155", 0.6f, 0.3f), new Vector3(-1.2f, 0.75f, 3.1f), name: "Lamp Pole");
        V(r, MeshGen.Cylinder(0.12f, 0.2f, 0.22f, 16), Std("#fef9c3", 0f, 0.5f, "#fde68a", 1.4f), new Vector3(-1.2f, 1.55f, 3.1f), name: "Lamp Shade");
        var sofa = Std((string)o["color"] ?? "#a855f7", 0.05f, 0.7f);
        V(r, MeshGen.BoxSingle(0.8f, 0.42f, 1.8f), sofa, new Vector3(-0.2f, 0.21f, -2.9f), name: "Sofa");
        V(r, MeshGen.BoxSingle(0.8f, 0.5f, 0.2f), sofa, new Vector3(-0.2f, 0.62f, -3.25f), name: "Sofa Back");

        // 조명
        var key = new GameObject("Room Key").AddComponent<Light>();
        key.transform.SetParent(r, false);
        key.type = LightType.Directional; key.intensity = 0.75f; key.color = Hex("#fff7ed");
        key.transform.rotation = Quaternion.Euler(50f, 60f, 0f);
        foreach (var lp in new[] { new Vector3(1.2f, 2.8f, 0f), new Vector3(2.3f, 2.4f, -2f), new Vector3(2.3f, 2.4f, 2f) })
        {
            var l = new GameObject("Room Point").AddComponent<Light>();
            l.transform.SetParent(r, false);
            l.type = LightType.Point; l.color = Hex("#fde68a"); l.intensity = 1.6f; l.range = 5f;
            l.transform.position = lp;
        }

        // 주인 캐릭터
        var ar = new GameObject("Room Owner").transform; ar.SetParent(r, false);
        ar.position = new Vector3(1.1f, 0, 0); ar.rotation = Quaternion.Euler(0, -90f, 0);
        roomAvatar = new GameObject("Body").transform; roomAvatar.SetParent(ar, false);
        roomExtra = BuildAvatarBody(roomAvatar, (string)o["color"] ?? "#38bdf8", o["look"] as JObject);
        string tag = (string)o["tag"];
        if (!string.IsNullOrEmpty(tag)) V(ar, MeshGen.PlaneDouble(0.78f, 0.2f), UnlitMat("#0f172a", tag), new Vector3(0, 1.32f + roomExtra, 0), Quaternion.Euler(0, 90f, 0), name: "Name Tag");

        bool portrait = (float)Screen.width / Mathf.Max(1, Screen.height) < 1f;
        lbTarget = lbTargetGoal = new Vector3(1.3f, 1.05f, 0f);
        lbYaw = lbYawGoal = 90f; lbPitch = lbPitchGoal = 12f; lbDist = lbDistGoal = portrait ? 8.6f : 6.4f;
        lbFocusKey = null; lbFollow = false;
        Emit("room_ready", new JObject { ["owner"] = roomOwner });
    }

    void lbNeonRoom(Transform r, Vector3 p, float len)
    {
        lbNeon.Add(V(r, MeshGen.BoxSingle(0.02f, 0.02f, len), Std("#f0abfc", 0f, 0.4f, "#e879f9", 1.6f), p, name: "Shelf Neon").GetComponent<Renderer>());
    }

    /// 마이룸 바닥 진열장 (오른쪽 앞 구석, 방 가운데를 바라봄)
    void BuildRoomBigDoll(Transform r, JObject it, bool second = false)
    {
        string ckey = second ? "bigreze" : "bigdoll";
        bool owned = (string)it["kind"] == "bigdoll";
        string img = (string)it["img"] ?? "";
        if (!img.StartsWith("http")) img = "";
        var g = new GameObject("Cab:room|" + ckey) { layer = L_LOBBY };
        g.transform.SetParent(r, false);
        // 란기쿠 = 오른쪽 앞 구석, 레제(12-06) = 반대쪽 구석 (둘 다 방 가운데를 바라봄)
        g.transform.position = new Vector3(2.55f, 0, second ? -2.6f : 2.6f);
        g.transform.rotation = Quaternion.Euler(0, second ? -45f : -135f, 0);   // 로컬 +z = 방 가운데 쪽
        var t = g.transform;
        var bc = g.AddComponent<BoxCollider>(); bc.isTrigger = true; bc.center = new Vector3(0, 1.0f, 0); bc.size = new Vector3(0.9f, 2.0f, 0.7f);
        var neon = Std("#e879f9", 0.1f, 0.4f, "#e879f9", owned ? 1.6f : 0.3f);
        V(t, MeshGen.BoxSingle(0.86f, 0.12f, 0.66f), Std("#2e1065", 0.35f, 0.45f), new Vector3(0, 0.06f, 0), name: "Case Base");
        V(t, MeshGen.BoxSingle(0.84f, 0.02f, 0.64f), Std("#9f1239", 0.05f, 0.9f), new Vector3(0, 0.13f, 0), name: "Case Velvet");
        V(t, MeshGen.BoxSingle(0.84f, 1.72f, 0.64f), Trans("#fbcfe8", 0.12f), new Vector3(0, 0.98f, 0), name: "Case Glass");
        V(t, MeshGen.BoxSingle(0.86f, 0.06f, 0.66f), Std("#2e1065", 0.35f, 0.45f), new Vector3(0, 1.87f, 0), name: "Case Top");
        for (int i = 0; i < 4; i++)
            V(t, MeshGen.BoxSingle(0.035f, 1.72f, 0.035f), neon, new Vector3(i % 2 == 0 ? -0.42f : 0.42f, 0.98f, i < 2 ? 0.32f : -0.32f), name: "Case Post");
        if (owned)
        {
            BuildBigDollModel(t, new Vector3(0, 0.15f, 0), 1.58f, img);
            var l = new GameObject("Case Light").AddComponent<Light>();
            l.transform.SetParent(t, false); l.transform.localPosition = new Vector3(0, 1.7f, 0.25f);
            l.type = LightType.Point; l.color = new Color(1f, 0.78f, 0.92f); l.intensity = 1.3f; l.range = 2f;
        }
        else
            V(t, MeshGen.BoxSingle(0.3f, 0.5f, 0.02f), Trans("#64748b", 0.35f), new Vector3(0, 0.45f, 0), name: "Locked");
    }

    void BuildRoomItem(Transform r, JObject it, Vector3 pos)
    {
        string key = (string)it["key"] ?? "", kind = (string)it["kind"] ?? "empty", img = (string)it["img"] ?? "";
        if (!img.StartsWith("http")) img = "";
        string rar = (string)it["rarity"] ?? "";
        var g = new GameObject("Cab:room|" + key) { layer = L_LOBBY };
        g.transform.SetParent(r, false);
        g.transform.position = pos;
        var t = g.transform;
        var bc = g.AddComponent<BoxCollider>(); bc.isTrigger = true; bc.center = new Vector3(0, 0.3f, 0); bc.size = new Vector3(0.4f, 0.6f, 0.8f);
        string baseCol = rar == "rainbow" ? "#e879f9" : rar == "gold" ? "#facc15" : "#e2e8f0";
        V(t, MeshGen.Cylinder(0.14f, 0.15f, 0.03f, 18), Std(baseCol, 0.5f, 0.3f, rar != "" ? baseCol : null, rar != "" ? 1f : 0f), new Vector3(-0.05f, 0.015f, 0), name: "Base");
        switch (kind)
        {
            case "stand":
            {
                var pm = Trans("#ffffff", 1f);
                pm.SetFloat("_Glossiness", 0f);
                if (img != "") LoadTex(img, tx => { if (pm) pm.mainTexture = tx; });
                V(t, MeshGen.PlaneDouble(0.5f, 0.62f), pm, new Vector3(-0.08f, 0.34f, 0), Quaternion.Euler(0, 90f, 0), name: "Figure");
                V(t, MeshGen.Box(0.02f, 0.3f, 0.05f), Std("#cbd5e1", 0.6f, 0.3f), new Vector3(0.02f, 0.16f, 0), rot: Quaternion.Euler(0, 0, -12f), name: "Easel");
                break;
            }
            case "capsule":
            {
                var cv = new GameObject("Capsule").transform; cv.SetParent(t, false);
                cv.localPosition = new Vector3(-0.05f, 0.2f, 0); cv.localScale = Vector3.one * 1.25f;
                BuildCapsuleVisual(cv, (string)it["color"] ?? "#10b981", img == "" ? null : img);
                break;
            }
            case "jackpot":
                V(t, MeshGen.Box(0.22f, 0.3f, 0.34f), Std("#dc2626", 0.4f, 0.3f), new Vector3(-0.05f, 0.18f, 0), name: "Slot");
                for (int k = 0; k < 3; k++)
                    V(t, MeshGen.Box(0.01f, 0.08f, 0.07f), Std("#fde047", 0f, 0.3f, "#facc15", 1.4f), new Vector3(-0.165f, 0.22f, -0.09f + k * 0.09f), name: "Seven");
                break;
            default: // 아직 못 얻은 칸
                V(t, MeshGen.Box(0.2f, 0.32f, 0.2f), Trans("#64748b", 0.35f), new Vector3(-0.05f, 0.18f, 0), name: "Locked");
                break;
        }
    }

    public void JsRoomExit()
    {
        if (!roomMode) return;
        RoomTeardown();
        roomMode = false;
        if (lobbyRoot) lobbyRoot.gameObject.SetActive(true);
        lbTargetGoal = roomPrevTarget; lbYawGoal = roomPrevYaw; lbPitchGoal = roomPrevPitch; lbDistGoal = roomPrevDist;
        lbTarget = lbTargetGoal; lbYaw = lbYawGoal; lbPitch = lbPitchGoal; lbDist = lbDistGoal;
    }

    void RoomTeardown()
    {
        if (roomOwner != "") StopEmote(roomOwner);
        if (roomRoot)
        {
            foreach (var rr in roomRoot.GetComponentsInChildren<Renderer>()) { lbNeon.Remove(rr); }
            Destroy(roomRoot.gameObject);
        }
        roomRoot = null; roomAvatar = null; roomOwner = "";
    }

    void RoomTick(float dt)
    {
        if (!roomMode || !roomAvatar) return;
        roomAvatar.localPosition = new Vector3(0, lbEmotes.ContainsKey(roomOwner) ? 0f : Mathf.Sin(Time.time * 2.2f) * 0.012f, 0);
    }

    /// 로비 정리 때 함께
    void LobbyExtrasTeardown()
    {
        foreach (var k in new List<string>(lbEmotes.Keys)) StopEmote(k);
        foreach (var c in lbConfetti) if (c.tr) Destroy(c.tr.gameObject);
        lbConfetti.Clear();
        lbCelebLight = null; lbBoardMat = null;
        RoomTeardown(); roomMode = false;
    }
}
