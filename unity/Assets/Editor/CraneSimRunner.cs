using System;
using System.IO;
using UnityEngine;

public static class CraneSimRunner
{
    public static void Run()
    {
        var a = Environment.GetCommandLineArgs();
        string cfg = null, outp = null;
        for (int i = 0; i < a.Length - 1; i++) { if (a[i] == "-simCfg") cfg = a[i + 1]; if (a[i] == "-simOut") outp = a[i + 1]; }
        var res = CraneGame.SimRunAll(File.ReadAllText(cfg));
        File.WriteAllText(outp, res);
        Physics.simulationMode = SimulationMode.FixedUpdate;
    }

    public static void Shot()
    {
        var a = Environment.GetCommandLineArgs();
        string cfg = null;
        for (int i = 0; i < a.Length - 1; i++) if (a[i] == "-shotCfg") cfg = a[i + 1];
        CraneGame.SimShot(File.ReadAllText(cfg));
        Physics.simulationMode = SimulationMode.FixedUpdate;
    }
}
