using Newtonsoft.Json.Linq;
using UnityEngine;

/// <summary>
/// 🎁 로비 이벤트 (2026-12-06)
///  - JsLobbyTreasure {id,x,z} | {} : 선물상자 (빛기둥 · 둥실둥실 회전). 줍기 판정은 서버.
/// </summary>
public partial class CraneGame
{
    Transform lbGift, lbGiftBox; string lbGiftId = ""; Light lbGiftLight;

    public void JsLobbyTreasure(string json)
    {
        if (!lobbyMode || !lobbyRoot) return;
        JObject o; try { o = JObject.Parse(string.IsNullOrEmpty(json) ? "{}" : json); } catch { return; }
        string id = (string)o["id"] ?? "";
        if (id == lbGiftId && lbGift) return;
        if (lbGift) Destroy(lbGift.gameObject);
        lbGift = null; lbGiftBox = null; lbGiftLight = null; lbGiftId = id;
        if (string.IsNullOrEmpty(id)) return;
        var g = new GameObject("Lobby Gift").transform;
        g.SetParent(lobbyRoot, false);
        g.position = new Vector3(F(o["x"], 0f), 0f, F(o["z"], 0f));
        lbGift = g;
        // 바닥 빛 링 + 빛기둥
        V(g, MeshGen.Ring(0.42f, 0.56f, 32), Std("#fde047", 0f, 0.4f, "#facc15", 2.4f), new Vector3(0, 0.012f, 0), Quaternion.Euler(90f, 0, 0), name: "Gift Ring");
        V(g, MeshGen.Cylinder(0.28f, 0.38f, 9f, 16), Trans("#fde68a", 0.26f), new Vector3(0, 4.5f, 0), name: "Gift Beam");
        var box = new GameObject("Gift Box").transform; box.SetParent(g, false); box.localPosition = new Vector3(0, 0.45f, 0);
        lbGiftBox = box;
        V(box, MeshGen.BoxSingle(0.42f, 0.36f, 0.42f), Std("#dc2626", 0.2f, 0.35f, "#ef4444", 0.5f), Vector3.zero, name: "Box");
        V(box, MeshGen.BoxSingle(0.46f, 0.1f, 0.46f), Std("#b91c1c", 0.2f, 0.35f), new Vector3(0, 0.2f, 0), name: "Lid");
        var gold = Std("#fde047", 0.7f, 0.25f, "#facc15", 1.0f);
        V(box, MeshGen.BoxSingle(0.07f, 0.47f, 0.47f), gold, new Vector3(0, 0.02f, 0), name: "Ribbon");
        V(box, MeshGen.BoxSingle(0.47f, 0.47f, 0.07f), gold, new Vector3(0, 0.02f, 0), name: "Ribbon");
        foreach (float s in new[] { -1f, 1f })
            V(box, MeshGen.Torus(0.06f, 0.02f, 6, 14), gold, new Vector3(s * 0.06f, 0.3f, 0), Quaternion.Euler(0, 0, s * 35f), name: "Bow");
        lbGiftLight = new GameObject("Gift Light").AddComponent<Light>();
        lbGiftLight.transform.SetParent(g, false); lbGiftLight.type = LightType.Point; lbGiftLight.range = 3.5f; lbGiftLight.intensity = 2.2f;
        lbGiftLight.color = Hex("#fde047"); lbGiftLight.transform.localPosition = new Vector3(0, 1.1f, 0);
    }

    // ───────── ⭕❌ OX 퀴즈 바닥 원 ─────────
    Transform lbQuiz; Material lbQuizOMat, lbQuizXMat; string lbQuizReveal = "";

    /// {on:true, o:{x,z,r}, x:{x,z,r}, reveal:'O'|'X'|''} · {on:false}
    public void JsLobbyQuiz(string json)
    {
        if (!lobbyMode || !lobbyRoot) return;
        JObject o; try { o = JObject.Parse(json); } catch { return; }
        bool on = (bool?)o["on"] ?? false;
        if (!on) { if (lbQuiz) Destroy(lbQuiz.gameObject); lbQuiz = null; return; }
        lbQuizReveal = (string)o["reveal"] ?? "";
        if (lbQuiz) return;
        lbQuiz = new GameObject("Lobby Quiz").transform; lbQuiz.SetParent(lobbyRoot, false);
        lbQuizOMat = Std("#22c55e", 0f, 0.4f, "#22c55e", 1.6f);
        lbQuizXMat = Std("#ef4444", 0f, 0.4f, "#ef4444", 1.6f);
        foreach (var k in new[] { "o", "x" })
        {
            if (!(o[k] is JObject c)) continue;
            var cp = new Vector3(F(c["x"], 0f), 0f, F(c["z"], 0f)); float r = F(c["r"], 1.3f);
            var m = k == "o" ? lbQuizOMat : lbQuizXMat;
            var zone = new GameObject("Quiz " + k).transform; zone.SetParent(lbQuiz, false); zone.position = cp;
            V(zone, MeshGen.Ring(r - 0.08f, r, 48), m, new Vector3(0, 0.015f, 0), Quaternion.Euler(90f, 0, 0), name: "Quiz Ring");
            V(zone, MeshGen.Cylinder(r - 0.1f, r - 0.1f, 0.01f, 40), Trans(k == "o" ? "#22c55e" : "#ef4444", 0.18f), new Vector3(0, 0.01f, 0), name: "Quiz Fill");
            // 바닥 위에 서 있는 큰 기호
            if (k == "o") V(zone, MeshGen.Torus(0.42f, 0.09f, 12, 32), m, new Vector3(0, 2.6f, 0), Quaternion.Euler(0, 90f, 0), name: "Quiz O");
            else
            {
                V(zone, MeshGen.BoxSingle(0.16f, 1.05f, 0.16f), m, new Vector3(0, 2.6f, 0), Quaternion.Euler(45f, 0, 0), name: "Quiz X");
                V(zone, MeshGen.BoxSingle(0.16f, 1.05f, 0.16f), m, new Vector3(0, 2.6f, 0), Quaternion.Euler(-45f, 0, 0), name: "Quiz X");
            }
        }
    }

    void LobbyEventsTick(float dt)
    {
        if (lbQuiz)
        {
            float t = Time.time;
            float pulse = 1.2f + Mathf.Sin(t * 4f) * 0.4f;
            float oI = lbQuizReveal == "O" ? 3.2f : lbQuizReveal == "X" ? 0.25f : pulse;
            float xI = lbQuizReveal == "X" ? 3.2f : lbQuizReveal == "O" ? 0.25f : pulse;
            if (lbQuizOMat) lbQuizOMat.SetColor("_EmissionColor", Hex("#22c55e") * oI);
            if (lbQuizXMat) lbQuizXMat.SetColor("_EmissionColor", Hex("#ef4444") * xI);
        }
        if (lbGiftBox)
        {
            float t = Time.time;
            lbGiftBox.localPosition = new Vector3(0, 0.45f + Mathf.Sin(t * 2.4f) * 0.08f, 0);
            lbGiftBox.localRotation = Quaternion.Euler(0, t * 70f, Mathf.Sin(t * 1.7f) * 6f);
            if (lbGiftLight) lbGiftLight.intensity = 1.8f + Mathf.Sin(t * 4f) * 0.6f;
        }
    }
}
