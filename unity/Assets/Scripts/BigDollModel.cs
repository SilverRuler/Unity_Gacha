using System.Collections;
using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.Networking;

/// <summary>
/// 🧸 란기쿠 인형(대형) 3D 모델 (2026-12-06)
///  웹 /assets/rangiku_bigdoll_geo.json (앞/뒤 부푼 면, Three 좌표: 키 1.0 · 바닥 y=0 · 앞 = +z) 을 읽어
///  앞면(rangiku_bigdoll.png) / 뒷면(rangiku_bigdoll_back.png) 두 메시로 세운다.
///  Three(오른손) → Unity(왼손): 부모를 x 축으로 뒤집어(scale.x = -1) 그림 좌우와 면 방향을 맞춘다.
///  로비 기계 · 마이룸 진열장 · 펫이 같이 쓴다. 앞(+z) = 부모 로컬 +z.
/// </summary>
public partial class CraneGame
{
    readonly Dictionary<string, (Mesh front, Mesh back)> bigDollGeoCache = new Dictionary<string, (Mesh, Mesh)>();
    readonly Dictionary<string, List<System.Action<Mesh, Mesh>>> bigDollGeoPending = new Dictionary<string, List<System.Action<Mesh, Mesh>>>();

    /// imgUrl = .../rangiku_bigdoll.png · reze_bigdoll.png (절대 주소) → 같은 이름의 _geo.json / _back.png 사용
    Transform BuildBigDollModel(Transform parent, Vector3 localPos, float height, string imgUrl, string name = "Big Doll 3D")
    {
        var root = new GameObject(name).transform;
        root.SetParent(parent, false);
        root.localPosition = localPos;
        root.localScale = new Vector3(-height, height, height);
        if (string.IsNullOrEmpty(imgUrl)) return root;
        // 12-06: 란기쿠 · 레제 공용 — <이름>.png → <이름>_geo.json / <이름>_back.png
        string stem = imgUrl.EndsWith(".png") ? imgUrl.Substring(0, imgUrl.Length - 4) : imgUrl;
        string geoUrl = stem + "_geo.json";
        string backUrl = stem + "_back.png";

        Material Mat(string url)
        {
            var m = new Material(matCutout) { color = Color.white };
            m.SetFloat("_Cutoff", 0.5f);
            m.SetFloat("_Glossiness", 0.08f);
            m.SetFloat("_Metallic", 0f);
            LoadTex(url, t => { if (m) m.mainTexture = t; });
            return m;
        }
        var fMat = Mat(imgUrl);
        var bMat = backUrl != imgUrl ? Mat(backUrl) : fMat;
        MeshFilter Part(string n, Material mat)
        {
            var g = new GameObject(n);
            g.transform.SetParent(root, false);
            var mf = g.AddComponent<MeshFilter>();
            g.AddComponent<MeshRenderer>().sharedMaterial = mat;
            return mf;
        }
        var fmf = Part("Front", fMat);
        var bmf = Part("Back", bMat);
        LoadBigDollGeo(geoUrl, (f, b) => { if (fmf) fmf.sharedMesh = f; if (bmf) bmf.sharedMesh = b; });
        return root;
    }

    void LoadBigDollGeo(string url, System.Action<Mesh, Mesh> done)
    {
        if (bigDollGeoCache.TryGetValue(url, out var c) && c.front) { done(c.front, c.back); return; }
        if (bigDollGeoPending.TryGetValue(url, out var list)) { list.Add(done); return; }
        bigDollGeoPending[url] = new List<System.Action<Mesh, Mesh>> { done };
        StartCoroutine(LoadBigDollGeoCo(url));
    }

    IEnumerator LoadBigDollGeoCo(string url)
    {
        using var req = UnityWebRequest.Get(url);
        yield return req.SendWebRequest();
        Mesh f = null, b = null;
        if (req.result == UnityWebRequest.Result.Success)
        {
            try
            {
                var o = JObject.Parse(req.downloadHandler.text);
                Mesh M(JToken p)
                {
                    var m = MeshGen.FromArrays(p["positions"].ToObject<float[]>(), p["uvs"].ToObject<float[]>(), p["indices"].ToObject<int[]>());
                    m.RecalculateNormals();
                    MeshGen.SanitizeNormals(m);
                    m.RecalculateBounds();
                    return m;
                }
                f = M(o["front"]); b = M(o["back"]);
                bigDollGeoCache[url] = (f, b);
            }
            catch (System.Exception e) { Debug.LogWarning($"[BigDoll] geo parse failed {url}: {e.Message}"); }
        }
        else Debug.LogWarning($"[BigDoll] geo load failed {url}: {req.error}");
        if (bigDollGeoPending.TryGetValue(url, out var list))
        {
            bigDollGeoPending.Remove(url);
            if (f) foreach (var cb in list) cb(f, b);
        }
    }
}
