using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;

/// <summary>
/// 🎬 메달 푸셔 리플레이 (2026-12-05)
///  - 녹화: 0.1초마다 '움직인' 메달·상품의 자세만 기록 (최근 12초, 처음 프레임 = 전체 상태).
///    오래된 프레임은 기준 상태(base)에 합쳐 버리므로 base + frames 로 언제든 12초 전부터 다시 그릴 수 있다.
///  - 당첨 직후 React 가 JsMedalReplayGrab 으로 가져가 서버에 올린다 ("medal_replay").
///  - 재생: JsMedalReplay(json) — 물리 없이(키네마틱) 기록된 자세를 프레임 사이 보간하며 그대로 보여준다.
/// </summary>
public partial class CraneGame
{
    const float MP_REC_DT = 0.1f, MP_REC_KEEP = 12f;
    const int MP_REC_MAX_ENTRIES = 9000; // 업로드 크기 제한(약 0.5MB) — 넘으면 오래된 프레임부터 base 로 합친다

    class MpRecFrame
    {
        public float t, pp;
        public readonly List<KeyValuePair<int, float[]>> m = new List<KeyValuePair<int, float[]>>();
        public readonly List<int> md = new List<int>();
        public readonly List<KeyValuePair<string, float[]>> p = new List<KeyValuePair<string, float[]>>();
        public readonly List<string> pd = new List<string>();
        public readonly List<string> win = new List<string>();
        public int Entries => m.Count + md.Count + p.Count + pd.Count + 1;
    }

    readonly Dictionary<Rigidbody, int> mpMedalId = new Dictionary<Rigidbody, int>();
    int mpNextMedalId;
    readonly Dictionary<string, (string type, string rarity)> mpPrizeInfo = new Dictionary<string, (string, string)>();
    readonly List<MpRecFrame> mpRecFrames = new List<MpRecFrame>();
    readonly Dictionary<int, float[]> mpRecBaseM = new Dictionary<int, float[]>(), mpRecLastM = new Dictionary<int, float[]>();
    readonly Dictionary<string, float[]> mpRecBaseP = new Dictionary<string, float[]>(), mpRecLastP = new Dictionary<string, float[]>();
    readonly List<string> mpRecPendingWins = new List<string>();
    float mpRecClock, mpRecAcc, mpRecBasePP, mpRecBaseT;
    int mpRecEntries;

    static float[] MpPose(Vector3 p, Quaternion q) => new[] { R3(p.x), R3(p.y), R3(p.z), R3(q.x), R3(q.y), R3(q.z), R3(q.w) };
    static bool MpMoved(float[] a, float[] b)
    {
        for (int i = 0; i < 3; i++) if (Mathf.Abs(a[i] - b[i]) > 0.0015f) return true;
        for (int i = 3; i < 7; i++) if (Mathf.Abs(a[i] - b[i]) > 0.004f) return true;
        return false;
    }

    void MedalRecReset()
    {
        mpMedalId.Clear(); mpNextMedalId = 0;
        mpRecFrames.Clear(); mpRecBaseM.Clear(); mpRecLastM.Clear(); mpRecBaseP.Clear(); mpRecLastP.Clear();
        mpRecPendingWins.Clear();
        mpRecClock = mpRecAcc = mpRecBasePP = mpRecBaseT = 0f; mpRecEntries = 0;
    }

    int MpMedalIdOf(Rigidbody rb)
    {
        if (!mpMedalId.TryGetValue(rb, out var id)) { id = ++mpNextMedalId; mpMedalId[rb] = id; }
        return id;
    }

    /// MedalUpdate 에서 매 프레임 호출 (재생 중에는 녹화하지 않음)
    void MedalRecTick(float dt)
    {
        if (mpReplay != null || !mpPusher) return;
        mpRecClock += dt; mpRecAcc += dt;
        if (mpRecAcc < MP_REC_DT && mpRecPendingWins.Count == 0) return;
        mpRecAcc = 0f;
        var f = new MpRecFrame { t = mpRecClock, pp = mpPusherPhase };
        var seenM = new HashSet<int>();
        foreach (var rb in mpMedals)
        {
            if (!rb) continue;
            int id = MpMedalIdOf(rb);
            seenM.Add(id);
            var v = MpPose(rb.position, rb.rotation);
            if (!mpRecLastM.TryGetValue(id, out var last) || MpMoved(last, v)) { f.m.Add(new KeyValuePair<int, float[]>(id, v)); mpRecLastM[id] = v; }
        }
        if (mpRecLastM.Count > seenM.Count)
        {
            var gone = new List<int>();
            foreach (var k in mpRecLastM.Keys) if (!seenM.Contains(k)) gone.Add(k);
            foreach (var k in gone) { mpRecLastM.Remove(k); f.md.Add(k); }
        }
        var seenP = new HashSet<string>();
        foreach (var kv in medalPrizes)
        {
            if (!kv.Value.rb) continue;
            seenP.Add(kv.Key);
            var v = MpPose(kv.Value.rb.position, kv.Value.rb.rotation);
            if (!mpRecLastP.TryGetValue(kv.Key, out var last) || MpMoved(last, v)) { f.p.Add(new KeyValuePair<string, float[]>(kv.Key, v)); mpRecLastP[kv.Key] = v; }
        }
        if (mpRecLastP.Count > seenP.Count)
        {
            var gone = new List<string>();
            foreach (var k in mpRecLastP.Keys) if (!seenP.Contains(k)) gone.Add(k);
            foreach (var k in gone) { mpRecLastP.Remove(k); f.pd.Add(k); }
        }
        f.win.AddRange(mpRecPendingWins); mpRecPendingWins.Clear();
        mpRecFrames.Add(f);
        mpRecEntries += f.Entries;
        // 오래된(또는 용량 초과) 프레임 → base 로 합치기
        while (mpRecFrames.Count > 1 && (mpRecClock - mpRecFrames[0].t > MP_REC_KEEP || mpRecEntries > MP_REC_MAX_ENTRIES))
        {
            var o = mpRecFrames[0];
            foreach (var e in o.m) mpRecBaseM[e.Key] = e.Value;
            foreach (var id in o.md) mpRecBaseM.Remove(id);
            foreach (var e in o.p) mpRecBaseP[e.Key] = e.Value;
            foreach (var id in o.pd) mpRecBaseP.Remove(id);
            mpRecBasePP = o.pp; mpRecBaseT = o.t;
            mpRecEntries -= o.Entries;
            mpRecFrames.RemoveAt(0);
        }
        // 사라진 강체 키 정리
        if (mpMedalId.Count > mpMedals.Count + 300)
        {
            var dead = new List<Rigidbody>();
            foreach (var k in mpMedalId.Keys) if (!k) dead.Add(k);
            foreach (var k in dead) mpMedalId.Remove(k);
        }
    }

    static JArray MpArr(float[] v) { var a = new JArray(); foreach (var x in v) a.Add(x); return a; }

    /// 최근 12초 녹화본 → "medal_replay" (SendMessage 안에서 동기로 응답)
    public void JsMedalReplayGrab()
    {
        if (!medalMode || mpReplay != null) { Emit("medal_replay", "null"); return; }
        var baseM = new JArray();
        foreach (var kv in mpRecBaseM) { var a = MpArr(kv.Value); a.Insert(0, kv.Key); baseM.Add(a); }
        var baseP = new JArray();
        foreach (var kv in mpRecBaseP) { var a = MpArr(kv.Value); a.Insert(0, kv.Key); baseP.Add(a); }
        var frames = new JArray();
        foreach (var f in mpRecFrames)
        {
            var fo = new JObject { ["t"] = Mathf.Round((f.t - mpRecBaseT) * 1000f), ["pp"] = R4(f.pp) };
            if (f.m.Count > 0) { var a = new JArray(); foreach (var e in f.m) { var x = MpArr(e.Value); x.Insert(0, e.Key); a.Add(x); } fo["m"] = a; }
            if (f.md.Count > 0) fo["md"] = new JArray(f.md);
            if (f.p.Count > 0) { var a = new JArray(); foreach (var e in f.p) { var x = MpArr(e.Value); x.Insert(0, e.Key); a.Add(x); } fo["p"] = a; }
            if (f.pd.Count > 0) fo["pd"] = new JArray(f.pd);
            if (f.win.Count > 0) fo["w"] = new JArray(f.win);
            frames.Add(fo);
        }
        var info = new JObject();
        foreach (var kv in mpPrizeInfo) info[kv.Key] = new JArray(kv.Value.type ?? "see", kv.Value.rarity ?? "");
        Emit("medal_replay", new JObject { ["v"] = 1, ["pp"] = R4(mpRecBasePP), ["m"] = baseM, ["p"] = baseP, ["info"] = info, ["frames"] = frames });
    }

    // ======================================================================
    // 재생
    // ======================================================================
    class MpReplayObj { public Transform tr; public Vector3 p0, p1; public Quaternion q0, q1; public float t0, t1; }
    JObject mpReplay;
    JArray mpReplayFrames;
    int mpReplayIdx;
    float mpReplayT, mpReplayEndT;
    bool mpReplayEnded;
    readonly Dictionary<int, MpReplayObj> mpReplayM = new Dictionary<int, MpReplayObj>();
    readonly Dictionary<string, MpReplayObj> mpReplayP = new Dictionary<string, MpReplayObj>();
    readonly Dictionary<string, string> mpReplayRarity = new Dictionary<string, string>();
    float mpReplayPP0, mpReplayPP1, mpReplayPPt0, mpReplayPPt1;

    static Vector3 MpV(JArray a, int o) => new Vector3((float)a[o], (float)a[o + 1], (float)a[o + 2]);
    static Quaternion MpQ(JArray a, int o)
    {
        var q = new Quaternion((float)a[o], (float)a[o + 1], (float)a[o + 2], (float)a[o + 3]);
        return q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w < 0.5f ? Quaternion.identity : q.normalized;
    }

    MpReplayObj MpReplaySpawnMedal(Vector3 p, Quaternion q)
    {
        var rb = SpawnMedal(p, q);
        rb.isKinematic = true; rb.detectCollisions = false;
        mpMedals.Remove(rb);
        return new MpReplayObj { tr = rb.transform, p0 = p, p1 = p, q0 = q, q1 = q };
    }
    MpReplayObj MpReplaySpawnPrize(string id, Vector3 p, Quaternion q)
    {
        var type = "see"; var rarity = "";
        var info = mpReplay?["info"]?[id] as JArray;
        if (info != null && info.Count >= 2) { type = (string)info[0] ?? "see"; rarity = (string)info[1] ?? ""; }
        mpReplayRarity[id] = rarity;
        SpawnMedalPrize(id, type, string.IsNullOrEmpty(rarity) ? null : rarity, p, q);
        var pr = medalPrizes[id];
        pr.rb.isKinematic = true; pr.rb.detectCollisions = false;
        medalPrizes.Remove(id); medalPrizeRarity.Remove(id);
        return new MpReplayObj { tr = pr.rb.transform, p0 = p, p1 = p, q0 = q, q1 = q };
    }

    /// {"pp", "m":[[id,x,y,z,qx,qy,qz,qw]], "p":[[id,...]], "info":{id:[type,rarity]}, "frames":[{t(ms),pp,m,md,p,pd,w}]}
    public void JsMedalReplay(string json)
    {
        JObject o;
        try { o = JObject.Parse(json); } catch { Emit("medal_replay_end", "{}"); return; }
        var enter = new JObject { ["base"] = o["base"] ?? "", ["backboard"] = o["backboard"], ["medals"] = new JArray(), ["prizes"] = new JArray(), ["pp"] = o["pp"] ?? 0 };
        JsMedalEnter(enter.ToString(Newtonsoft.Json.Formatting.None));
        // JsMedalEnter 가 씨앗 메달을 깔았으면 지우고 기록된 상태로 채운다
        foreach (var rb in mpMedals) if (rb) Destroy(rb.gameObject);
        mpMedals.Clear();
        mpReplay = o;
        mpReplayFrames = o["frames"] as JArray ?? new JArray();
        mpReplayIdx = -1; mpReplayT = 0f; mpReplayEnded = false;
        mpReplayM.Clear(); mpReplayP.Clear(); mpReplayRarity.Clear();
        if (o["m"] is JArray bm) foreach (var e in bm) { var a = e as JArray; if (a == null || a.Count < 8) continue; mpReplayM[(int)a[0]] = MpReplaySpawnMedal(MpV(a, 1), MpQ(a, 4)); }
        if (o["p"] is JArray bp) foreach (var e in bp) { var a = e as JArray; if (a == null || a.Count < 8) continue; mpReplayP[(string)a[0]] = MpReplaySpawnPrize((string)a[0], MpV(a, 1), MpQ(a, 4)); }
        mpReplayPP0 = mpReplayPP1 = mpPusherPhase = o["pp"] != null ? (float)o["pp"] : 0f;
        mpReplayPPt0 = 0f; mpReplayPPt1 = 0.001f;
        mpReplayEndT = mpReplayFrames.Count > 0 ? (float)mpReplayFrames[mpReplayFrames.Count - 1]["t"] / 1000f : 0f;
        mpCalmUntil = 0f;
    }

    void MpReplayApply(JObject f, float tNow)
    {
        float t1 = (float)f["t"] / 1000f;
        float dur = Mathf.Max(0.02f, t1 - tNow);
        if (f["pp"] != null) { mpReplayPP0 = mpPusherPhase; mpReplayPP1 = (float)f["pp"]; mpReplayPPt0 = tNow; mpReplayPPt1 = tNow + dur; }
        if (f["m"] is JArray m)
            foreach (var e in m)
            {
                var a = e as JArray; if (a == null || a.Count < 8) continue;
                int id = (int)a[0]; var p = MpV(a, 1); var q = MpQ(a, 4);
                if (mpReplayM.TryGetValue(id, out var r)) { r.p0 = r.tr.position; r.q0 = r.tr.rotation; r.p1 = p; r.q1 = q; r.t0 = tNow; r.t1 = tNow + dur; }
                else { var n = MpReplaySpawnMedal(p, q); mpReplayM[id] = n; }
            }
        if (f["md"] is JArray md)
            foreach (var e in md) { int id = (int)e; if (mpReplayM.TryGetValue(id, out var r)) { if (r.tr) Destroy(r.tr.gameObject); mpReplayM.Remove(id); } }
        if (f["p"] is JArray pa)
            foreach (var e in pa)
            {
                var a = e as JArray; if (a == null || a.Count < 8) continue;
                string id = (string)a[0]; var p = MpV(a, 1); var q = MpQ(a, 4);
                if (mpReplayP.TryGetValue(id, out var r)) { r.p0 = r.tr.position; r.q0 = r.tr.rotation; r.p1 = p; r.q1 = q; r.t0 = tNow; r.t1 = tNow + dur; }
                else mpReplayP[id] = MpReplaySpawnPrize(id, p, q);
            }
        if (f["w"] is JArray w)
            foreach (var e in w)
            {
                string id = (string)e;
                mpReplayRarity.TryGetValue(id, out var rarity);
                PlayWinFx(rarity ?? "", true);
                mpTrayFlash = 1.6f;
            }
        if (f["pd"] is JArray pd)
            foreach (var e in pd) { string id = (string)e; if (mpReplayP.TryGetValue(id, out var r)) { if (r.tr) Destroy(r.tr.gameObject); mpReplayP.Remove(id); } }
    }

    /// MedalUpdate 에서 호출 — 재생 중이면 true
    bool MedalReplayTick(float dt)
    {
        if (mpReplay == null) return false;
        mpReplayT += dt;
        // 다음 프레임 목표를 한 프레임 앞서 걸어 두고 그 사이를 보간한다
        while (mpReplayIdx + 1 < mpReplayFrames.Count)
        {
            var nf = mpReplayFrames[mpReplayIdx + 1] as JObject;
            float prevT = mpReplayIdx >= 0 ? (float)mpReplayFrames[mpReplayIdx]["t"] / 1000f : 0f;
            if (mpReplayT < prevT) break;
            mpReplayIdx++;
            MpReplayApply(nf, Mathf.Max(prevT, mpReplayT - dt));
        }
        foreach (var r in mpReplayM.Values) MpReplayLerp(r);
        foreach (var r in mpReplayP.Values) MpReplayLerp(r);
        float u = Mathf.Clamp01((mpReplayT - mpReplayPPt0) / Mathf.Max(0.001f, mpReplayPPt1 - mpReplayPPt0));
        mpPusherPhase = Mathf.Lerp(mpReplayPP0, mpReplayPP1, u);
        if (mpPusher)
        {
            var pPos = new Vector3(0, MP_PUSHER_H / 2 + 0.002f, PusherFaceZ() + MP_PUSHER_DEPTH / 2);
            mpPusher.transform.position = pPos; mpPusher.position = pPos;
        }
        if (!mpReplayEnded && mpReplayT > mpReplayEndT + 1.2f)
        {
            mpReplayEnded = true;
            Emit("medal_replay_end", "{}");
        }
        return true;
    }

    void MpReplayLerp(MpReplayObj r)
    {
        if (!r.tr || r.t1 <= r.t0) return;
        float u = Mathf.Clamp01((mpReplayT - r.t0) / (r.t1 - r.t0));
        r.tr.SetPositionAndRotation(Vector3.Lerp(r.p0, r.p1, u), Quaternion.Slerp(r.q0, r.q1, u));
    }

    void MedalReplayClear()
    {
        mpReplay = null; mpReplayFrames = null;
        mpReplayM.Clear(); mpReplayP.Clear(); mpReplayRarity.Clear();
    }
}
