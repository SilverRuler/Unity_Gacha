using Newtonsoft.Json.Linq;
using UnityEngine;
using static GachaConfig;

/// <summary>
/// 피규어 기계별 세팅 (2026-12-06, 2단계)
///  - bridge : 넓은 다리 (기존). 빨간 봉 간격 = 상자 폭 + 여유 → 상자를 옆으로 돌려서 빼기
///  - narrow : 좁은 다리 세로 끼우기. 간격이 상자 폭보다 좁아 돌려서는 안 빠지고, 한쪽 끝을 들어 상자를 세워야 빠진다 (봉 간격만 프로필로 다름)
///  - slope  : 경사 밀기. 앞쪽으로 기운 판 위에 상자가 턱(스토퍼)에 걸려 있다. 앞 끝을 들어 턱을 넘기면 미끄러져 떨어진다
/// 처음 배치(isInitial) 상자는 서버 자세(봉 위 기본 자세) 대신 세팅별 시작 자세로 놓는다.
/// 서버는 그대로 두고, 한 번 움직이면 그때부터는 서버에 저장된 실제 자세를 쓴다.
/// </summary>
public partial class CraneGame
{
    string figSetup = "bridge";
    float slopeDeg = 14f, slopeEdgeZ = 0.30f, slopeEdgeY = 0.78f, slopeStopH = 0.07f, slopeFriction = 0.42f;
    const float SLOPE_BACK_Z = -1.62f, SLOPE_THICK = 0.06f, SLOPE_STOP_T = 0.05f;

    bool IsSlope => !FourProng && figSetup == "slope";

    void ConfigureSetup(JObject o)
    {
        figSetup = (string)o["setup"] ?? "bridge";
        if (o["slope"] is JObject s)
        {
            slopeDeg = F(s["deg"], 14f);
            slopeEdgeZ = F(s["edgeZ"], 0.30f);
            slopeEdgeY = F(s["edgeY"], 0.78f);
            slopeStopH = F(s["stopH"], 0.07f);
            slopeFriction = F(s["friction"], 0.42f);
        }
    }

    // 경사판 좌표계 (Rapier): 판 윗면 앞 모서리 P, 위쪽(뒤)으로 올라가는 방향 u, 판 법선 n
    Quaternion SlopeQ => ThreeEuler(slopeDeg * Mathf.Deg2Rad, 0, 0);
    Vector3 SlopeEdge => new Vector3(0, slopeEdgeY, slopeEdgeZ);
    Vector3 SlopeUp => SlopeQ * Vector3.back;
    Vector3 SlopeN => SlopeQ * Vector3.up;

    void BuildSlopeStage(Transform phys)
    {
        var q = SlopeQ; var P = SlopeEdge; var u = SlopeUp; var n = SlopeN;
        float len = (slopeEdgeZ - SLOPE_BACK_Z) / Mathf.Cos(slopeDeg * Mathf.Deg2Rad);
        const float width = 3.5f;

        // 판 (집게가 닿는 스테이지 층)
        var plateC = P + u * (len / 2f) - n * (SLOPE_THICK / 2f);
        BoxCol(phys, plateC, new Vector3(width / 2f, SLOPE_THICK / 2f, len / 2f), q, slopeFriction, 0f, L_STAGE, "Slope Plate");
        // 턱
        var stopC = P + n * (slopeStopH / 2f) + u * (SLOPE_STOP_T / 2f);
        BoxCol(phys, stopC, new Vector3(width / 2f, slopeStopH / 2f, SLOPE_STOP_T / 2f), q, 0.55f, 0f, L_STAGE, "Slope Stopper");
        // 뒤 벽 (뒤로 넘어가 떨어지는 일 없게)
        float backTopY = slopeEdgeY + (slopeEdgeZ - SLOPE_BACK_Z) * Mathf.Tan(slopeDeg * Mathf.Deg2Rad);
        BoxCol(phys, new Vector3(0, backTopY + 0.5f, SLOPE_BACK_Z - 0.04f), new Vector3(width / 2f, 0.6f, 0.04f), null, 0.3f, 0f, L_STAGE, "Slope Back Wall");

        // 비주얼 (Three 좌표 = Rapier 좌표, Mirror 아래)
        var plateMat = Std("#1e293b", 0.55f, 0.35f);
        var stripeMat = Std("#38bdf8", 0f, 0.5f, "#0ea5e9", 0.8f);
        var stopMat = Std("#f43f5e", 0.1f, 0.5f, "#e11d48", 0.5f);
        var dark = DarkMetal();
        V(stageVis, MeshGen.BoxSingle(width, SLOPE_THICK, len), plateMat, plateC, q, name: "Slope Plate");
        for (int i = 1; i <= 5; i++)
            V(stageVis, MeshGen.BoxSingle(width - 0.1f, 0.004f, 0.025f), stripeMat, P + u * (i * len / 6f) + n * 0.002f, q, name: "Slope Stripe");
        V(stageVis, MeshGen.BoxSingle(width, slopeStopH, SLOPE_STOP_T), stopMat, stopC, q, name: "Slope Stopper");
        V(stageVis, MeshGen.BoxSingle(width, 1.2f, 0.08f), dark, new Vector3(0, backTopY + 0.5f, SLOPE_BACK_Z - 0.04f), name: "Slope Back Wall");
        // 판을 받치는 기둥
        foreach (var sx in new[] { -1.6f, 1.6f })
            foreach (var t in new[] { 0.15f, 0.85f })
            {
                var top = P + u * (t * len) - n * SLOPE_THICK;
                float h = top.y + 1.52f;
                V(stageVis, MeshGen.Cylinder(0.035f, 0.035f, h, 12), Chrome(), new Vector3(sx, top.y - h / 2f, top.z), name: "Slope Post");
            }
    }

    /// 세팅별 처음 자세 (Rapier). bridge/narrow 는 서버 자세 그대로.
    bool SetupStartPose(Vector3 dims, out Vector3 posR, out Quaternion qR)
    {
        posR = Vector3.zero; qR = Quaternion.identity;
        if (!FourProng && figSetup == "narrow")
        {
            // 좁은 다리: 상자 두께(h)가 기본 상자와 달라 서버 기본 높이 대신 봉 위에 딱 맞게
            posR = new Vector3(0, BAR_Y + BAR_RADIUS + 0.01f + dims.y / 2f, 0);
            return true;
        }
        if (!IsSlope) return false;
        // 상자 긴 축(d)을 경사 아래 방향(+z)으로, 앞면이 턱에 닿게
        qR = SlopeQ;
        posR = SlopeEdge + SlopeUp * (SLOPE_STOP_T + 0.01f + dims.z / 2f) + SlopeN * (dims.y / 2f + 0.004f);
        return true;
    }

    /// 집게가 "빨간 봉(경사에서는 턱) 근처"를 찔렀는가 — 효과음 연출용
    bool NearRedBarZ(float z)
    {
        if (IsSlope) return Mathf.Abs(z - slopeEdgeZ) <= 0.22f;
        return Mathf.Abs(z - redBarHalfZ) <= 0.12f || Mathf.Abs(z + redBarHalfZ) <= 0.12f;
    }

    /// 경사: 상자 앞쪽이 턱을 많이 넘어 걸쳐 있으면 "아깝다"
    bool SlopeNearNear(Vector3 pos, Quaternion q, Vector3 dims)
    {
        if (pos.y <= DROP_Y_THRESHOLD) return false;
        float maxZ = float.MinValue;
        for (int sx = -1; sx <= 1; sx += 2)
            for (int sy = -1; sy <= 1; sy += 2)
                for (int sz = -1; sz <= 1; sz += 2)
                    maxZ = Mathf.Max(maxZ, pos.z + (q * new Vector3(sx * dims.x / 2, sy * dims.y / 2, sz * dims.z / 2)).z);
        return maxZ > slopeEdgeZ + 0.28f;
    }
}
