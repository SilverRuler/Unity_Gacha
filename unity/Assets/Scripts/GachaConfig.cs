using UnityEngine;

/// <summary>
/// 기존 Rapier3D 가챠(gacha.ts GACHA_PHYSICS / RapierUfoMachine3D) 상수 — 값은 전부 "Rapier(서버) 좌표" 그대로 둔다.
/// Unity 로 옮길 때는 R()/RQ() 로 변환한다:  Unity(x, y, z) = Rapier(x, y, -z),  쿼터니언 (x, y, z, w) → (-x, -y, z, w)
/// </summary>
public static class GachaConfig
{
    public const float BAR_Y = 0.72f;
    public const float BAR_RADIUS = 0.09f;
    public const float BAR_LENGTH = 3.6f;
    public const float DROP_Y_THRESHOLD = -0.28f;
    public const float CABINET_HALF_X = 1.78f;

    public const float CLAW_HOME_X = -1.36f, CLAW_HOME_Z = 1.42f, CLAW_HOME_Y = 3.24f;
    public const float CLAW_MIN_X = -1.36f, CLAW_MAX_X = 1.36f, CLAW_MIN_Z = -1.18f, CLAW_MAX_Z = 1.42f;
    public const float CLAW_DROP_Y = 1.44f, CLAW_LIFT_Y = 3.04f;
    public const float MOVE_SPEED_X = 0.825f, MOVE_SPEED_Z = 0.625f;

    public const float CLAW_OPEN_ANGLE = 0.72f, CLAW_RELEASE_ANGLE = 0.94f, CLAW_CLOSE_TARGET = -0.05f;

    // 인형 / 밀판
    public const float PLUSH_MOUND_SCALE = 0.75f, PLUSH_FLOOR_Y = 0f, PLUSH_CHUTE_WALL_HEIGHT = 1.55f;
    public const float PLUSH_CHUTE_HOME_X = -1.16f, PLUSH_CHUTE_HOME_Z = 1.06f;
    public const float PUSHER_CAPSULE_RADIUS = 0.165f, PUSHER_CAPSULE_HEIGHT = 0.28f;
    public const float PUSHER_DECK_Y = 0.36f, PUSHER_DECK_FRONT_Z = 0.405f,   /* 12-06 밑판 -20% (0.976→0.405) */ PUSHER_BARRICADE_X = -0.41f, PUSHER_BARRICADE_H = 0.992f;   // 2026-12 요청: 기존 1.24 대비 20% 낮춤
    public const float PUSHER_SLIDER_WIDTH = 1.24f, PUSHER_SLIDER_HEIGHT = 0.26f, PUSHER_SLIDER_DEPTH = 0.90f;
    public const float PUSHER_SLIDER_Z_BACK = -1.50f, PUSHER_SLIDER_Z_FRONT = -0.96f, PUSHER_SLIDER_SPEED = 2.35f;
    public const float PUSHER_DROP_HOME_X = -1.10f, PUSHER_DROP_HOME_Z = -0.74f;
    // 2026-12-03 버그 수정: 조준 중 크레인은 바리케이드(오른쪽 벽) 너머 캡슐 구역에서만 이동 가능.
    // 벽 중심(-0.41) + 0.42 → 벌린 집게 끝(약 0.37)이 벽을 넘어 PUSH판 앞 구역에 닿지 않는 위치
    public const float PUSHER_AIM_MIN_X = PUSHER_BARRICADE_X + 0.42f;
    public const float PUSHER_CHUTE_CENTER_X = -1.10f, PUSHER_CHUTE_CENTER_Z = 1.20f;

    public struct ArmSegment
    {
        public Vector2 pos; public float rotZ; public Vector3 half; public float mass; public bool isTip;
        public ArmSegment(float px, float py, float rz, float hx, float hy, float hz, float m, bool tip)
        { pos = new Vector2(px, py); rotZ = rz; half = new Vector3(hx, hy, hz); mass = m; isTip = tip; }
    }

    /// 피규어: 롱 다이아몬드 2집게
    public static readonly ArmSegment[] ARM_SEGMENTS =
    {
        new ArmSegment( 0.12f,  -0.23f,  0.48f, 0.028f, 0.26f,  0.045f, 0.12f, false),
        new ArmSegment( 0.11f,  -0.68f, -0.53f, 0.026f, 0.256f, 0.052f, 0.12f, false),
        new ArmSegment(-0.105f, -0.91f,  0.03f, 0.082f, 0.025f, 0.072f, 0.09f, true),
    };

    /// 인형/밀판: 컴팩트 스틸 4집게
    public static readonly ArmSegment[] PLUSH_ARM_SEGMENTS =
    {
        new ArmSegment( 0.036f, -0.112f,  0.31f, 0.011f, 0.118f, 0.019f, 0.08f, false),
        new ArmSegment( 0.032f, -0.333f, -0.35f, 0.010f, 0.116f, 0.021f, 0.08f, false),
        new ArmSegment(-0.040f, -0.445f,  0.03f, 0.048f, 0.017f, 0.042f, 0.06f, true),
    };

    // ---- Rapier(서버) <-> Unity 좌표 변환 ----
    public static Vector3 R(float x, float y, float z) => new Vector3(x, y, -z);
    public static Vector3 R(Vector3 p) => new Vector3(p.x, p.y, -p.z);
    public static Quaternion RQ(float x, float y, float z, float w) => new Quaternion(-x, -y, z, w);
    public static Quaternion RQ(Quaternion q) => new Quaternion(-q.x, -q.y, q.z, q.w);
    public static Quaternion RotXr(float a) => RQ(Mathf.Sin(a / 2), 0, 0, Mathf.Cos(a / 2));
    public static float[] ToServerPos(Vector3 p) => new[] { p.x, p.y, -p.z };
    public static float[] ToServerQuat(Quaternion q) => new[] { -q.x, -q.y, q.z, q.w };

    /// Three.js Euler(XYZ) → Quaternion (Three 좌표 그대로, Mirror 노드 아래에서 사용)
    public static Quaternion ThreeEuler(float x, float y, float z) =>
        Quaternion.AngleAxis(x * Mathf.Rad2Deg, Vector3.right) * Quaternion.AngleAxis(y * Mathf.Rad2Deg, Vector3.up) * Quaternion.AngleAxis(z * Mathf.Rad2Deg, Vector3.forward);
}
