using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// 🐾 펫 따라다니기 (2026-12-06)
///  치장실에서 고른 펫(피규어·포켓몬 캡슐·777)이 어깨 대신 바닥에서 주인을 졸졸 따라다닌다.
///  - 주인 왼쪽 뒤가 제자리. 멀수록 빨리 따라오고(살짝 늦게), 움직일 땐 통통 튄다.
///  - 3m 넘게 떨어지면(순간이동·입장 직후) 바로 옆에 나타난다.
///  - 서 있는 피규어가 옆면만 보이지 않게 항상 카메라 쪽을 본다.
///  펫은 주인 몸(body)의 자식이라 옷 갈아입기·퇴장 때 같이 지워진다 → 목록에서 자동 정리.
/// </summary>
public partial class CraneGame
{
    static readonly Vector3 PET_OFFSET = new Vector3(-0.45f, 0f, -0.35f);

    class LbPet { public Transform pet, owner; public Vector3 pos, vel; public float hopT; public bool placed; }
    readonly List<LbPet> lbPets = new List<LbPet>();

    void RegisterPet(Transform pet, Transform owner)
    {
        lbPets.Add(new LbPet { pet = pet, owner = owner });
    }

    void PetTick(float dt)
    {
        if (dt <= 0f) return;
        for (int i = lbPets.Count - 1; i >= 0; i--)
        {
            var p = lbPets[i];
            if (!p.pet || !p.owner) { lbPets.RemoveAt(i); continue; }
            if (!p.pet.gameObject.activeInHierarchy) continue;
            float floorY = p.owner.parent ? p.owner.parent.position.y : 0f;
            // 주인이 보는 방향(수평)만 써서 제자리 계산 (이모트로 몸이 기울어도 흔들리지 않게)
            var fwd = p.owner.forward; fwd.y = 0f;
            if (fwd.sqrMagnitude < 1e-4f) fwd = Vector3.forward;
            var rot = Quaternion.LookRotation(fwd.normalized);
            var ownerPos = p.owner.position; ownerPos.y = floorY;
            var want = ownerPos + rot * PET_OFFSET;
            var cur = p.pos; cur.y = floorY;
            if (!p.placed || (want - cur).magnitude > 3f) { cur = want; p.vel = Vector3.zero; p.placed = true; }
            var prev = cur;
            float d = (want - cur).magnitude;
            if (d > 0.1f) cur = Vector3.MoveTowards(cur, want, Mathf.Max(d * 3.2f, 0.7f) * dt);
            var v = (cur - prev) / dt;
            p.vel = Vector3.Lerp(p.vel, v, 1f - Mathf.Exp(-dt * 10f));
            p.pos = cur;
            float speed = p.vel.magnitude;
            if (speed > 0.15f) p.hopT += dt * (8f + speed * 3f);
            else p.hopT = Mathf.MoveTowards(p.hopT, Mathf.Round(p.hopT / Mathf.PI) * Mathf.PI, dt * 6f);
            float hop = Mathf.Abs(Mathf.Sin(p.hopT)) * 0.08f;
            p.pet.position = cur + Vector3.up * hop;
            // 카메라 쪽을 보되, 움직일 땐 가는 방향으로 살짝 기울임
            Vector3 look = cam ? cam.transform.position - cur : -fwd;
            look.y = 0f;
            if (look.sqrMagnitude > 1e-4f)
            {
                var face = Quaternion.LookRotation(look.normalized);
                float lean = Mathf.Clamp(speed * 6f, 0f, 12f);
                var tilt = speed > 0.15f ? Quaternion.AngleAxis(lean, Vector3.Cross(Vector3.up, p.vel.normalized)) : Quaternion.identity;
                p.pet.rotation = Quaternion.Slerp(p.pet.rotation, tilt * face, 1f - Mathf.Exp(-dt * 10f));
            }
        }
    }
}
