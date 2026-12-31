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
  static double size = 100, sizeT = 100, level = 0, micLevel = 0, flyT = 0, cardAlpha = 0;
  static Color col = Color.FromArgb(120, 230, 255), colT = Color.FromArgb(120, 230, 255);
  static float[] px, py, pz, ps;
  const int N = 900; // particles
  // ORB_SIZE in .env.local: 100 = normal, 80 = smaller, 130 = bigger
  static readonly double Zoom = ReadZoom();
  static readonly int W = (int)(286 * Zoom); // orb window size (the orb + its glow)
  static double ReadZoom() { double z; return double.TryParse(Environment.GetEnvironmentVariable("ORB_SIZE"), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out z) && z > 0 ? Math.Max(0.6, Math.Min(1.8, z / 100)) : 1; }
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
  static int cardX, cardY, cardW = 290, cardH = 10;
  // when the card's text last changed: the spoken part lights up as JARVIS reads it
  static DateTime cTextAt = DateTime.Now; static string cTextWas = "";
  const int CARD_MAX = 900;

  static Color StateColor(string s) {
    if (s == "listening") return Color.FromArgb(94, 234, 212);
    if (s == "working" || s == "thinking") return Color.FromArgb(195, 155, 255);
    if (s == "approve") return Color.FromArgb(251, 191, 36);
    if (s == "error") return Color.FromArgb(248, 113, 113);
    return Color.FromArgb(120, 230, 255); // the dashboard's own blue
  }
  static double StateSize(string s) {
    return (s == "listening" ? 134 : s == "speaking" ? 133 : s == "working" || s == "approve" || s == "thinking" ? 131 : 126) * Zoom;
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
    if (cText != cTextWas) { cTextWas = cText; cTextAt = DateTime.Now; }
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
    if (state == "openup") { flyT = Math.Min(1, flyT + 0.05); double e = 1 - Math.Pow(1 - flyT, 3); cx += (wa.Left + wa.Width / 2.0 - cx) * e; cy += (wa.Top + wa.Height / 2.0 - cy) * e; scale = 1 + e * 0.45 / Zoom; }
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

  // The dashboard's centre hologram (Orb in src/components/command/command-stage.tsx), drawn here line for line on the
  // same 600-unit grid: change one, change the other. Only the dark backdrop is extra, so it reads on any window.
  static double hudLv = 0, hudPh = 0;
  static float Deg(double r) { return (float)(r * 180 / Math.PI); }
  /** An arc with the dashboard's soft neon glow (wide faint strokes under the line). */
  static void HudArc(Graphics g, float c, float r, double a0, double sweep, Pen line, Color glow) {
    if (r <= 1) return;
    if (!glow.IsEmpty) for (int i = 4; i >= 1; i--) using (Pen gp = new Pen(A(glow, glow.A / 255.0 * 0.085), line.Width + i * 2.4f)) { gp.StartCap = gp.EndCap = LineCap.Round; g.DrawArc(gp, c - r, c - r, r * 2, r * 2, Deg(a0), Deg(sweep)); }
    line.StartCap = line.EndCap = LineCap.Round; g.DrawArc(line, c - r, c - r, r * 2, r * 2, Deg(a0), Deg(sweep));
  }
  static void HudArc(Graphics g, float c, float r, double a0, double sweep, Color col, float wd, bool glow) {
    using (Pen p = new Pen(col, wd)) HudArc(g, c, r, a0, sweep, p, glow ? col : Color.Empty);
  }
  static void HudText(Graphics g, string s, Font f, float c, float y, Color ink, Color glow) {
    using (StringFormat sf = new StringFormat(StringFormat.GenericTypographic)) {
      sf.Alignment = StringAlignment.Center; sf.LineAlignment = StringAlignment.Center;
      using (SolidBrush b = new SolidBrush(A(glow, 0.13))) for (int i = 0; i < 8; i++) { double a = i * Math.PI / 4; g.DrawString(s, f, b, c + (float)Math.Cos(a) * 1.8f, y + (float)Math.Sin(a) * 1.8f, sf); }
      using (SolidBrush b = new SolidBrush(ink)) g.DrawString(s, f, b, c, y, sf);
    }
  }
  static void DrawOrb(Graphics g, int w, double sz, double t) {
    float c = w / 2f, k = (float)(sz * 0.42 * 1.9 / 200.0); const double TAU = Math.PI * 2;
    bool busy = state == "working" || state == "thinking" || state == "approve";
    double voice = state == "speaking" ? Math.Min(1, level * 1.6) : state == "listening" ? micLevel : busy ? 0.3 + 0.15 * Math.Sin(t * 6) : 0;
    hudLv += (Math.Max(0, Math.Min(1, voice)) - hudLv) * 0.2;
    double v = hudLv; hudPh += (1 + v * 1.5 + (busy ? 1.5 : 0)) / 30.0; double r = hudPh;
    // dark backdrop
    using (GraphicsPath hp = new GraphicsPath()) {
      float hr = 238 * k; hp.AddEllipse(c - hr, c - hr, hr * 2, hr * 2);
      using (PathGradientBrush pb = new PathGradientBrush(hp)) {
        ColorBlend cb = new ColorBlend(4);
        cb.Colors = new Color[] { Color.FromArgb(0, 2, 6, 10), Color.FromArgb(200, 2, 6, 10), Color.FromArgb(228, 2, 6, 10), Color.FromArgb(228, 2, 6, 10) };
        cb.Positions = new float[] { 0f, 0.12f, 0.4f, 1f }; pb.InterpolationColors = cb; g.FillPath(pb, hp);
      }
    }
    // the glow in the middle, brighter with the voice
    using (GraphicsPath cp = new GraphicsPath()) {
      float cr = 238 * k; cp.AddEllipse(c - cr, c - cr, cr * 2, cr * 2);
      using (PathGradientBrush pb = new PathGradientBrush(cp)) { pb.CenterColor = A(col, 0.16 + v * 0.2); pb.SurroundColors = new Color[] { A(col, 0) }; g.FillPath(pb, cp); }
    }
    HudArc(g, c, 215 * k, 0, TAU, A(col, 0.25), 1f, false);
    for (int i = 0; i < 3; i++) HudArc(g, c, 200 * k, r * 0.25 + i * TAU / 3, 1.3, A(col, 0.95), Math.Max(1.6f, 3 * k), true);
    for (int i = 0; i < 3; i++) HudArc(g, c, 186 * k, -r * 0.15 + i * TAU / 3 + 0.6, 0.35, A(col, 0.55), Math.Max(3f, 8 * k), true);
    // the tick scale
    using (Pen p = new Pen(A(col, 0.7), Math.Max(0.7f, k))) {
      for (int i = 0; i < 120; i++) {
        double a = i / 120.0 * TAU - t * 0.05; float r0 = 165 * k, r1 = (165 - (i % 10 == 0 ? 12 : 5)) * k;
        g.DrawLine(p, (float)(c + Math.Cos(a) * r0), (float)(c + Math.Sin(a) * r0), (float)(c + Math.Cos(a) * r1), (float)(c + Math.Sin(a) * r1));
      }
    }
    // the dotted ring (98 dots: a 2-long dash every 9 units at radius 140)
    using (SolidBrush halo = new SolidBrush(A(col, 0.12))) using (SolidBrush b = new SolidBrush(A(col, 0.75))) {
      float d = Math.Max(1.3f, 2.6f * k), h = d * 2.6f;
      for (int i = 0; i < 98; i++) { double a = i / 98.0 * TAU + r * 0.4; float x = (float)(c + Math.Cos(a) * 140 * k), y = (float)(c + Math.Sin(a) * 140 * k); g.FillEllipse(halo, x - h / 2, y - h / 2, h, h); g.FillEllipse(b, x - d / 2, y - d / 2, d, d); }
    }
    // the voice arc: a faint track, and the lit part running from the state's colour into white
    float vr = 122 * k, vw = Math.Max(3.5f, 10 * k);
    HudArc(g, c, vr, 0, TAU, A(col, 0.15), vw, false);
    using (LinearGradientBrush lb = new LinearGradientBrush(new RectangleF(c - vr - vw, c - vr - vw, (vr + vw) * 2, (vr + vw) * 2), col, Color.White, 0f))
    using (Pen p = new Pen(lb, vw)) HudArc(g, c, vr, -Math.PI / 2, (0.08 + v * 0.9) * TAU, p, col);
    for (int i = 0; i < 4; i++) HudArc(g, c, 98 * k, i * TAU / 4 + t * 0.1 - 0.25, 0.5, A(col, 0.9), Math.Max(1.2f, 2 * k), true);
    HudArc(g, c, 90 * k, 0, TAU, A(col, 0.3), Math.Max(0.7f, k), false);
    // two marker arrows riding the outside
    using (SolidBrush b = new SolidBrush(col)) {
      for (int i = 0; i < 2; i++) {
        double a = r * 0.25 + i * Math.PI, ta = a + Math.PI / 2; float mx = (float)(c + Math.Cos(a) * 226 * k), my = (float)(c + Math.Sin(a) * 226 * k), q = Math.Max(0.55f, k);
        Func<double, double, PointF> P = (x, y) => new PointF((float)(mx + (x * Math.Cos(ta) - y * Math.Sin(ta)) * q), (float)(my + (x * Math.Sin(ta) + y * Math.Cos(ta)) * q));
        g.FillPolygon(b, new PointF[] { P(0, -6), P(5, 4), P(-5, 4) });
      }
    }
    // J A R V I S, and under it how loud the voice is and what it's doing
    using (Font f = new Font("Bahnschrift SemiBold", Math.Max(9f, 20 * k), FontStyle.Bold, GraphicsUnit.Pixel)) HudText(g, Spaced("JARVIS"), f, c, c - 7 * k, Color.White, col);
    string tag = state == "speaking" ? "SPEAKING" : state == "listening" ? "LISTENING" : state == "approve" ? "NEEDS YOU" : state == "working" ? "WORKING" : state == "thinking" ? "THINKING" : state == "error" ? "ATTENTION" : "ONLINE";
    using (Font f = new Font("Consolas", Math.Max(6.8f, 10 * k), FontStyle.Regular, GraphicsUnit.Pixel)) {
      HudText(g, "VOICE " + ((int)Math.Round(v * 100)).ToString("00") + "%", f, c, c + 20 * k, A(col, 0.85), Color.Black);
      HudText(g, tag, f, c, c + 37 * k, A(col, 0.95), Color.Black);
    }
  }
  static string Spaced(string s) { StringBuilder b = new StringBuilder(); foreach (char ch in s) { b.Append(ch); b.Append(' '); } return b.ToString().TrimEnd(); }

  static GraphicsPath Round(float x, float y, float w, float h, float r) {
    GraphicsPath p = new GraphicsPath(); float d = r * 2;
    p.AddArc(x, y, d, d, 180, 90); p.AddArc(x + w - d, y, d, d, 270, 90); p.AddArc(x + w - d, y + h - d, d, d, 0, 90); p.AddArc(x, y + h - d, d, d, 90, 90);
    p.CloseFigure(); return p;
  }
  // the approved reply cards: near-black glass, a thin edge in the state's colour, a small label, the words
  static int DrawCard(Graphics g, double t) {
    hits.Clear();
    bool pop = cMode == "popup";
    Color cy = !cAccent.IsEmpty ? cAccent : cMode == "listening" ? Color.FromArgb(94, 234, 212) : cMode == "working" || cMode == "thinking" ? Color.FromArgb(195, 155, 255)
      : cMode == "approve" ? Color.FromArgb(255, 196, 107) : Color.FromArgb(125, 249, 255);
    Color soft = Mix(cy, Color.White, 0.35), muted = Color.FromArgb(150, 170, 190, 200), body = Color.FromArgb(242, 246, 252, 255);
    float pad = 15, y = 13, inner = cardW - pad * 2;
    bool speaking = cMode == "speaking" || (cMode != "listening" && cMode != "working" && cMode != "thinking" && cMode != "approve" && !pop && state == "speaking");
    using (Font fH = new Font("Consolas", 7f, FontStyle.Bold)) using (Font fT = new Font("Segoe UI", 10f)) using (Font fS = new Font("Segoe UI", 9f)) using (Font fM = new Font("Segoe UI", 8.2f))
    using (Font fB = new Font("Segoe UI Semibold", 8.6f)) using (Font fP = new Font("Segoe UI Semibold", pop ? 11f : 9.6f)) {
      Font textFont = cMode == "approve" || pop ? fS : fT;
      // measure first (the height depends on the text), then paint the glass behind it
      float h = 13 + 20;
      if (cMeta != "") h += g.MeasureString(cMeta, fM, (int)(inner - 10)).Height + 8;
      if (cTitle != "") h += g.MeasureString(cTitle, fP, (int)inner).Height + 6;
      foreach (string[] r in cRows) h += g.MeasureString(r[1], fS, (int)(inner - 66)).Height + 3;
      if (cRows.Count > 0) h += 6;
      foreach (string it in cItems) h += g.MeasureString(it, fS, (int)(inner - 16)).Height + 3;
      if (cItems.Count > 0) h += 6;
      if (cText != "") h += g.MeasureString(cText, textFont, (int)inner).Height + 6;
      h += cSteps.Count * 20;
      if (speaking && cText != "") h += 10;
      if (cMode == "working") h += 8;
      if (cButtons.Count > 0) h += 40;
      int H = (int)Math.Ceiling(h + 10);
      using (GraphicsPath p = Round(0.5f, 0.5f, cardW - 1.5f, H - 1.5f, 14)) {
        using (LinearGradientBrush lb = new LinearGradientBrush(new Rectangle(0, 0, cardW, H), Color.FromArgb(232, Mix(Color.FromArgb(6, 14, 20), cy, 0.05)), Color.FromArgb(238, 4, 8, 12), 90f)) g.FillPath(lb, p);
        using (Pen bp = new Pen(A(cy, 0.24), 1f)) g.DrawPath(bp, p);
        using (Pen hl = new Pen(Color.FromArgb(14, 255, 255, 255), 1f)) g.DrawLine(hl, 14, 1.5f, cardW - 14, 1.5f);
        // speaking: a faint light sweeps across the card
        if (speaking) {
          float sx = (float)(((t * 0.25) % 1.6 - 0.3) * cardW), sw = cardW * 0.3f;
          using (LinearGradientBrush sb = new LinearGradientBrush(new RectangleF(sx, 0, sw, H), Color.Transparent, Color.Transparent, 0f)) {
            ColorBlend b3 = new ColorBlend(3); b3.Colors = new Color[] { A(cy, 0), A(cy, 0.06), A(cy, 0) }; b3.Positions = new float[] { 0, 0.5f, 1 }; sb.InterpolationColors = b3;
            g.SetClip(p); g.FillRectangle(sb, sx, 0, sw, H); g.ResetClip();
          }
        }
      }
      // label row: pulsing dot, the state, a tag (or voice / mic bars) on the right
      double pulse = 0.55 + 0.45 * Math.Sin(t * 4.5);
      using (SolidBrush db = new SolidBrush(A(cy, pulse))) g.FillEllipse(db, pad, y + 3, 5, 5);
      string head = cHead != "" ? cHead : cMode == "listening" ? "LISTENING" : cMode == "working" || cMode == "thinking" ? "WORKING" : cMode == "approve" ? "NEEDS YOUR YES" : speaking ? "SPEAKING" : "JARVIS";
      using (SolidBrush hb = new SolidBrush(cy)) g.DrawString(Spaced(head.ToUpperInvariant()), fH, hb, pad + 11, y);
      if (speaking || cMode == "listening") {
        double lv = cMode == "listening" ? micLevel : level;
        using (SolidBrush vb = new SolidBrush(cy))
          for (int i = 0; i < 4; i++) { float bh = (float)Math.Max(2, Math.Min(11, (0.25 + lv) * 11 * Math.Abs(Math.Sin(t * 7 + i * 1.3)))); g.FillRectangle(vb, cardW - pad - 14 + i * 4, y + 10 - bh, 2, bh); }
      } else if (cTag != "") {
        string tg = cTag; SizeF m = g.MeasureString(tg, fM);
        using (SolidBrush tb = new SolidBrush(muted)) g.DrawString(tg, fM, tb, cardW - pad - m.Width + 2, y - 1);
      }
      y += 20;
      if (cTitle != "") { using (SolidBrush wb = new SolidBrush(body)) g.DrawString(cTitle, fP, wb, new RectangleF(pad, y, inner, 200)); y += g.MeasureString(cTitle, fP, (int)inner).Height + 6; }
      // what they wrote / extra context: a muted quote with a thin bar
      if (cMeta != "") {
        float mh = g.MeasureString(cMeta, fM, (int)(inner - 10)).Height;
        using (Pen qp = new Pen(A(cy, 0.35), 2f)) g.DrawLine(qp, pad + 1, y + 1, pad + 1, y + mh);
        using (SolidBrush mb = new SolidBrush(muted)) g.DrawString(cMeta, fM, mb, new RectangleF(pad + 9, y, inner - 10, mh + 2));
        y += mh + 8;
      }
      if (cRows.Count > 0) {
        foreach (string[] r in cRows) {
          float rh = g.MeasureString(r[1], fS, (int)(inner - 66)).Height;
          using (SolidBrush kb = new SolidBrush(muted)) g.DrawString(r[0], fM, kb, pad, y + 1);
          using (SolidBrush vb = new SolidBrush(body)) g.DrawString(r[1], fS, vb, new RectangleF(pad + 66, y, inner - 66, rh + 2));
          y += rh + 3;
        }
        y += 6;
      }
      if (cItems.Count > 0) {
        foreach (string it in cItems) {
          float ih = g.MeasureString(it, fS, (int)(inner - 16)).Height;
          using (SolidBrush ib0 = new SolidBrush(A(cy, 0.8))) g.FillEllipse(ib0, pad + 2, y + 6, 4, 4);
          using (SolidBrush ib = new SolidBrush(Color.FromArgb(220, 235, 245, 250))) g.DrawString(it, fS, ib, new RectangleF(pad + 14, y, inner - 14, ih + 2));
          y += ih + 3;
        }
        y += 6;
      }
      if (cText != "") {
        RectangleF tr = new RectangleF(pad, y, inner, 400);
        float th = g.MeasureString(cText, textFont, (int)inner).Height;
        if (speaking) {
          // spoken words bright, the rest dimmed (JARVIS reads about 22 characters a second)
          int said = (int)Math.Min(cText.Length, (DateTime.Now - cTextAt).TotalSeconds * 22);
          using (SolidBrush dim = new SolidBrush(Color.FromArgb(120, 140, 165, 175))) g.DrawString(cText, textFont, dim, tr);
          if (said > 0) {
            Region clip;
            if (said >= cText.Length) clip = new Region(tr);
            else {
              StringFormat sf = new StringFormat(); sf.SetMeasurableCharacterRanges(new CharacterRange[] { new CharacterRange(said, 1) });
              RectangleF cb = g.MeasureCharacterRanges(cText, textFont, tr, sf)[0].GetBounds(g);
              clip = new Region(new RectangleF(pad, y, inner, Math.Max(0, cb.Top - y)));
              clip.Union(new RectangleF(pad, cb.Top, Math.Max(0, cb.X - pad), cb.Height));
            }
            g.Clip = clip;
            using (SolidBrush wb = new SolidBrush(body)) g.DrawString(cText, textFont, wb, tr);
            g.ResetClip(); clip.Dispose();
          }
          y += th + 6;
          float prog = cText.Length == 0 ? 1 : Math.Min(1f, said / (float)cText.Length);
          using (SolidBrush pb0 = new SolidBrush(A(cy, 0.12))) g.FillRectangle(pb0, pad, y + 3, inner, 1.5f);
          using (SolidBrush pb1 = new SolidBrush(cy)) g.FillRectangle(pb1, pad, y + 3, inner * prog, 1.5f);
          y += 10;
        } else {
          using (SolidBrush wb = new SolidBrush(body)) g.DrawString(cText, textFont, wb, tr);
          bool blink = (tick / 15) % 2 == 0;
          if (cMode == "listening" && blink) using (SolidBrush caret = new SolidBrush(cy)) g.FillRectangle(caret, pad + Math.Min(inner - 4, g.MeasureString(cText, textFont).Width), y + th - 17, 2, 13);
          y += th + 6;
        }
      }
      foreach (string[] st in cSteps) {
        Color sc = st[1] == "done" ? muted : st[1] == "now" ? Color.White : Color.FromArgb(110, 130, 140, 160);
        if (st[1] == "done") using (Pen ck = new Pen(cy, 1.8f)) { g.DrawLine(ck, pad + 1, y + 9, pad + 4, y + 12); g.DrawLine(ck, pad + 4, y + 12, pad + 10, y + 5); }
        else if (st[1] == "now") { using (Pen sp = new Pen(cy, 1.5f)) g.DrawArc(sp, pad, y + 3, 10, 10, (float)(t * 400 % 360), 270); }
        else using (Pen sp = new Pen(Color.FromArgb(90, 120, 120, 150), 1.2f)) g.DrawEllipse(sp, pad, y + 3, 10, 10);
        using (SolidBrush sb = new SolidBrush(sc)) g.DrawString(st[0], fS, sb, new RectangleF(pad + 18, y + 1, inner - 18, 18), new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap });
        y += 20;
      }
      if (cMode == "working") {
        float bw = inner * 0.35f, bx = pad + (float)(((t * 0.75) % 1.4 - 0.2) * inner);
        using (LinearGradientBrush pb = new LinearGradientBrush(new RectangleF(bx - 1, y + 3, bw + 2, 2), A(cy, 0), A(cy, 0), 0f)) {
          ColorBlend cb3 = new ColorBlend(3); cb3.Colors = new Color[] { A(cy, 0), cy, A(cy, 0) }; cb3.Positions = new float[] { 0, 0.5f, 1 }; pb.InterpolationColors = cb3;
          g.SetClip(new RectangleF(pad, y, inner, 8)); g.FillRectangle(pb, bx, y + 3, bw, 1.5f); g.ResetClip();
        }
        y += 8;
      }
      if (cButtons.Count > 0) {
        y += 6;
        // the main button stretches; the others size to their words
        float others = 0; foreach (string[] b in cButtons) if (b[2] != "main") others += g.MeasureString(b[1], fB).Width + 24 + 6;
        float bx = pad;
        foreach (string[] b in cButtons) {
          SizeF m = g.MeasureString(b[1], fB);
          float bw = b[2] == "main" ? Math.Max(m.Width + 24, inner - others - (cButtons.Count > 1 ? 0 : 0)) : m.Width + 24;
          RectangleF r = new RectangleF(bx, y, bw, 28);
          using (GraphicsPath bp = Round(r.X, r.Y, r.Width, r.Height, 8)) {
            if (b[2] == "main") using (SolidBrush fb = new SolidBrush(cy)) g.FillPath(fb, bp);
            else using (Pen lp = new Pen(b[2] == "stop" ? Color.FromArgb(140, 251, 113, 133) : A(cy, 0.3))) g.DrawPath(lp, bp);
          }
          Color txt = b[2] == "main" ? Color.FromArgb(14, 10, 4) : b[2] == "stop" ? Color.FromArgb(254, 205, 211) : soft;
          using (SolidBrush tb = new SolidBrush(txt)) g.DrawString(b[1], fB, tb, r.X + (r.Width - m.Width) / 2, r.Y + 6);
          hits.Add(new KeyValuePair<RectangleF, string>(r, b[0]));
          bx += bw + 6;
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
    if (secs >= 25) { StopUi(true); return; }
    if (!auto) return;
    if (!heardVoice && secs >= 6) { StopUi(false); JvOverlay.Emit("listen-timeout"); return; }
    if (heardVoice && secs > 1.0 && (now - lastLoud).TotalMilliseconds > 1800) StopUi(true);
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
    // ends after 1.6 s of quiet (a pause to think mid-sentence doesn't cut you off), or at 30 s
    if (quiet >= 16 || seg.Length >= RATE * 2 * 30) {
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
