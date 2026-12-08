#if UNITY_EDITOR
using System.Collections.Generic;
using System.Text;
using Newtonsoft.Json.Linq;
using UnityEngine;
using static GachaConfig;

/// <summary>
/// 🧪 피규어 크레인 자동 플레이 시뮬레이터 (에디터 전용, 2026-12-06)
///  Unity.exe -batchmode -quit -executeMethod CraneSimRunner.Run -simCfg cfg.json -simOut out.json
///  가상 플레이어가 상자를 보고 조준 → 하강 → 결과. 이긴 판수 / 전체 판수로 "몇 판에 1개"를 잰다.
/// </summary>
public partial class CraneGame
{
    System.Random simRng;
    string phaseLast = "";
    float SimU(float a, float b) => a + (float)simRng.NextDouble() * (b - a);
    float SimN(float sd) { double u1 = 1 - simRng.NextDouble(), u2 = simRng.NextDouble(); return (float)(System.Math.Sqrt(-2 * System.Math.Log(u1)) * System.Math.Cos(2 * System.Math.PI * u2)) * sd; }

    void SimStep(int n)
    {
        for (int i = 0; i < n; i++) { FixedUpdate(); Physics.Simulate(Time.fixedDeltaTime); }
    }

    public JObject SimMachine(JObject conf, JObject item, int turns, int seed, int resetEvery)
    {
        simMode = true; embedded = false;
        simRng = new System.Random(seed);
        UnityEngine.Random.InitState(seed);
        JsConfigure(conf.ToString());
        var rest = new Vector3((float)item["position"][0], (float)item["position"][1], (float)item["position"][2]);
        var restQ = item["quaternion"] is JArray qa && qa.Count == 4 ? new Quaternion((float)qa[0], (float)qa[1], (float)qa[2], (float)qa[3]) : Quaternion.identity;
        Vector3 pos = rest; Quaternion q = restQ;
        int wins = 0, sinceWin = 0, resets = 0;
        var winAt = new List<int>();
        var dropLog = new List<string>();
        var turnLog = new List<string>();
        float w = (float)item["w"], d = (float)item["d"];
        for (int t = 0; t < turns; t++)
        {
            bool initial = Vector3.Distance(pos, rest) < 0.05f && Mathf.Abs(Quaternion.Dot(q, restQ)) > 0.9985f;
            item["position"] = new JArray(pos.x, pos.y, pos.z);
            item["quaternion"] = new JArray(q.x, q.y, q.z, q.w);
            item["isInitial"] = initial;
            JsPrepareTurn(new JArray(item).ToString());

            // 가상 플레이어: 상자의 긴 축(로컬 z) 끝 / 옆 모서리 / 가운데 중 하나를 노림 + 손 오차
            var ax = q * Vector3.right; ax.y = 0; ax = ax.sqrMagnitude < 1e-4f ? Vector3.right : ax.normalized;
            var az = q * Vector3.forward; az.y = 0; az = az.sqrMagnitude < 1e-4f ? Vector3.forward : az.normalized;
            float r = (float)simRng.NextDouble(), lx, lz;
            if (r < 0.45f) { lz = (simRng.NextDouble() < 0.5 ? -1 : 1) * (d / 2 - SimU(0.05f, 0.35f)); lx = SimU(-0.2f, 0.2f); }
            else if (r < 0.8f) { lx = (simRng.NextDouble() < 0.5 ? -1 : 1) * (w / 2 + SimU(-0.12f, 0.1f)); lz = SimU(-d / 2 + 0.1f, d / 2 - 0.1f); }
            else { lx = SimU(-0.15f, 0.15f); lz = SimU(-0.25f, 0.25f); }
            var aim = pos + ax * lx + az * lz;
            float tx = Mathf.Clamp(aim.x + SimN(0.04f), CLAW_MIN_X, CLAW_MAX_X), tz = Mathf.Clamp(aim.z + SimN(0.05f), CLAW_MIN_Z, CLAW_MAX_Z);

            phase = "free_move"; ApplyFreeze();
            for (int k = 0; k < 120 * 12; k++)
            {
                float ex = tx - gantryX, ez = tz - gantryZ;
                fmRight = ex > 0.045f; fmLeft = ex < -0.045f;
                fmDown = ez > 0.045f; fmUp = ez < -0.045f;
                if (!fmRight && !fmLeft && !fmDown && !fmUp) break;
                SimStep(1);
            }
            ResetFreeMove();
            SimStep(70);
            StartDescending();
            Prize pr = null; foreach (var p in prizes.Values) pr = p;
            float maxY = -9f, maxYx = 0f, maxYz = 0f;
            for (int k = 0; k < 120 * 30 && phase != "idle"; k++)
            {
                SimStep(1);
                if (pr != null && pr.rb && pr.rb.position.y > maxY) { maxY = pr.rb.position.y; maxYx = gantryX; maxYz = gantryZ; }
            }
            turnLog.Add($"{maxY:F2}@{phaseLast}");
            phaseLast = "";

            pr = null; foreach (var p in prizes.Values) pr = p;
            sinceWin++;
            bool won = wonSet.Count > 0;
            if (won) { dropLog.Add($"{simLastDrop.x:F2},{simLastDrop.z:F2}|{pos.x:F2},{pos.z:F2}"); wins++; winAt.Add(sinceWin); sinceWin = 0; pos = rest; q = restQ; }
            else if (pr != null && pr.rb)
            {
                var sp = ToServerPos(pr.rb.position); var sq = ToServerQuat(pr.rb.rotation.normalized);
                pos = new Vector3(sp[0], sp[1], sp[2]); q = new Quaternion(sq[0], sq[1], sq[2], sq[3]);
                if (resetEvery > 0 && sinceWin >= resetEvery) { resets++; sinceWin = 0; pos = rest; q = restQ; }
            }
        }
        var wa = new JArray(); foreach (var x in winAt) wa.Add(x);
        return new JObject { ["turns"] = turns, ["wins"] = wins, ["resets"] = resets, ["playsPerWin"] = wins > 0 ? (float)turns / wins : -1f, ["winAt"] = wa, ["drops"] = new JArray(dropLog.ToArray()), ["turnLog"] = new JArray(turnLog.ToArray()) };
    }

    /// 에디터 전용: 기계를 세우고 정면 카메라 화면을 PNG 로 (텍스처·인형 메시는 파일에서 바로 읽음)
    public static void SimShot(string cfgJson)
    {
        var cfg = JObject.Parse(cfgJson);
        Physics.simulationMode = SimulationMode.Script;
        var go = new GameObject("Game");
        var g = go.AddComponent<CraneGame>();
        g.Awake();
        g.simMode = true; g.embedded = false;
        g.simNoRampDamp = (bool?)cfg["noDamp"] ?? false;
        g.JsConfigure(cfg["conf"].ToString());
        g.JsSetItems(cfg["items"].ToString());
        string tex = (string)cfg["texFile"], geo = (string)cfg["geoFile"];
        Mesh mesh = null;
        if (!string.IsNullOrEmpty(geo))
        {
            var o = JObject.Parse(System.IO.File.ReadAllText(geo));
            mesh = MeshGen.FromArrays(o["positions"].ToObject<float[]>(), o["uvs"].ToObject<float[]>(), o["indices"].ToObject<int[]>());
        }
        Texture2D t2 = null;
        if (!string.IsNullOrEmpty(tex)) { t2 = new Texture2D(2, 2); t2.LoadImage(System.IO.File.ReadAllBytes(tex)); }
        foreach (var p in g.prizes.Values)
        {
            if (!p.plushFilter) continue;
            if (mesh) p.plushFilter.sharedMesh = mesh;
            var r = p.plushFilter.GetComponent<MeshRenderer>();
            if (t2 && r) r.sharedMaterial.mainTexture = t2;
        }
        Debug.Log($"[SIMSHOT] prizes={g.prizes.Count} kind={g.kind}");
        if ((string)cfg["phase"] is string ph0) { g.phase = ph0; g.ApplyFreeze(); }
        if ((string)cfg["pinId"] is string pinId && g.prizes.TryGetValue(pinId, out var pin))
        {
            // 끼임 강제 재현: 올라탄 자리에 계속 붙잡아 두다가, 자동 복구가 옮기면 놓아준다
            var hold = R(-1.25f, 0.80f, -1.42f);
            for (int i = 0; i < 400; i++)
            {
                pin = g.prizes[pinId];
                var cur = pin.rb.transform.position;
                if (i > 0 && (cur - hold).magnitude > 0.3f) { Debug.Log($"[PIN] released at step {i} -> {R(cur)}"); break; }
                pin.rb.position = hold; pin.rb.transform.position = hold; pin.rb.linearVelocity = Vector3.zero;
                g.SimStep(1);
            }
        }
        if ((int?)cfg["settleSteps"] is int settle && settle > 0)
        {
            g.SimStep(settle);
            if (cfg["dropItems"] is JArray drops && drops.Count > 0)
            {
                var all = new JArray();
                foreach (var it in (JArray)cfg["items"]) all.Add(it);
                foreach (var it in drops) all.Add(it);
                g.SyncItems(all, false);
            }
        }
        var start0 = new System.Collections.Generic.Dictionary<string, Vector3>();
        foreach (var pz in g.prizes.Values) if (pz.rb) start0[pz.id] = R(pz.rb.position);
        float rampVmax = 0f; int nSteps = (int?)cfg["steps"] ?? 90;
        for (int si = 0; si < nSteps; si++)
        {
            g.SimStep(1);
            foreach (var pz in g.prizes.Values) if (pz.rb && pz.id.StartsWith("ramp_test")) { var q = R(pz.rb.position); if (q.z > PR_Z_FRONT && q.z < PR_Z_FRONT + 0.6f) { var v = pz.rb.linearVelocity; rampVmax = Mathf.Max(rampVmax, new Vector2(v.x, v.z).magnitude); } }
        }
        {
            int fell = 0; float moved = 0f;
            foreach (var pz in g.prizes.Values) if (pz.rb && start0.TryGetValue(pz.id, out var s0))
            {
                var q = R(pz.rb.position);
                if (s0.x < PUSHER_BARRICADE_X && q.y < PUSHER_DECK_Y - 0.25f && s0.y > PUSHER_DECK_Y - 0.1f) fell++;
                if (!pz.id.StartsWith("ramp_test") && s0.x < PUSHER_BARRICADE_X && s0.y > PUSHER_DECK_Y - 0.1f) moved += new Vector2(q.x - s0.x, q.z - s0.z).magnitude;
            }
            Debug.Log($"[PUSHSTAT] fellOffDeck={fell} deckMovedSum={moved:F2} rampLipVmax={rampVmax:F2}");
        }
        foreach (var pz in g.prizes.Values) if (pz.rb) { var q = R(pz.rb.position); if (q.y > 0.6f && q.x < PUSHER_BARRICADE_X) Debug.Log($"[RAISED] {pz.id} {q} kin={pz.rb.isKinematic} phase={g.phase}"); }
        if ((bool?)cfg["cutTest"] ?? false)
        {
            // 컷 바 테스트: 바와 줄의 거리가 offset 이하가 되는 순간마다 CUT (cutCuts 번)
            float off = (float?)cfg["cutOffset"] ?? 0f;
            string zoneWant = (string)cfg["cutZone"] ?? "";
            g.cutHpServer = (float?)cfg["startHp"] ?? 0f; g.CutResetTurn();
            g.phase = "free_move";
            for (int i = 0; i < 120 * 45 && g.phase == "free_move"; i++)
            {
                g.SimStep(1);
                float dx = Mathf.Abs(g.cutBarX - g.CutRopeXZ(g.cutClock).x);
                bool zoneOk = true;
                if (zoneWant != "") { foreach (var pz in g.prizes.Values) if (pz.rb) { var cz = R(pz.rb.position); bool inz = cz.z < CUT_ZONE_Z; zoneOk = zoneWant == "in" ? inz : !inz; } }
                if (zoneOk && dx <= off + 0.005f && dx >= off - 0.03f) g.JsCut("");
            }
            for (int i = 0; i < 120 * 6 && g.phase != "idle"; i++) g.SimStep(1);
            float y = 0; foreach (var p in g.prizes.Values) if (p.rb) y = p.rb.position.y;
            Debug.Log($"[CUTTEST] zone={zoneWant} inZone={g.cutInZone} off={off} cutDone={g.cutDone} won={g.wonSet.Count} dollY={y:F2} phase={g.phase}");
        }
        foreach (var view in new[] { "front", "top" })
        {
            g.camView = view;
            g.ApplyCamera(true);
            var rt = new RenderTexture(1280, 720, 24);
            g.cam.targetTexture = rt; g.cam.aspect = 1280f / 720f;
            g.cam.Render();
            RenderTexture.active = rt;
            var img = new Texture2D(1280, 720, TextureFormat.RGB24, false);
            img.ReadPixels(new Rect(0, 0, 1280, 720), 0, 0); img.Apply();
            System.IO.File.WriteAllBytes(((string)cfg["out"]).Replace(".png", "_" + view + ".png"), img.EncodeToPNG());
            RenderTexture.active = null; g.cam.targetTexture = null;
        }
        Object.DestroyImmediate(go);
    }

    public static string SimRunAll(string cfgJson)
    {
        var cfg = JObject.Parse(cfgJson);
        Physics.simulationMode = SimulationMode.Script;
        var go = new GameObject("Game");
        var g = go.AddComponent<CraneGame>();
        g.Awake();
        var outArr = new JArray();
        int turns = (int?)cfg["turns"] ?? 100, seed = (int?)cfg["seed"] ?? 1, resetEvery = (int?)cfg["resetEvery"] ?? 40;
        foreach (JObject run in cfg["runs"])
        {
            var res = g.SimMachine((JObject)run["conf"], (JObject)run["item"], (int?)run["turns"] ?? turns, seed, resetEvery);
            res["label"] = run["label"];
            outArr.Add(res);
            Debug.Log("[Sim] " + run["label"] + " " + res.ToString(Newtonsoft.Json.Formatting.None));
        }
        Object.DestroyImmediate(go);
        return outArr.ToString();
    }
}
#endif
