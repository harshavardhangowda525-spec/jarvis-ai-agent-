// JARVIS's corner orb on Windows: a glowing particle orb that lives at the bottom-right of the screen,
// listens for "Jarvis", shows a glass card beside it (what you said, the steps it's doing, a Yes / No
// before anything risky, its spoken answer) and plays JARVIS's voice. Built into the same small
// program as JARVIS's hands (hands.cs), driven by the JARVIS helper over stdin / stdout.
// C# 5 (the compiler that ships with Windows): no string interpolation, no ?. operator.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
#if SPEECH
using System.Speech.Recognition;
using System.Speech.Synthesis;
#endif

/** A borderless window drawn with real per-pixel transparency (soft glow over the desktop). */
public class JvLayered : Form {
  [StructLayout(LayoutKind.Sequential)] struct PT { public int x, y; public PT(int a, int b) { x = a; y = b; } }
  [StructLayout(LayoutKind.Sequential)] struct SZ { public int cx, cy; public SZ(int a, int b) { cx = a; cy = b; } }
  [StructLayout(LayoutKind.Sequential, Pack = 1)] struct BLEND { public byte op, flags, alpha, format; }
  [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr hdcDst, ref PT pptDst, ref SZ psize, IntPtr hdcSrc, ref PT pprSrc, int crKey, ref BLEND pblend, int dwFlags);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);

  public JvLayered() { FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual; }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get { CreateParams cp = base.CreateParams; cp.ExStyle |= 0x80000 | 0x80 | 0x08000000; return cp; } // layered, tool window, no activate
  }
  /** Put a 32-bit premultiplied bitmap on screen at (x, y). */
  public void Push(Bitmap bmp, int x, int y) {
    IntPtr screen = GetDC(IntPtr.Zero), mem = CreateCompatibleDC(screen), hb = IntPtr.Zero, old = IntPtr.Zero;
    try {
      hb = bmp.GetHbitmap(Color.FromArgb(0)); old = SelectObject(mem, hb);
      PT dst = new PT(x, y), src = new PT(0, 0); SZ sz = new SZ(bmp.Width, bmp.Height);
      BLEND bl = new BLEND(); bl.op = 0; bl.flags = 0; bl.alpha = 255; bl.format = 1;
      UpdateLayeredWindow(Handle, screen, ref dst, ref sz, mem, ref src, 0, ref bl, 2);
    } finally {
      if (hb != IntPtr.Zero) { SelectObject(mem, old); DeleteObject(hb); }
      DeleteDC(mem); ReleaseDC(IntPtr.Zero, screen);
    }
  }
}

public static class JvOrb {
  public static JvLayered OrbWin, CardWin;
  static System.Windows.Forms.Timer timer;
  static int tick = 0;
  static string state = "idle";
  static double size = 76, sizeT = 76, level = 0, micLevel = 0, flyT = 0, cardAlpha = 0;
  static Color col = Color.FromArgb(103, 232, 249), colT = Color.FromArgb(103, 232, 249);
  static float[] px, py, pz, ps;
  const int N = 900, W = 200; // particles; orb window size (the orb + its glow)
  static readonly Random rnd = new Random();
  public static bool On = false;
  public static volatile bool Hidden = false;
  /** "Jarvis" heard (even mid-word, before the sentence ends): pop up and listen on the very next frame. */
  public static volatile bool Instant = false;
  static bool peekFromHidden = false; static DateTime peekUntil = DateTime.MinValue;
  /** A real wake / command followed: keep it up. */
  public static void Confirmed() { peekFromHidden = false; }

  // the card beside the orb
  static string cMode = "none", cTag = "", cTitle = "", cText = "", cMeta = "";
  static List<string[]> cSteps = new List<string[]>();   // [text, done|now|todo]
  static List<string[]> cButtons = new List<string[]>(); // [id, label, main|stop|plain]
  // pop-ups (Meet scheduled, WhatsApp, CRM, Quotation, Gmail, Payments, Call summary): own header, colour, rows, list
  static string cHead = ""; static Color cAccent = Color.Empty;
  static List<string[]> cRows = new List<string[]>(); // [label, value]
  static List<string> cItems = new List<string>();
  static List<KeyValuePair<RectangleF, string>> hits = new List<KeyValuePair<RectangleF, string>>();
  static bool cWave = false;
  static int cardX, cardY, cardW = 360, cardH = 10;
  const int CARD_MAX = 900;

  static Color StateColor(string s) {
    if (s == "listening") return Color.FromArgb(94, 234, 212);
    if (s == "working" || s == "thinking") return Color.FromArgb(195, 155, 255);
    if (s == "approve") return Color.FromArgb(251, 191, 36);
    if (s == "speaking") return Color.FromArgb(125, 249, 255);
    if (s == "error") return Color.FromArgb(248, 113, 113);
    return Color.FromArgb(103, 232, 249);
  }
  static double StateSize(string s) {
    if (s == "listening") return 102; if (s == "speaking") return 100; if (s == "working" || s == "approve" || s == "thinking") return 96; return 86;
  }
  static string StateTag(string s) {
    if (s == "listening") return "LISTENING"; if (s == "working") return "WORKING"; if (s == "approve") return "NEEDS YOU";
    if (s == "speaking") return "SPEAKING"; if (s == "thinking") return "THINKING"; if (s == "error") return "ATTENTION"; return "JARVIS";
  }

  public static void Start() {
    if (On) return; On = true;
    px = new float[N]; py = new float[N]; pz = new float[N]; ps = new float[N];
    double g = Math.PI * (3 - Math.Sqrt(5));
    for (int i = 0; i < N; i++) { double y = 1 - (i / (double)(N - 1)) * 2, r = Math.Sqrt(1 - y * y), t = g * i; px[i] = (float)(Math.Cos(t) * r); py[i] = (float)y; pz[i] = (float)(Math.Sin(t) * r); ps[i] = (float)rnd.NextDouble(); }
    OrbWin = new JvLayered(); CardWin = new JvLayered();
    OrbWin.Width = W; OrbWin.Height = W; CardWin.Width = cardW; CardWin.Height = 40;
    OrbWin.MouseClick += delegate (object s, MouseEventArgs e) { if (e.Button == MouseButtons.Left) JvOverlay.Emit("orb-click"); else if (e.Button == MouseButtons.Right) JvOverlay.Emit("orb-menu"); };
    OrbWin.MouseDoubleClick += delegate { JvOverlay.Emit("orb-open"); };
    OrbWin.Cursor = Cursors.Hand;
    CardWin.MouseClick += delegate (object s, MouseEventArgs e) {
      foreach (KeyValuePair<RectangleF, string> h in hits) if (h.Key.Contains(e.X, e.Y)) { JvOverlay.Emit("orb-btn\t" + h.Value); return; }
    };
    OrbWin.Show(); CardWin.Show(); CardWin.Visible = false;
    timer = new System.Windows.Forms.Timer(); timer.Interval = 33; timer.Tick += delegate { Frame(); }; timer.Start();
#if SPEECH
    if (Environment.GetEnvironmentVariable("ORB_EARS") == "windows") Ears.Start(); else JvVad.Start("hands-free");
#else
    JvVad.Start("this build has no Windows speech recognition");
#endif
  }

  /** Commands from the JARVIS helper (UI thread). */
  public static bool Handle(string cmd, string[] p) {
    if (cmd == "orb-on") { Start(); if (p.Length > 1 && p[1] == "hidden") Hidden = true; return true; }
    if (cmd == "front" && p.Length > 1) { JvFront.Raise(p[1]); return true; }
    if (!On) return cmd.StartsWith("orb") || cmd == "card" || cmd == "listen" || cmd == "mute" || cmd == "play" || cmd == "stopplay" || cmd == "speak" || cmd == "rec";
    if (cmd == "orb" && p.Length > 1) { state = p[1]; colT = StateColor(state); sizeT = StateSize(state); if (state == "openup") flyT = 0.001; return true; }
    if (cmd == "orb-off") { OrbWin.Hide(); CardWin.Hide(); return true; }
    // asleep: nothing on screen, but the ears keep listening for "Jarvis, wake up"
    if (cmd == "orb-hide") { Hidden = true; return true; }
    if (cmd == "orb-show") { Hidden = false; Confirmed(); if (!OrbWin.Visible) OrbWin.Show(); return true; }
    if (cmd == "card" && p.Length > 1) { SetCard(string.Join("\t", p, 1, p.Length - 1)); return true; }
#if SPEECH
    if (cmd == "listen") { Ears.Listen(); return true; }
    if (cmd == "mute" && p.Length > 1) { Ears.Muted = p[1] == "1"; JvVad.Muted = Ears.Muted; return true; }
#else
    if (cmd == "mute" && p.Length > 1) { JvVad.Muted = p[1] == "1"; return true; }
#endif
    if (cmd == "play" && p.Length > 2) { Voice.Play(p[1], p[2]); return true; }
    if (cmd == "stopplay") { Voice.Stop(); return true; }
    if (cmd == "rec" && p.Length > 1) { if (p[1] == "start") MicRec.Start(false); else MicRec.Stop(); return true; }
    if (cmd == "narrate" && p.Length > 2) { Voice.Speak(p[2], p[1]); return true; }
    if (cmd == "speak" && p.Length > 1) { Voice.Speak(string.Join(" ", p, 1, p.Length - 1)); return true; }
    return cmd == "listen" || cmd == "mute";
  }

  static void SetCard(string json) {
    Dictionary<string, object> d = null;
    try { d = Json.Parse(json) as Dictionary<string, object>; } catch (Exception) { }
    if (d == null) return;
    cMode = S(d, "mode", "none"); cTag = S(d, "tag", ""); cTitle = S(d, "title", ""); cText = S(d, "text", ""); cMeta = S(d, "meta", "");
    cWave = S(d, "wave", "") == "1";
    cSteps.Clear(); cButtons.Clear(); cRows.Clear(); cItems.Clear();
    cHead = S(d, "head", ""); cAccent = Hex(S(d, "accent", ""));
    object o;
    if (d.TryGetValue("rows", out o) && o is List<object>) foreach (object x in (List<object>)o) { Dictionary<string, object> r = x as Dictionary<string, object>; if (r != null && cRows.Count < 6) cRows.Add(new string[] { S(r, "k", ""), S(r, "v", "") }); }
    if (d.TryGetValue("items", out o) && o is List<object>) foreach (object x in (List<object>)o) { string it = Convert.ToString(x); if (!string.IsNullOrEmpty(it) && cItems.Count < 7) cItems.Add(it); }
    if (d.TryGetValue("steps", out o) && o is List<object>) foreach (object x in (List<object>)o) { Dictionary<string, object> s = x as Dictionary<string, object>; if (s != null) cSteps.Add(new string[] { S(s, "t", ""), S(s, "s", "todo") }); }
    if (d.TryGetValue("buttons", out o) && o is List<object>) foreach (object x in (List<object>)o) { Dictionary<string, object> b = x as Dictionary<string, object>; if (b != null) cButtons.Add(new string[] { S(b, "id", ""), S(b, "label", ""), S(b, "kind", "plain") }); }
  }
  static Color Hex(string h) {
    h = (h ?? "").Trim().TrimStart('#');
    if (h.Length != 6) return Color.Empty;
    try { return Color.FromArgb(Convert.ToInt32(h.Substring(0, 2), 16), Convert.ToInt32(h.Substring(2, 2), 16), Convert.ToInt32(h.Substring(4, 2), 16)); } catch (Exception) { return Color.Empty; }
  }
  static string S(Dictionary<string, object> d, string k, string def) { object v; return d.TryGetValue(k, out v) && v != null ? Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) : def; }

  static Color Mix(Color a, Color b, double t) { return Color.FromArgb((int)(a.R + (b.R - a.R) * t), (int)(a.G + (b.G - a.G) * t), (int)(a.B + (b.B - a.B) * t)); }
  static Color A(Color c, double a) { return Color.FromArgb(Math.Max(0, Math.Min(255, (int)(a * 255))), c); }

  static void Frame() {
    tick++;
    if (Instant) {
      Instant = false;
      if (Hidden) { peekFromHidden = true; peekUntil = DateTime.Now.AddSeconds(5); Hidden = false; }
      if (!OrbWin.Visible) OrbWin.Show();
      if (state == "idle" || state == "" || state == "asleep") { state = "listening"; colT = StateColor(state); sizeT = StateSize(state); size = Math.Max(size, sizeT * 0.85); }
    }
    // a false alarm from sleep (the TV said something like "Jarvis"): nothing followed in 5 s → back to sleep
    if (peekFromHidden && DateTime.Now > peekUntil) { peekFromHidden = false; if (state == "listening") { state = "idle"; colT = StateColor(state); sizeT = StateSize(state); Hidden = true; } }
    if (Hidden) { if (OrbWin.Visible) OrbWin.Hide(); if (CardWin.Visible) CardWin.Hide(); return; }
    double t = tick / 30.0;
    col = Mix(col, colT, 0.12);
    size += (sizeT - size) * (state == "listening" ? 0.3 : 0.15);
    if (JvVad.Running) micLevel = JvVad.Level;
#if SPEECH
    else micLevel = Ears.Level;
#endif
    double want = state == "listening" ? Math.Max(0.15, micLevel) : state == "speaking" ? 0.35 + 0.3 * Math.Abs(Math.Sin(t * 7)) * Math.Abs(Math.Sin(t * 2.3)) : state == "working" || state == "thinking" ? 0.18 + 0.1 * Math.Sin(t * 5) : 0.06;
    level += (want - level) * 0.2;
    Rectangle wa = Screen.PrimaryScreen.WorkingArea;
    // where the orb sits: bottom-right, or flying to the centre for "open up"
    double cx = wa.Right - W / 2.0, cy = wa.Bottom - W / 2.0 - 2;
    double scale = 1;
    if (state == "openup") { flyT = Math.Min(1, flyT + 0.05); double e = 1 - Math.Pow(1 - flyT, 3); cx += (wa.Left + wa.Width / 2.0 - cx) * e; cy += (wa.Top + wa.Height / 2.0 - cy) * e; scale = 1 + e * 2.4; }
    else flyT = 0;
    int ow = (int)(W * scale);
    using (Bitmap bmp = new Bitmap(ow, ow, PixelFormat.Format32bppArgb)) {
      using (Graphics gr = Graphics.FromImage(bmp)) { gr.SmoothingMode = SmoothingMode.AntiAlias; gr.TextRenderingHint = TextRenderingHint.AntiAliasGridFit; DrawOrb(gr, ow, size * scale, t); }
      OrbWin.Push(bmp, (int)(cx - ow / 2.0), (int)(cy - ow / 2.0));
    }
    // the card: fades in/out, sits to the left of the orb, bottoms aligned
    double ca = cMode == "none" || state == "openup" ? 0 : 1;
    cardAlpha += (ca - cardAlpha) * 0.2;
    if (cardAlpha < 0.02) { if (CardWin.Visible) CardWin.Hide(); return; }
    if (!CardWin.Visible) CardWin.Show();
    using (Bitmap bmp = new Bitmap(cardW, CARD_MAX, PixelFormat.Format32bppArgb)) {
      using (Graphics gr = Graphics.FromImage(bmp)) { gr.SmoothingMode = SmoothingMode.AntiAlias; gr.TextRenderingHint = TextRenderingHint.ClearTypeGridFit; cardH = DrawCard(gr, t); }
      // never cut outside the canvas (a tall pop-up used to crash the orb here)
      cardH = Math.Max(20, Math.Min(CARD_MAX, cardH));
      using (Bitmap cut = bmp.Clone(new Rectangle(0, 0, cardW, cardH), PixelFormat.Format32bppArgb)) {
        if (cardAlpha < 0.98) FadeBitmap(cut, cardAlpha);
        cardX = (int)(cx - size * 0.88 - 10 - cardW); cardY = (int)(cy + size / 2 + 12 - cardH);
        CardWin.Push(cut, cardX + (int)((1 - cardAlpha) * 18), cardY);
      }
    }
  }

  static void FadeBitmap(Bitmap b, double a) {
    BitmapData d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
    byte[] buf = new byte[d.Stride * b.Height]; Marshal.Copy(d.Scan0, buf, 0, buf.Length);
    for (int i = 3; i < buf.Length; i += 4) buf[i] = (byte)(buf[i] * a);
    Marshal.Copy(buf, 0, d.Scan0, buf.Length); b.UnlockBits(d);
  }

  // the approved corner design: a turning globe of light points, three tilted orbits with moons,
  // turning outer arcs, a ring of sound bars that moves with the voice, and JARVIS across the middle
  static readonly double[][] Rings = { new double[] { 1.4, 1.15, 0.2, 48 }, new double[] { 1.58, -0.5, 0.9, 40 }, new double[] { 1.76, 0.35, -0.6, 56 } };
  static double energy = 0.3;
  static void DrawOrb(Graphics g, int w, double sz, double t) {
    float c = w / 2f; double R = sz * 0.42;
    bool busy = state == "working" || state == "thinking" || state == "approve";
    double target = state == "speaking" ? 1 : busy ? 0.6 : state == "listening" ? 0.45 : 0.22;
    energy += (target - energy) * 0.05;
    double e = energy, voice = state == "speaking" ? Math.Min(1, level * 1.6) : state == "listening" ? micLevel : 0;
    // dark backdrop so it reads on any wallpaper or window
    using (GraphicsPath hp = new GraphicsPath()) {
      float hr = (float)(R * 2.25); hp.AddEllipse(c - hr, c - hr, hr * 2, hr * 2);
      using (PathGradientBrush pb = new PathGradientBrush(hp)) {
        ColorBlend cb = new ColorBlend(3);
        cb.Colors = new Color[] { Color.FromArgb(0, 2, 12, 18), Color.FromArgb(120, 2, 12, 18), Color.FromArgb(215, 2, 12, 18) };
        cb.Positions = new float[] { 0f, 0.45f, 1f }; pb.InterpolationColors = cb; g.FillPath(pb, hp);
      }
    }
    // core glow, brighter with the voice
    using (GraphicsPath cp = new GraphicsPath()) {
      float cr = (float)(R * 1.25); cp.AddEllipse(c - cr, c - cr, cr * 2, cr * 2);
      using (PathGradientBrush pb = new PathGradientBrush(cp)) { pb.CenterColor = A(col, 0.32 + voice * 0.35); pb.SurroundColors = new Color[] { A(col, 0) }; g.FillPath(pb, cp); }
    }
    Color hot = Mix(col, Color.White, 0.55);
    // the globe
    double ry = t * (0.18 + e * 0.25 + (busy ? 0.6 : 0)), rx = 0.38 + Math.Sin(t * 0.3) * 0.12;
    double cyr = Math.Cos(ry), syr = Math.Sin(ry), cxr = Math.Cos(rx), sxr = Math.Sin(rx);
    using (SolidBrush b = new SolidBrush(col)) {
      for (int i = 0; i < N; i++) {
        double x0 = px[i], y0 = py[i], z0 = pz[i];
        double wave = Math.Sin(y0 * 6 + t * 4) * Math.Cos(x0 * 5 - t * 3) * (0.03 + voice * 0.16 * e) + Math.Sin(ps[i] * 40 + t * 2) * 0.012;
        double k = 1 + wave, x = x0 * k, y = y0 * k, z = z0 * k;
        double x1 = x * cyr - z * syr, z1 = x * syr + z * cyr, y1 = y * cxr - z1 * sxr, z2 = y * sxr + z1 * cxr;
        double pr = 3 / (3 + z2), d = Math.Max(0, Math.Min(1, (1 - z2) / 2));
        b.Color = A(Mix(col, hot, d), 0.25 + d * 0.75);
        float sd = (float)Math.Max(0.8, (0.6 + d * 1.6) * R / 42.0 * 1.3);
        g.FillRectangle(b, (float)(c + x1 * R * pr - sd / 2), (float)(c + y1 * R * pr - sd / 2), sd, sd);
      }
      // three tilted orbits, each with a few brighter moons
      for (int r = 0; r < Rings.Length; r++) {
        double rr = Rings[r][0] * R, tl = Rings[r][1], tw = Rings[r][2]; int n = (int)Rings[r][3];
        for (int j = 0; j < n; j++) {
          double ang = j / (double)n * Math.PI * 2 + t * (0.25 + e * 0.5 + (busy ? 1 : 0)) * (r % 2 == 1 ? -1 : 1);
          double qx = Math.Cos(ang) * rr, qz = Math.Sin(ang) * rr;
          double qy1 = -qz * Math.Sin(tl), qz1 = qz * Math.Cos(tl);
          double qx1 = qx * Math.Cos(tw) - qy1 * Math.Sin(tw), qy2 = qx * Math.Sin(tw) + qy1 * Math.Cos(tw);
          double kk = 3 / (3 + qz1 / R), dd = (1 - qz1 / rr) / 2;
          float ds = (float)((j % 13 == 0 ? 2.2 : 1.0) * (0.7 + dd * 0.8) * 1.1);
          b.Color = A(hot, 0.2 + dd * 0.7);
          g.FillEllipse(b, (float)(c + qx1 * kk - ds), (float)(c + qy2 * kk - ds), ds * 2, ds * 2);
        }
      }
    }
    // turning outer arcs
    for (int q = 0; q < 3; q++) {
      float rad = (float)(R * (1.9 + q * 0.08)); double st = (t * (q % 2 == 1 ? -0.4 : 0.3) * (busy ? 3 : 1) + q) * 180 / Math.PI;
      using (Pen p = new Pen(A(hot, 0.5 - q * 0.12), q == 0 ? 1.4f : 0.8f)) {
        p.StartCap = p.EndCap = LineCap.Round;
        for (int s2 = 0; s2 < 3; s2++) g.DrawArc(p, c - rad, c - rad, rad * 2, rad * 2, (float)(st + s2 * 120), (float)((0.7 + q * 0.15) * 180 / Math.PI));
      }
    }
    // the ring of sound bars
    using (Pen p = new Pen(A(hot, 0.6), 1.1f)) {
      int bars = 56; double r0 = R * 1.72, top = R / 42.0 * 12;
      for (int bi = 0; bi < bars; bi++) {
        double an = bi / (double)bars * Math.PI * 2;
        double amp = state == "speaking" ? 1.5 + Math.Abs(Math.Sin(bi * 0.7 + t * 11) * Math.Cos(bi * 0.23 - t * 5)) * top * (0.35 + voice)
          : busy ? 2 + 1.5 * Math.Sin(bi * 0.5 + t * 8) : state == "listening" ? 1.2 + micLevel * top * Math.Abs(Math.Sin(bi + t * 6)) : 1 + 0.6 * Math.Sin(bi + t * 2);
        amp = Math.Min(top, Math.Max(0.6, amp));
        g.DrawLine(p, (float)(c + Math.Cos(an) * r0), (float)(c + Math.Sin(an) * r0), (float)(c + Math.Cos(an) * (r0 + amp)), (float)(c + Math.Sin(an) * (r0 + amp)));
      }
    }
    // JARVIS across the middle, with a light sweeping over it
    if (state != "openup" || flyT < 0.2) {
      float fs = (float)Math.Max(6.5, R * 0.2);
      using (Font f = new Font("Bahnschrift SemiBold", fs, FontStyle.Bold, GraphicsUnit.Pixel)) {
        string word = Spaced("JARVIS"); SizeF m = g.MeasureString(word, f);
        float tx = c - m.Width / 2, ty = c - m.Height / 2;
        using (SolidBrush sh = new SolidBrush(Color.FromArgb(170, 0, 0, 0))) g.DrawString(word, f, sh, tx + 0.8f, ty + 0.8f);
        float sweep = (float)(((t * 0.25) % 1.0) * (m.Width * 2) - m.Width * 0.5);
        using (LinearGradientBrush lb = new LinearGradientBrush(new RectangleF(tx + sweep - m.Width * 0.3f, ty, m.Width * 0.6f, m.Height), A(hot, 0.95), A(hot, 0.95), 0f)) {
          ColorBlend cb = new ColorBlend(3); cb.Colors = new Color[] { A(hot, 0.92), Color.White, A(hot, 0.92) }; cb.Positions = new float[] { 0f, 0.5f, 1f };
          lb.InterpolationColors = cb; lb.WrapMode = WrapMode.TileFlipX;
          g.DrawString(word, f, lb, tx, ty);
        }
      }
    }
  }
  static string Spaced(string s) { StringBuilder b = new StringBuilder(); foreach (char ch in s) { b.Append(ch); b.Append(' '); } return b.ToString().TrimEnd(); }

  static int DrawCard(Graphics g, double t) {
    hits.Clear();
    Color cy = cAccent.IsEmpty ? Color.FromArgb(103, 232, 249) : cAccent, soft = Mix(cy, Color.White, 0.45);
    bool pop = cMode == "popup";
    float pad = 16, y = 14, inner = cardW - pad * 2;
    // measure first (height depends on the text), then paint the glass behind it
    using (Font fH = new Font("Segoe UI", 7.2f, FontStyle.Bold)) using (Font fT = new Font("Segoe UI Light", 11f)) using (Font fS = new Font("Segoe UI", 9f)) using (Font fM = new Font("Segoe UI", 8f)) using (Font fB = new Font("Segoe UI", 8.5f, FontStyle.Bold)) {
      float h = 14 + 18;
      if (cMeta != "") h += g.MeasureString(cMeta, fM, (int)inner).Height + 4;
      if (cTitle != "") using (Font fP0 = new Font("Segoe UI Semibold", pop ? 11f : 9f)) h += g.MeasureString(cTitle, pop ? fP0 : fS, (int)inner).Height + 6;
      foreach (string[] r in cRows) h += g.MeasureString(r[1], fS, (int)(inner - 78)).Height + 5;
      if (cRows.Count > 0) h += 6;
      foreach (string it in cItems) h += g.MeasureString(it, fS, (int)(inner - 18)).Height + 4;
      if (cItems.Count > 0) h += 6;
      if (cText != "") h += g.MeasureString(cText, cMode == "approve" || pop ? fS : fT, (int)(inner - (cMode == "approve" ? 20 : 0))).Height + (cMode == "approve" ? 18 : 6);
      h += cSteps.Count * 21;
      if (cWave) h += 32;
      if (cMode == "working") h += 12;
      if (cButtons.Count > 0) h += 40;
      int H = (int)Math.Ceiling(h + 8);
      // glass panel with cut corners
      using (GraphicsPath p = new GraphicsPath()) {
        p.AddLines(new PointF[] { new PointF(0, 0), new PointF(cardW - 15, 0), new PointF(cardW - 1, 14), new PointF(cardW - 1, H - 1), new PointF(14, H - 1), new PointF(0, H - 15) }); p.CloseFigure();
        using (LinearGradientBrush lb = new LinearGradientBrush(new Rectangle(0, 0, cardW, H), Color.FromArgb(225, 10, 40, 60), Color.FromArgb(232, 3, 12, 22), 60f)) g.FillPath(lb, p);
        using (Pen bp = new Pen(A(cy, 0.32), 1f)) g.DrawPath(bp, p);
        // a light tracing the border
        float per = 2 * (cardW + H), pos = (float)((t * 160) % per);
        PointF a = Along(pos, H), b2 = Along((pos + 70) % per, H);
        using (Pen tp = new Pen(A(soft, 0.9), 1.6f)) g.DrawLine(tp, a, Along((pos + 35) % per, H));
        using (Pen tp2 = new Pen(A(soft, 0.45), 1.2f)) g.DrawLine(tp2, Along((pos + 35) % per, H), b2);
      }
      // header: blinking dot, title, tag
      bool blink = (tick / 18) % 2 == 0;
      using (SolidBrush db = new SolidBrush(A(cy, blink ? 1 : 0.25))) g.FillEllipse(db, pad, y + 3, 5, 5);
      string head = cHead != "" ? cHead : cMode == "listening" ? "LISTENING" : cMode == "working" ? "ON YOUR LAPTOP" : cMode == "approve" ? "APPROVAL NEEDED" : cMode == "speaking" ? "JARVIS" : cMode == "thinking" ? "THINKING" : "JARVIS";
      using (SolidBrush hb = new SolidBrush(A(soft, 0.85))) g.DrawString(Spaced(head), fH, hb, pad + 12, y);
      if (cTag != "") {
        string tg = Spaced(cTag.ToUpperInvariant()); SizeF m = g.MeasureString(tg, fH);
        using (Pen tp = new Pen(A(cy, 0.35))) g.DrawRectangle(tp, cardW - pad - m.Width - 6, y - 2, m.Width + 6, m.Height + 2);
        using (SolidBrush hb = new SolidBrush(A(soft, 0.8))) g.DrawString(tg, fH, hb, cardW - pad - m.Width - 3, y - 1);
      }
      y += 22;
      if (cMeta != "") { using (SolidBrush mb = new SolidBrush(Color.FromArgb(130, 255, 255, 255))) { RectangleF r = new RectangleF(pad, y, inner, 200); g.DrawString(cMeta, fM, mb, r); y += g.MeasureString(cMeta, fM, (int)inner).Height + 4; } }
      if (cTitle != "") { using (Font fP = new Font("Segoe UI Semibold", pop ? 11f : 9f)) using (SolidBrush wb = new SolidBrush(Color.FromArgb(235, 255, 255, 255))) { g.DrawString(cTitle, pop ? fP : fS, wb, new RectangleF(pad, y, inner, 200)); y += g.MeasureString(cTitle, pop ? fP : fS, (int)inner).Height + 6; } }
      if (cRows.Count > 0) {
        foreach (string[] r in cRows) {
          float rh = g.MeasureString(r[1], fS, (int)(inner - 78)).Height;
          using (SolidBrush kb = new SolidBrush(A(soft, 0.75))) g.DrawString(r[0].ToUpperInvariant(), fH, kb, pad, y + 2);
          using (SolidBrush vb = new SolidBrush(Color.FromArgb(240, 255, 255, 255))) g.DrawString(r[1], fS, vb, new RectangleF(pad + 78, y, inner - 78, rh + 2));
          y += rh + 5;
        }
        using (Pen sep = new Pen(A(cy, 0.18))) g.DrawLine(sep, pad, y + 2, pad + inner, y + 2);
        y += 6;
      }
      if (cItems.Count > 0) {
        foreach (string it in cItems) {
          float ih = g.MeasureString(it, fS, (int)(inner - 18)).Height;
          using (Pen ip = new Pen(A(cy, 0.9), 1.3f)) g.DrawRectangle(ip, pad + 1, y + 4, 8, 8);
          using (SolidBrush ib = new SolidBrush(Color.FromArgb(230, 255, 255, 255))) g.DrawString(it, fS, ib, new RectangleF(pad + 18, y, inner - 18, ih + 2));
          y += ih + 4;
        }
        y += 6;
      }
      if (cText != "") {
        if (cMode == "approve") {
          float th = g.MeasureString(cText, fS, (int)(inner - 20)).Height;
          using (SolidBrush qb = new SolidBrush(A(cy, 0.08))) g.FillRectangle(qb, pad, y, inner, th + 14);
          using (Pen qp = new Pen(cy, 2f)) g.DrawLine(qp, pad + 1, y, pad + 1, y + th + 14);
          using (SolidBrush wb = new SolidBrush(Color.White)) g.DrawString(cText, fS, wb, new RectangleF(pad + 12, y + 7, inner - 20, th + 4));
          y += th + 18;
        } else if (pop) {
          float th = g.MeasureString(cText, fS, (int)inner).Height;
          using (SolidBrush wb = new SolidBrush(Color.FromArgb(190, 255, 255, 255))) g.DrawString(cText, fS, wb, new RectangleF(pad, y, inner, th + 4));
          y += th + 6;
        } else {
          float th = g.MeasureString(cText, fT, (int)inner).Height;
          using (SolidBrush wb = new SolidBrush(Color.White)) g.DrawString(cText, fT, wb, new RectangleF(pad, y, inner, th + 4));
          if (cMode == "listening" && blink) using (SolidBrush caret = new SolidBrush(soft)) g.FillRectangle(caret, pad + Math.Min(inner - 4, g.MeasureString(cText, fT).Width), y + th - 19, 2, 15);
          y += th + 6;
        }
      }
      foreach (string[] st in cSteps) {
        Color sc = st[1] == "done" ? Color.FromArgb(220, 255, 255, 255) : st[1] == "now" ? Color.White : Color.FromArgb(130, 255, 255, 255);
        if (st[1] == "done") { using (SolidBrush cb2 = new SolidBrush(cy)) g.FillEllipse(cb2, pad, y + 3, 12, 12); using (Pen ck = new Pen(Color.FromArgb(1, 19, 28), 1.6f)) { g.DrawLine(ck, pad + 3, y + 9, pad + 5.5f, y + 11.5f); g.DrawLine(ck, pad + 5.5f, y + 11.5f, pad + 9.5f, y + 6); } }
        else if (st[1] == "now") { using (Pen sp = new Pen(soft, 1.6f)) g.DrawArc(sp, pad, y + 3, 12, 12, (float)(t * 360 % 360), 270); }
        else using (Pen sp = new Pen(A(cy, 0.45), 1f)) g.DrawEllipse(sp, pad, y + 3, 12, 12);
        using (SolidBrush sb = new SolidBrush(sc)) g.DrawString(st[0], fS, sb, new RectangleF(pad + 20, y + 1, inner - 20, 18), new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap });
        y += 21;
      }
      if (cMode == "working") {
        float bw = inner * 0.4f, bx = pad + (float)(((t * 0.75) % 1.4 - 0.2) * inner);
        using (LinearGradientBrush pb = new LinearGradientBrush(new RectangleF(bx - 1, y + 4, bw + 2, 2), A(cy, 0), A(cy, 0), 0f)) {
          ColorBlend cb3 = new ColorBlend(3); cb3.Colors = new Color[] { A(cy, 0), cy, A(cy, 0) }; cb3.Positions = new float[] { 0, 0.5f, 1 }; pb.InterpolationColors = cb3;
          g.SetClip(new RectangleF(pad, y, inner, 10)); g.FillRectangle(pb, bx, y + 4, bw, 2); g.ResetClip();
        }
        y += 12;
      }
      if (cWave) {
        int bars = 30; float bwd = inner / bars;
        using (SolidBrush wb = new SolidBrush(A(cy, 0.85)))
          for (int i = 0; i < bars; i++) {
            double v = 0.15 + (0.25 + level) * Math.Abs(Math.Sin(t * 6 + i * 0.9)) * Math.Sin((i + 1.0) / (bars + 1) * Math.PI);
            float bh = (float)Math.Max(2, Math.Min(26, v * 26));
            g.FillRectangle(wb, pad + i * bwd + 1, y + 13 - bh / 2, bwd - 3, bh);
          }
        y += 32;
      }
      if (cButtons.Count > 0) {
        float bx = pad; y += 6;
        foreach (string[] b in cButtons) {
          SizeF m = g.MeasureString(b[1], fB); RectangleF r = new RectangleF(bx, y, m.Width + 22, 26);
          Color fill = b[2] == "main" ? cy : b[2] == "stop" ? Color.FromArgb(30, 251, 113, 133) : A(cy, 0.07);
          Color line = b[2] == "stop" ? Color.FromArgb(140, 251, 113, 133) : A(cy, 0.45);
          Color txt = b[2] == "main" ? Color.FromArgb(1, 19, 28) : b[2] == "stop" ? Color.FromArgb(254, 205, 211) : Color.FromArgb(207, 250, 254);
          using (SolidBrush fb = new SolidBrush(fill)) g.FillRectangle(fb, r);
          using (Pen lp = new Pen(line)) g.DrawRectangle(lp, r.X, r.Y, r.Width, r.Height);
          using (SolidBrush tb = new SolidBrush(txt)) g.DrawString(b[1], fB, tb, r.X + 11, r.Y + 5);
          hits.Add(new KeyValuePair<RectangleF, string>(r, b[0]));
          bx += r.Width + 8;
        }
        y += 34;
      }
      return H;
    }
  }
  static PointF Along(float d, int H) {
    float w = cardW - 1, h = H - 1;
    if (d < w) return new PointF(d, 0); d -= w;
    if (d < h) return new PointF(w, d); d -= h;
    if (d < w) return new PointF(w - d, h); d -= w;
    return new PointF(0, Math.Max(0, h - d));
  }
}

/**
 * The orb's recorder: what you say after "Jarvis" / a click is recorded here (16 kHz WAV) and read by
 * JARVIS's own speech-to-text (far better with Indian English than Windows' dictation).
 * auto: stops by itself ~1.2 s after you stop talking (it watches the mic level), gives up if you say
 * nothing for 6 s; at most 10 s. Without Windows speech recognition there's no level: click again to stop.
 */
/** "Jarvis, open up": bring the dashboard window to the front, maximised, without a click on the taskbar. */
public static class JvFront {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static void Raise(string title) {
    Thread th = new Thread(delegate () {
      DateTime until = DateTime.Now.AddSeconds(12);
      string want = title.ToLowerInvariant();
      while (DateTime.Now < until) {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate (IntPtr h, IntPtr l) {
          if (!IsWindowVisible(h)) return true;
          StringBuilder sb = new StringBuilder(512); GetWindowText(h, sb, 512);
          string t = sb.ToString().ToLowerInvariant();
          if (t.Length == 0 || t.IndexOf(want) < 0) return true;
          uint pid; GetWindowThreadProcessId(h, out pid);
          string name = "";
          try { name = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant(); } catch (Exception) { }
          if (name == "msedge" || name == "chrome" || name == "brave" || name == "firefox" || name == "opera") { found = h; return false; }
          return true;
        }, IntPtr.Zero);
        if (found != IntPtr.Zero) {
          // a tap of Alt lets this program hand the focus over (Windows blocks focus changes from background apps otherwise)
          keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
          ShowWindow(found, 3); BringWindowToTop(found); SetForegroundWindow(found);
          return;
        }
        Thread.Sleep(300);
      }
    });
    th.IsBackground = true; th.Start();
  }
}

public static class MicRec {
  [DllImport("winmm.dll", CharSet = CharSet.Unicode)] static extern int mciSendString(string cmd, StringBuilder ret, int len, IntPtr cb);
  static volatile bool on = false;
  static bool auto = false, heardVoice = false;
  static DateTime started, lastLoud;
  static System.Windows.Forms.Timer tick;
  public static bool On { get { return on; } }
  static void Ui(MethodInvoker f) {
    JvLayered w = JvOrb.OrbWin;
    if (w != null && w.IsHandleCreated && w.InvokeRequired) w.BeginInvoke(f); else f();
  }
  public static void Start(bool autoStop) { Ui(delegate { StartUi(autoStop); }); }
  public static void Stop() { Ui(delegate { StopUi(true); }); }
  static double Level() {
    if (JvVad.Running) return JvVad.Level;
#if SPEECH
    return Ears.Level;
#else
    return 0;
#endif
  }
  static void StartUi(bool autoStop) {
    if (on) return;
    mciSendString("close jvrec", null, 0, IntPtr.Zero);
    if (mciSendString("open new type waveaudio alias jvrec", null, 0, IntPtr.Zero) != 0) { JvOverlay.Emit("rec-done\terror"); return; }
    mciSendString("set jvrec time format ms bitspersample 16 channels 1 samplespersec 16000 bytespersec 32000 alignment 2", null, 0, IntPtr.Zero);
    if (mciSendString("record jvrec", null, 0, IntPtr.Zero) != 0) { mciSendString("close jvrec", null, 0, IntPtr.Zero); JvOverlay.Emit("rec-done\terror"); return; }
    on = true; auto = autoStop; heardVoice = false; started = lastLoud = DateTime.Now;
    if (tick == null) { tick = new System.Windows.Forms.Timer(); tick.Interval = 100; tick.Tick += delegate { Tick(); }; }
    tick.Start();
  }
  static void Tick() {
    if (!on) { tick.Stop(); return; }
    DateTime now = DateTime.Now;
    double secs = (now - started).TotalSeconds;
    if (Level() > 0.12) { heardVoice = true; lastLoud = now; }
    if (secs >= 10) { StopUi(true); return; }
    if (!auto) return;
    if (!heardVoice && secs >= 6) { StopUi(false); JvOverlay.Emit("listen-timeout"); return; }
    if (heardVoice && secs > 1.0 && (now - lastLoud).TotalMilliseconds > 1200) StopUi(true);
  }
  static void StopUi(bool send) {
    if (!on) return;
    on = false; if (tick != null) tick.Stop();
    string file = Path.Combine(Path.GetTempPath(), "jarvis-orb-rec-" + Guid.NewGuid().ToString("N") + ".wav");
    string audio = "";
    try {
      mciSendString("stop jvrec", null, 0, IntPtr.Zero);
      if (send) mciSendString("save jvrec \"" + file + "\"", null, 0, IntPtr.Zero);
      mciSendString("close jvrec", null, 0, IntPtr.Zero);
      if (send && File.Exists(file)) { audio = Convert.ToBase64String(File.ReadAllBytes(file)); }
      if (File.Exists(file)) File.Delete(file);
    } catch (Exception) { }
    JvOverlay.Emit("rec-done");
    if (audio.Length > 0) JvOverlay.Emit("heard\t\t" + audio);
  }
}

/** JARVIS's voice on the laptop: plays the MP3 / WAV the helper downloaded, then says "played". */
public static class Voice {
  [DllImport("winmm.dll", CharSet = CharSet.Unicode)] static extern int mciSendString(string cmd, StringBuilder ret, int len, IntPtr cb);
  static readonly object gate = new object();
  static volatile int generation;
  public static void Stop() {
    unchecked { generation++; } // commands are read serially by the helper
    try { mciSendString("stop jvvoice", null, 0, IntPtr.Zero); } catch (Exception) { }
  }
  static void Run(string id, Func<int, bool> output) {
    int turn = generation;
    Thread th = new Thread(delegate () {
      bool ok = false;
      lock (gate) {
        if (turn == generation) {
          JvVad.Talking = true;
#if SPEECH
          bool muted = Ears.Muted;
          Ears.Muted = true;
#endif
          try { ok = output(turn); } catch (Exception) { ok = false; }
          finally {
            if (ok) Thread.Sleep(200);
            JvVad.Talking = false;
#if SPEECH
            Ears.Muted = muted || JvVad.Muted;
#endif
          }
        }
      }
      if (id != null) JvOverlay.Emit("played\t" + id + (turn != generation ? "\tcancelled" : ok ? "" : "\terror"));
    });
    th.IsBackground = true; th.Start();
  }
  public static void Play(string id, string path) {
    Run(id, delegate(int turn) {
      string full = Path.GetFullPath(path), tmp = Path.GetFullPath(Path.GetTempPath());
      if (!full.StartsWith(tmp, StringComparison.OrdinalIgnoreCase) || !Path.GetFileName(full).StartsWith("jarvis-orb-") || !File.Exists(full)) return false;
      string driver = Path.GetExtension(full).ToLowerInvariant() == ".wav" ? "waveaudio" : "mpegvideo";
      mciSendString("close jvvoice", null, 0, IntPtr.Zero);
      if (mciSendString("open \"" + full + "\" type " + driver + " alias jvvoice", null, 0, IntPtr.Zero) != 0) return false;
      try {
        if (turn != generation || mciSendString("play jvvoice", null, 0, IntPtr.Zero) != 0) return false;
        JvOverlay.Emit("playing\t" + id);
        StringBuilder mode = new StringBuilder(64);
        for (int i = 0; i < 3000 && turn == generation; i++) {
          Thread.Sleep(40);
          if (mciSendString("status jvvoice mode", mode, mode.Capacity, IntPtr.Zero) != 0) return false;
          if (mode.ToString() == "stopped") return true;
        }
        return false;
      } finally { mciSendString("close jvvoice", null, 0, IntPtr.Zero); }
    });
  }
  // Windows SAPI is independent of the optional System.Speech recognition assembly.
  public static void Speak(string text, string id = null) {
    Run(id, delegate(int turn) {
      Type type = Type.GetTypeFromProgID("SAPI.SpVoice");
      if (type == null || turn != generation) return false;
      object voice = Activator.CreateInstance(type);
      try {
        var invoke = System.Reflection.BindingFlags.InvokeMethod;
        type.InvokeMember("Speak", invoke, null, voice, new object[] { text, 17 }); // asynchronous, plain text
        if (id != null) JvOverlay.Emit("playing\t" + id);
        for (int i = 0; i < 2400 && turn == generation; i++) {
          if ((bool)type.InvokeMember("WaitUntilDone", invoke, null, voice, new object[] { 50 })) return true;
        }
        type.InvokeMember("Speak", invoke, null, voice, new object[] { "", 3 }); // purge
        return false;
      } finally { Marshal.FinalReleaseComObject(voice); }
    });
  }
}

#if SPEECH
/**
 * The orb's ears: Windows' own offline speech recognition listens for "Jarvis". "Jarvis open up"
 * opens the dashboard; "Jarvis, <anything>" (or "Jarvis" then a sentence) sends that recording to
 * the helper, which turns it into words with JARVIS's speech-to-text. Nothing is recorded
 * or sent until you say "Jarvis" (or click the orb).
 */
public static class Ears {
  static SpeechRecognitionEngine eng;
  static Grammar gOpen, gWake, gCmd, gDict, gSummon;
  static System.Threading.Timer timeout;
  public static volatile bool Muted = false;
  public static double Level = 0;
  static volatile bool waiting = false;
  static System.Threading.Timer watchdog;
  static DateTime lastAudio = DateTime.Now;
  static SpeechRecognitionEngine amb;
  static DateTime lastHint = DateTime.MinValue;
  static readonly object gate = new object();

  /** Start recognition again (it must never stay off). Already running = nothing happens. */
  static void Resume() {
    lock (gate) {
      try { eng.SetInputToDefaultAudioDevice(); } catch (Exception) { }
      try { eng.RecognizeAsync(RecognizeMode.Multiple); lastAudio = DateTime.Now; } catch (Exception) { }
    }
  }
  /** No sound level at all for a while = the mic went away or recognition stalled: start again. */
  static void Watch() {
    if (eng == null || MicRec.On) return;
    if ((DateTime.Now - lastAudio).TotalSeconds < 20) return;
    try { eng.RecognizeAsyncCancel(); } catch (Exception) { }
    Thread.Sleep(600);
    Resume();
    JvOverlay.Emit("ears\trestarted");
  }

  /** Always-on memory: a second recognizer writes down what it hears (not "Jarvis …" commands), so JARVIS knows what was said. */
  static void StartAmbient(RecognizerInfo pick) {
    if (Environment.GetEnvironmentVariable("ORB_AMBIENT") == "off") return;
    try {
      amb = new SpeechRecognitionEngine(pick);
      amb.SetInputToDefaultAudioDevice();
      amb.LoadGrammar(new DictationGrammar());
      amb.SpeechRecognized += delegate (object s, SpeechRecognizedEventArgs e) {
        if (Muted || MicRec.On) return;
        string t = e.Result.Text;
        if (e.Result.Confidence < 0.3f || e.Result.Words.Count < 3) return;
        if (t.ToLowerInvariant().IndexOf("jarvis") >= 0) return;
        JvOverlay.Emit("ambient\t" + t.Replace("\t", " ").Replace("\n", " "));
      };
      amb.RecognizeCompleted += delegate { try { amb.SetInputToDefaultAudioDevice(); amb.RecognizeAsync(RecognizeMode.Multiple); } catch (Exception) { } };
      amb.RecognizeAsync(RecognizeMode.Multiple);
    } catch (Exception) { amb = null; }
  }

  public static void Start() {
    try {
      RecognizerInfo pick = null;
      foreach (RecognizerInfo ri in SpeechRecognitionEngine.InstalledRecognizers()) {
        if (ri.Culture.Name == "en-IN" || ri.Culture.Name == "en-US") { pick = ri; break; }
        if (pick == null && ri.Culture.TwoLetterISOLanguageName == "en") pick = ri;
      }
      if (pick == null) { JvVad.Start("no-recognizer"); return; }
      eng = new SpeechRecognitionEngine(pick);
      eng.SetInputToDefaultAudioDevice();
      gOpen = new Grammar(new GrammarBuilder(new Choices("jarvis open up", "jarvis open the dashboard", "jarvis show the dashboard", "hey jarvis open up", "open up jarvis", "jarvis wake up", "hey jarvis wake up", "wake up jarvis", "jarvis wake up daddy's home", "jarvis wake up i'm home")));
      gOpen.Name = "open";
      // "Jarvis" is enough — the rest are just other ways people say it
      string[] calls = new string[] { "jarvis", "hey jarvis", "okay jarvis", "ok jarvis", "hi jarvis", "hello jarvis", "yo jarvis", "jarvis please", "buddy jarvis" };
      gWake = new Grammar(new GrammarBuilder(new Choices(calls))); gWake.Name = "wake";
      GrammarBuilder cb = new GrammarBuilder(new Choices(calls)); cb.AppendWildcard();
      gCmd = new Grammar(cb); gCmd.Name = "cmd";
      gDict = new DictationGrammar(); gDict.Name = "dict"; gDict.Enabled = false;
      // "Orb": the orb comes up, asks what you need, then listens. "Orb, <anything>" works like "Jarvis, <anything>".
      gSummon = new Grammar(new GrammarBuilder(new Choices("orb", "hey orb", "okay orb", "jarvis orb", "orb come up", "come up orb"))); gSummon.Name = "summon";
      GrammarBuilder ob = new GrammarBuilder(new Choices("orb", "hey orb")); ob.AppendWildcard();
      Grammar gOrbCmd = new Grammar(ob); gOrbCmd.Name = "cmd";
      eng.LoadGrammar(gOpen); eng.LoadGrammar(gWake); eng.LoadGrammar(gCmd); eng.LoadGrammar(gDict); eng.LoadGrammar(gSummon); eng.LoadGrammar(gOrbCmd);
      eng.SpeechRecognized += OnHeard;
      // react fast: stop waiting long after you finish a word (Windows' defaults add ~1 s)
      try { eng.EndSilenceTimeout = TimeSpan.FromMilliseconds(250); eng.EndSilenceTimeoutAmbiguous = TimeSpan.FromMilliseconds(400); eng.BabbleTimeout = TimeSpan.Zero; eng.InitialSilenceTimeout = TimeSpan.Zero; } catch (Exception) { }
      // the moment "Jarvis" is heard (before the sentence ends) the orb lights up, so you know it caught it
      eng.SpeechHypothesized += delegate (object s2, SpeechHypothesizedEventArgs h) {
        try { if (!Muted && !MicRec.On && h.Result.Text.ToLowerInvariant().IndexOf("jarvis") >= 0 && (DateTime.Now - lastHint).TotalSeconds > 2) { lastHint = DateTime.Now; JvOrb.Instant = true; JvOverlay.Emit("hint"); } } catch (Exception) { }
      };
      // never stop listening: if Windows ends recognition (mic unplugged, device change, an error), start it again
      eng.RecognizeCompleted += delegate { Resume(); };
      watchdog = new System.Threading.Timer(delegate { Watch(); }, null, 15000, 15000);
      eng.AudioLevelUpdated += delegate (object s, AudioLevelUpdatedEventArgs e) { Level = Math.Min(1.0, e.AudioLevel / 60.0); lastAudio = DateTime.Now; };
      lastAudio = DateTime.Now;
      eng.RecognizeAsync(RecognizeMode.Multiple);
      JvOverlay.Emit("speech\ton\t" + pick.Culture.Name);
      StartAmbient(pick);
    } catch (Exception ex) { eng = null; JvVad.Start(ex.Message.Replace("\t", " ").Replace("\n", " ")); }
  }

  /** Click on the orb (or "Jarvis" alone): the next sentence is the command. */
  /** After "Jarvis" / a click: record what you say next; it stops when you stop talking. */
  public static void Listen() {
    if (eng == null || MicRec.On) return;
    waiting = false;
    JvOrb.Instant = true; JvOrb.Confirmed();
    JvOverlay.Emit("wake");
    MicRec.Start(true);
  }

  static void OnHeard(object s, SpeechRecognizedEventArgs e) {
    if (Muted || MicRec.On) return;
    string g = e.Result.Grammar == null ? "" : e.Result.Grammar.Name;
    float conf = e.Result.Confidence;
    if (g == "open" && conf >= 0.55f) { waiting = false; JvOverlay.Emit("openup\t" + e.Result.Text.Replace("\t", " ")); return; } // the words: "wake up" greets, "open up" opens the dashboard
    if (g == "wake" && conf >= 0.45f) { Listen(); return; }
    if (g == "summon" && conf >= 0.7f && !waiting) { JvOverlay.Emit("summon"); return; }
    if (g == "cmd" && conf >= 0.4f && e.Result.Words.Count > 1) { Send(e.Result); return; }
    if (g == "dict" && waiting) { waiting = false; try { gDict.Enabled = false; } catch (Exception) { } Send(e.Result); }
  }

  static void Send(RecognitionResult r) {
    JvOrb.Confirmed();
    string audio = "";
    try { using (MemoryStream ms = new MemoryStream()) { if (r.Audio != null) { r.Audio.WriteToWaveStream(ms); audio = Convert.ToBase64String(ms.ToArray()); } } } catch (Exception) { }
    JvOverlay.Emit("heard\t" + r.Text.Replace("\t", " ").Replace("\n", " ") + "\t" + audio);
  }
}
#endif

/**
 * Hands-free without Windows' speech pack: the orb listens to the mic itself (waveIn, 16 kHz),
 * cuts out each thing said (by loudness, against the room's own noise level) and hands it to the
 * helper, which reads it with JARVIS's speech-to-text: "Jarvis, …" is a command, anything else is
 * background for JARVIS's memory. ORB_HANDSFREE=off turns it off (then click the orb to talk).
 */
public static class JvVad {
  [StructLayout(LayoutKind.Sequential)] struct WAVEFORMATEX { public ushort wFormatTag, nChannels; public uint nSamplesPerSec, nAvgBytesPerSec; public ushort nBlockAlign, wBitsPerSample, cbSize; }
  [StructLayout(LayoutKind.Sequential)] struct WAVEHDR { public IntPtr lpData; public uint dwBufferLength, dwBytesRecorded; public IntPtr dwUser; public uint dwFlags, dwLoops; public IntPtr lpNext, reserved; }
  [DllImport("winmm.dll")] static extern int waveInOpen(out IntPtr h, int dev, ref WAVEFORMATEX f, IntPtr cb, IntPtr inst, int flags);
  [DllImport("winmm.dll")] static extern int waveInPrepareHeader(IntPtr h, IntPtr hdr, int size);
  [DllImport("winmm.dll")] static extern int waveInUnprepareHeader(IntPtr h, IntPtr hdr, int size);
  [DllImport("winmm.dll")] static extern int waveInAddBuffer(IntPtr h, IntPtr hdr, int size);
  [DllImport("winmm.dll")] static extern int waveInStart(IntPtr h);
  [DllImport("winmm.dll")] static extern int waveInReset(IntPtr h);
  [DllImport("winmm.dll")] static extern int waveInClose(IntPtr h);

  const int RATE = 16000, FRAME = 3200; // 100 ms of 16-bit mono
  public static volatile bool Running = false, Muted = false, Talking = false;
  public static double Level = 0;
  static Thread th;

  public static void Start(string why) {
    if (Running) return;
    if (Environment.GetEnvironmentVariable("ORB_HANDSFREE") == "off") { JvOverlay.Emit("speech\toff\t" + why); return; }
    Running = true;
    th = new Thread(delegate () { try { Loop(); } catch (Exception ex) { Running = false; JvOverlay.Emit("speech\toff\t" + why + "; mic: " + ex.Message.Replace("\t", " ").Replace("\n", " ")); } });
    th.IsBackground = true; th.Start();
    JvOverlay.Emit("speech\tvad\t" + why);
  }

  static void Loop() {
    while (true) {
      IntPtr h = IntPtr.Zero;
      WAVEFORMATEX f = new WAVEFORMATEX(); f.wFormatTag = 1; f.nChannels = 1; f.nSamplesPerSec = RATE; f.wBitsPerSample = 16; f.nBlockAlign = 2; f.nAvgBytesPerSec = RATE * 2;
      int r = waveInOpen(out h, -1, ref f, IntPtr.Zero, IntPtr.Zero, 0);
      if (r != 0) { Thread.Sleep(5000); continue; } // no mic yet (unplugged / in use): try again
      int hs = Marshal.SizeOf(typeof(WAVEHDR)), flagsAt = (int)Marshal.OffsetOf(typeof(WAVEHDR), "dwFlags"), gotAt = (int)Marshal.OffsetOf(typeof(WAVEHDR), "dwBytesRecorded");
      IntPtr[] hdrs = new IntPtr[8];
      for (int i = 0; i < hdrs.Length; i++) {
        WAVEHDR w = new WAVEHDR(); w.lpData = Marshal.AllocHGlobal(FRAME); w.dwBufferLength = FRAME;
        hdrs[i] = Marshal.AllocHGlobal(hs); Marshal.StructureToPtr(w, hdrs[i], false);
        waveInPrepareHeader(h, hdrs[i], hs); waveInAddBuffer(h, hdrs[i], hs);
      }
      waveInStart(h);
      byte[] buf = new byte[FRAME];
      int next = 0; DateTime lastData = DateTime.Now;
      try {
        while (true) {
          IntPtr hp = hdrs[next];
          if ((Marshal.ReadInt32(hp, flagsAt) & 1) == 0) { // WHDR_DONE not yet
            Thread.Sleep(15);
            if ((DateTime.Now - lastData).TotalSeconds > 5) break; // the mic stopped delivering → reopen
            continue;
          }
          lastData = DateTime.Now;
          int got = Marshal.ReadInt32(hp, gotAt);
          WAVEHDR w = (WAVEHDR)Marshal.PtrToStructure(hp, typeof(WAVEHDR));
          if (got > 0) { Marshal.Copy(w.lpData, buf, 0, Math.Min(got, FRAME)); Frame(buf, Math.Min(got, FRAME)); }
          Marshal.WriteInt32(hp, flagsAt, (int)(w.dwFlags & ~1u));
          waveInAddBuffer(h, hp, hs);
          next = (next + 1) % hdrs.Length;
        }
      } finally {
        waveInReset(h);
        foreach (IntPtr hp in hdrs) { waveInUnprepareHeader(h, hp, hs); WAVEHDR w = (WAVEHDR)Marshal.PtrToStructure(hp, typeof(WAVEHDR)); Marshal.FreeHGlobal(w.lpData); Marshal.FreeHGlobal(hp); }
        waveInClose(h);
      }
      Thread.Sleep(500);
    }
  }

  // ---- cutting out what was said ----
  static double floor = 200;           // the room's noise (RMS), learnt as it goes
  static readonly MemoryStream seg = new MemoryStream();
  static readonly Queue<byte[]> pre = new Queue<byte[]>(); // 300 ms before the voice starts
  static int loud = 0, quiet = 0, voiced = 0; static bool inSeg = false;

  public static double Rms(byte[] b, int n) {
    double sum = 0; int c = n / 2; if (c == 0) return 0;
    for (int i = 0; i + 1 < n; i += 2) { short v = (short)(b[i] | (b[i + 1] << 8)); sum += (double)v * v; }
    return Math.Sqrt(sum / c);
  }

  static void Frame(byte[] b, int n) {
    double rms = Rms(b, n);
    Level = Math.Min(1.0, rms / 3000.0);
    bool skip = Muted || Talking || MicRec.On;
    double thr = Math.Max(floor * 3.0, 350);
    bool isLoud = rms > thr;
    if (!inSeg && !isLoud) floor = floor * 0.97 + Math.Min(rms, 4000) * 0.03;
    if (skip) { Reset(); return; }
    byte[] copy = new byte[n]; Buffer.BlockCopy(b, 0, copy, 0, n);
    if (!inSeg) {
      pre.Enqueue(copy); while (pre.Count > 3) pre.Dequeue();
      loud = isLoud ? loud + 1 : 0;
      if (loud >= 2) { inSeg = true; seg.SetLength(0); foreach (byte[] p in pre) seg.Write(p, 0, p.Length); pre.Clear(); voiced = loud; quiet = 0; }
      return;
    }
    seg.Write(copy, 0, n);
    if (isLoud) { voiced++; quiet = 0; } else quiet++;
    // ends after 1 s of quiet (a short pause mid-sentence doesn't cut you off), or at 15 s
    if (quiet >= 10 || seg.Length >= RATE * 2 * 15) {
      byte[] pcm = seg.ToArray(); bool keep = voiced >= 3; // ~0.3 s of voice: a lone "Jarvis" counts
      Reset();
      if (keep) JvOverlay.Emit("vad\t" + Convert.ToBase64String(Wav(pcm)));
    }
  }
  static void Reset() { inSeg = false; seg.SetLength(0); loud = quiet = voiced = 0; }

  public static byte[] Wav(byte[] pcm) {
    using (MemoryStream m = new MemoryStream()) {
      BinaryWriter w = new BinaryWriter(m);
      w.Write(Encoding.ASCII.GetBytes("RIFF")); w.Write(36 + pcm.Length); w.Write(Encoding.ASCII.GetBytes("WAVEfmt "));
      w.Write(16); w.Write((short)1); w.Write((short)1); w.Write(RATE); w.Write(RATE * 2); w.Write((short)2); w.Write((short)16);
      w.Write(Encoding.ASCII.GetBytes("data")); w.Write(pcm.Length); w.Write(pcm); w.Flush();
      return m.ToArray();
    }
  }
}
