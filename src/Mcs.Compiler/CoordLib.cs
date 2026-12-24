namespace Mcs.Compiler;

/// <summary>
/// CoordLib: spherical coordinates and positions with more range than Milli. Unlike <see cref="Prelude"/> this is
/// real MC# code (after preprocessing): its methods are compiled into the datapack when a program calls them, and
/// cost nothing otherwise. The [Intrinsic] members are in Codegen.Coord.cs.
/// </summary>
public static class CoordLib
{
    /// The file name must not start with '<': the code generator treats such trees as declarations without bodies.
    public const string FileName = "CoordLib.mcs";

    public const string Source = """
        namespace CoordLib
        {
            /// An offset in blocks (x east, y up, z south).
            [MCS.MinecraftDivision]
            public class Vec3
            {
                public float X, Y, Z;
                public Vec3(float x, float y, float z) { X = x; Y = y; Z = z; }
                /// Distance from (0, 0, 0). At most 2147483.647.
                public float Length() { Spherical s = ToSpherical(); return s.Radius; }
                /// The same offset as distance and angles. (0, 0, 0) gives 0, 0, 0.
                public Spherical ToSpherical()
                {
                    int x = CoordRaw.Of(X), y = CoordRaw.Of(Y), z = CoordRaw.Of(Z);
                    int k = 1;
                    bool big = x >= 536870912 || x <= -536870912 || y >= 536870912 || y <= -536870912 || z >= 536870912 || z <= -536870912;
                    if (big) { x /= 4; y /= 4; z /= 4; }
                    else
                    {
                        int n = x; if (n < 0) n = -n;
                        int t = y; if (t < 0) t = -t;
                        if (t > n) n = t;
                        t = z; if (t < 0) t = -t;
                        if (t > n) n = t;
                        if (n < 32) k = 16777216;
                        else if (n < 8192) k = 65536;
                        else if (n < 131072) k = 4096;
                        else if (n < 2097152) k = 256;
                        else if (n < 33554432) k = 16;
                        x *= k; y *= k; z *= k;
                    }
                    CordicOut flat = CoordMath.Cordic(z, -x);
                    CordicOut full = CoordMath.Cordic(flat.Size, -y);
                    int r = full.Size;
                    if (big) { if (r > 536870911) r = 2147483647; else r *= 4; }
                    else r = (r + k / 2) / k;
                    return new Spherical(CoordRaw.ToMilli(r), CoordRaw.ToQ16((flat.Angle + 32) / 64), CoordRaw.ToQ16((full.Angle + 32) / 64));
                }
                public override string ToString() => $"({X}, {Y}, {Z})";
            }

            /// Spherical coordinates as Minecraft uses them: a distance in blocks and the angles of /tp and F3 in degrees.
            /// Yaw 0 = south (+z), 90 = west (-x), 180 = north, -90 = east; pitch -90 = up, 0 = level, 90 = down.
            [MCS.MinecraftDivision]
            public class Spherical
            {
                public float Radius;
                public double Yaw, Pitch;
                public Spherical(float radius, double yaw, double pitch) { Radius = radius; Yaw = yaw; Pitch = pitch; }
                /// From the angles used in mathematics (degrees): theta from straight up (+y, 0–180), phi around the y axis from +x towards +z.
                public static Spherical FromPolar(float radius, double theta, double phi) => new Spherical(radius, phi - 90.0, theta - 90.0);
                /// The angle from straight up in degrees (0 = up, 90 = level, 180 = down).
                public double Theta() => Pitch + 90.0;
                /// The angle around the y axis from +x towards +z in degrees.
                public double Phi() => Yaw + 90.0;
                /// The offset in blocks: x = -r·sin(yaw)·cos(pitch), y = -r·sin(pitch), z = r·cos(yaw)·cos(pitch).
                public Vec3 ToVec3()
                {
                    // small radii are computed in finer steps, then rounded
                    int raw = CoordRaw.Of(Radius), k = 1;
                    if (raw > -131072) { if (raw < 131072) k = 4096; }
                    if (k == 1) { if (raw > -33554432) { if (raw < 33554432) k = 16; } }
                    double r = CoordRaw.ToQ16(raw * k);
                    double flat = r * CoordMath.CosDeg(Pitch);
                    double x = flat * CoordMath.SinDeg(Yaw);
                    double y = r * CoordMath.SinDeg(Pitch);
                    double z = flat * CoordMath.CosDeg(Yaw);
                    int half = k / 2;
                    return new Vec3(CoordRaw.ToMilli((half - CoordRaw.Of(x)) / k), CoordRaw.ToMilli((half - CoordRaw.Of(y)) / k), CoordRaw.ToMilli((half + CoordRaw.Of(z)) / k));
                }
                public override string ToString() => $"(r={Radius}, yaw={Yaw}, pitch={Pitch})";
            }

            /// One coordinate: a whole number of blocks (int32) plus a fraction in 1/1000 (0 to 0.999, always added: -0.25 is -1 + 0.75).
            [MCS.MinecraftDivision]
            public class Coord32
            {
                public int Whole;
                public float Frac;
                public Coord32(int whole) { Whole = whole; }
                public Coord32(int whole, float add) { Whole = whole; Add(add); }
                public Coord32(double value) { Add((float)value); }
                public void Add(int blocks) { Whole += blocks; }
                public void Add(float blocks)
                {
                    int raw = CoordRaw.Of(blocks);
                    int f = CoordRaw.Of(Frac) + raw % 1000;
                    Whole += raw / 1000;
                    if (f >= 1000) { f -= 1000; Whole += 1; }
                    Frac = CoordRaw.ToMilli(f);
                }
                public void Add(Coord32 o) { Whole += o.Whole; Add(o.Frac); }
                public void Sub(Coord32 o) { Whole -= o.Whole; Add(-o.Frac); }
                /// this - o as a Milli; a difference that does not fit gives ±2147483.647.
                public float Minus(Coord32 o)
                {
                    int half = Whole / 2 - o.Whole / 2;
                    int r = 2147483647;
                    if (half < 0) r = -2147483647;
                    if (half >= -1073740) { if (half <= 1073740) r = (Whole - o.Whole) * 1000 + CoordRaw.Of(Frac) - CoordRaw.Of(o.Frac); }
                    return CoordRaw.ToMilli(r);
                }
                /// -1, 0 or 1: is this smaller than, equal to or greater than o?
                public int CompareTo(Coord32 o)
                {
                    int r = 0;
                    if (Frac < o.Frac) r = -1;
                    if (Frac > o.Frac) r = 1;
                    if (Whole < o.Whole) r = -1;
                    if (Whole > o.Whole) r = 1;
                    return r;
                }
                /// The value as text, e.g. "-29999999.125" (1.20.2+).
                public MCS.NString ToText()
                {
                    int w = Whole, f = CoordRaw.Of(Frac);
                    MCS.NString sign = "";
                    if (f > 0) { if (w < 0) { w += 1; f = 1000 - f; if (w == 0) sign = "-"; } }
                    MCS.NString digits = $"{f + 1000}";
                    digits = digits.Substring(1);
                    return $"{sign}{w}.{digits}";
                }
                public override string ToString() => $"{ToText()}";
            }

            /// One coordinate: a whole number of blocks (int64, as Hi · 2^32 + Lo with Lo read as unsigned) plus a fraction in 1/1000 (0 to 0.999, always added).
            [MCS.MinecraftDivision]
            public class Coord64
            {
                public int Hi, Lo;
                public float Frac;
                public Coord64(int whole) { Lo = whole; if (whole < 0) Hi = -1; }
                public Coord64(int whole, float add) { Lo = whole; if (whole < 0) Hi = -1; Add(add); }
                /// Constants use the full int64 range; a run-time long is 32 bits in MC#.
                public Coord64(long whole) { int w = (int)whole; Lo = w; if (w < 0) Hi = -1; }
                public Coord64(long whole, float add) { int w = (int)whole; Lo = w; if (w < 0) Hi = -1; Add(add); }
                public Coord64(double value) { Add((float)value); }
                public void Add(int blocks)
                {
                    Lo += blocks;
                    if (blocks < 0) Hi -= 1;
                    if (Lo + -2147483648 < blocks + -2147483648) Hi += 1;
                }
                public void Add(float blocks)
                {
                    int raw = CoordRaw.Of(blocks);
                    int f = CoordRaw.Of(Frac) + raw % 1000;
                    int w = raw / 1000;
                    if (f >= 1000) { f -= 1000; w += 1; }
                    Frac = CoordRaw.ToMilli(f);
                    Add(w);
                }
                public void Add(Coord64 o)
                {
                    Lo += o.Lo;
                    Hi += o.Hi;
                    if (Lo + -2147483648 < o.Lo + -2147483648) Hi += 1;
                    Add(o.Frac);
                }
                public void Sub(Coord64 o)
                {
                    if (Lo + -2147483648 < o.Lo + -2147483648) Hi -= 1;
                    Lo -= o.Lo;
                    Hi -= o.Hi;
                    Add(-o.Frac);
                }
                /// this - o as a Milli; a difference that does not fit gives ±2147483.647.
                public float Minus(Coord64 o)
                {
                    int lo = Lo - o.Lo, hi = Hi - o.Hi;
                    if (Lo + -2147483648 < o.Lo + -2147483648) hi -= 1;
                    int r = 2147483647;
                    if (hi < 0) r = -2147483647;
                    bool near = false;
                    if (hi == 0) { if (lo >= 0) near = lo <= 2147482; }
                    if (hi == -1) { if (lo < 0) near = lo >= -2147482; }
                    if (near) r = lo * 1000 + CoordRaw.Of(Frac) - CoordRaw.Of(o.Frac);
                    return CoordRaw.ToMilli(r);
                }
                /// -1, 0 or 1: is this smaller than, equal to or greater than o?
                public int CompareTo(Coord64 o)
                {
                    int r = 0;
                    if (Frac < o.Frac) r = -1;
                    if (Frac > o.Frac) r = 1;
                    if (Lo + -2147483648 < o.Lo + -2147483648) r = -1;
                    if (Lo + -2147483648 > o.Lo + -2147483648) r = 1;
                    if (Hi < o.Hi) r = -1;
                    if (Hi > o.Hi) r = 1;
                    return r;
                }
                /// Does the whole part fit in an int (Coord32)?
                public bool FitsInt()
                {
                    int sign = 0;
                    if (Lo < 0) sign = -1;
                    return Hi == sign;
                }
                /// The value as text, e.g. "-9223372036854775808.000" (1.20.2+).
                public MCS.NString ToText()
                {
                    int hi = Hi, lo = Lo, f = CoordRaw.Of(Frac);
                    MCS.NString sign = "";
                    if (hi < 0)
                    {
                        sign = "-";
                        // magnitude of the whole part, rounded toward zero: -(v + 1) with a fraction, -v without
                        if (f > 0) { f = 1000 - f; hi = -1 - hi; lo = -1 - lo; }
                        else { lo = -lo; hi = -1 - hi; if (lo == 0) hi += 1; }
                    }
                    int a3 = hi / 65536 % 65536, a2 = hi % 65536, a1 = lo / 65536 % 65536, a0 = lo % 65536;
                    MCS.NString text = "";
                    bool more = true;
                    while (more)
                    {
                        int r = a3 % 10000 * 65536 + a2;
                        a3 /= 10000;
                        a2 = r / 10000;
                        r = r % 10000 * 65536 + a1;
                        a1 = r / 10000;
                        r = r % 10000 * 65536 + a0;
                        a0 = r / 10000;
                        r = r % 10000;
                        int left = a3 + a2 + a1 + a0;
                        more = left > 0;
                        MCS.NString group = "";
                        if (left > 0) { group = $"{r + 10000}"; group = group.Substring(1); }
                        else group = $"{r}";
                        text = $"{group}{text}";
                    }
                    MCS.NString digits = $"{f + 1000}";
                    digits = digits.Substring(1);
                    return $"{sign}{text}.{digits}";
                }
                public override string ToString() => $"{ToText()}";
            }

            /// A position stored in scores: int32 blocks plus 1/1000 per axis. Covers the whole world (±30,000,000) exactly,
            /// where Milli ends at ±2,147,483.
            [MCS.MinecraftDivision]
            public class Position32
            {
                public Coord32 X, Y, Z;
                public Position32(int x, int y, int z) { X.Whole = x; Y.Whole = y; Z.Whole = z; }
                public Position32(float x, float y, float z) { X.Add(x); Y.Add(y); Z.Add(z); }
                /// Constants keep every digit (new Position32(29999999.125, 64, -5.5)); run-time Q16 values are limited to ±32768.
                public Position32(double x, double y, double z) { X.Add((float)x); Y.Add((float)y); Z.Add((float)z); }
                /// Reads a position from the world: Position32.Of(player.Position). Its chunk must be loaded.
                [MCS.Intrinsic("coord.of")] public static Position32 Of(MCS.Position pos) => null;
                /// The position for commands (1.20.2+).
                [MCS.Intrinsic("pos.coord")] public MCS.Position ToPosition() => default;
                /// The block that contains it, as absolute whole coordinates (1.20.2+): also for FillBlock corners.
                [MCS.Intrinsic("pos.coordblock")] public MCS.Position ToBlock() => default;
                public void Add(int x, int y, int z) { X.Add(x); Y.Add(y); Z.Add(z); }
                public void Add(float x, float y, float z) { X.Add(x); Y.Add(y); Z.Add(z); }
                public void Add(Vec3 v) { X.Add(v.X); Y.Add(v.Y); Z.Add(v.Z); }
                public void Add(Spherical s) { Vec3 v = s.ToVec3(); X.Add(v.X); Y.Add(v.Y); Z.Add(v.Z); }
                /// The offset from o to this. An axis further apart than Milli can hold gives ±2147483.647.
                public Vec3 Minus(Position32 o) => new Vec3(X.Minus(o.X), Y.Minus(o.Y), Z.Minus(o.Z));
                /// Distance and direction from this to target.
                public Spherical SphericalTo(Position32 target) { Vec3 v = target.Minus(this); return v.ToSpherical(); }
                public float DistanceTo(Position32 o) { Vec3 v = o.Minus(this); return v.Length(); }
                public bool Same(Position32 o) { int d = X.CompareTo(o.X); if (d == 0) d = Y.CompareTo(o.Y); if (d == 0) d = Z.CompareTo(o.Z); return d == 0; }
                public override string ToString() => $"({X}, {Y}, {Z})";
            }

            /// A position with int64 blocks plus 1/1000 per axis, for spaces larger than a Minecraft world. Subtract an origin
            /// (Minus) to place something near it in the world.
            [MCS.MinecraftDivision]
            public class Position64
            {
                public Coord64 X, Y, Z;
                public Position64(int x, int y, int z) { X.Add(x); Y.Add(y); Z.Add(z); }
                public Position64(float x, float y, float z) { X.Add(x); Y.Add(y); Z.Add(z); }
                /// Constants use the full int64 range (new Position64(9000000000000L, 0, 0)); a run-time long is 32 bits in MC#.
                public Position64(long x, long y, long z) { X.Add((int)x); Y.Add((int)y); Z.Add((int)z); }
                public Position64(double x, double y, double z) { X.Add((float)x); Y.Add((float)y); Z.Add((float)z); }
                /// Reads a position from the world: Position64.Of(player.Position). Its chunk must be loaded.
                [MCS.Intrinsic("coord.of")] public static Position64 Of(MCS.Position pos) => null;
                /// The position for commands (1.20.2+). Outside the int range the command fails instead of using a wrong place.
                [MCS.Intrinsic("pos.coord")] public MCS.Position ToPosition() => default;
                /// The block that contains it, as absolute whole coordinates (1.20.2+): also for FillBlock corners.
                [MCS.Intrinsic("pos.coordblock")] public MCS.Position ToBlock() => default;
                public void Add(int x, int y, int z) { X.Add(x); Y.Add(y); Z.Add(z); }
                public void Add(float x, float y, float z) { X.Add(x); Y.Add(y); Z.Add(z); }
                public void Add(Vec3 v) { X.Add(v.X); Y.Add(v.Y); Z.Add(v.Z); }
                public void Add(Spherical s) { Vec3 v = s.ToVec3(); X.Add(v.X); Y.Add(v.Y); Z.Add(v.Z); }
                public void Add(Position64 o) { X.Add(o.X); Y.Add(o.Y); Z.Add(o.Z); }
                public void Sub(Position64 o) { X.Sub(o.X); Y.Sub(o.Y); Z.Sub(o.Z); }
                /// The offset from o to this. An axis further apart than Milli can hold gives ±2147483.647.
                public Vec3 Minus(Position64 o) => new Vec3(X.Minus(o.X), Y.Minus(o.Y), Z.Minus(o.Z));
                /// Distance and direction from this to target.
                public Spherical SphericalTo(Position64 target) { Vec3 v = target.Minus(this); return v.ToSpherical(); }
                public float DistanceTo(Position64 o) { Vec3 v = o.Minus(this); return v.Length(); }
                public bool Same(Position64 o) { int d = X.CompareTo(o.X); if (d == 0) d = Y.CompareTo(o.Y); if (d == 0) d = Z.CompareTo(o.Z); return d == 0; }
                public override string ToString() => $"({X}, {Y}, {Z})";
            }

            /// Fixed-point values as the integers they are stored as, and back (no commands).
            static class CoordRaw
            {
                [MCS.Intrinsic("coord.raw")] public static int Of(float v) => 0;
                [MCS.Intrinsic("coord.raw")] public static int Of(double v) => 0;
                [MCS.Intrinsic("coord.unraw")] public static float ToMilli(int raw) => 0;
                [MCS.Intrinsic("coord.unraw")] public static double ToQ16(int raw) => 0;
                /// Sine of a phase in table steps (1024 per turn, ×65536).
                [MCS.Intrinsic("coord.sin")] public static double Sin(int phase) => 0;
            }

            class CordicOut { public int Size, Angle; }

            [MCS.MinecraftDivision]
            static class CoordMath
            {
                public static double SinDeg(double deg) => CoordRaw.Sin(Phase(deg));
                public static double CosDeg(double deg) => CoordRaw.Sin(Phase(deg) + 16777216);
                /// 360° = 1024 table steps: deg · 128 / 45 (whole turns are taken off first).
                static int Phase(double deg)
                {
                    int raw = CoordRaw.Of(deg) % 23592960;
                    return raw / 45 * 128 + raw % 45 * 128 / 45;
                }

                /// Length and angle (degrees × 2^22) of the vector (x, y), |x|, |y| <= 1.3e9 / √2: CORDIC, 22 rotations by atan(2^-i).
                public static CordicOut Cordic(int x, int y)
                {
                    CordicOut o = new CordicOut();
                    int b = 0;
                    if (x < 0) { x = -x; y = -y; b = 754974720; if (y > 0) b = -754974720; }
                    if (y == 0) { o.Size = x; o.Angle = b; }
                    else if (x == 0) { if (y > 0) { o.Size = y; o.Angle = 377487360; } else { o.Size = -y; o.Angle = -377487360; } }
                    else
                    {
                        int a = b, t = 0;
                        t = x;
                        if (y >= 0) { x += y; y -= t; a += 188743680; } else { x -= y; y += t; a -= 188743680; }
                        t = x / 2;
                        if (y >= 0) { x += y / 2; y -= t; a += 111421900; } else { x -= y / 2; y += t; a -= 111421900; }
                        t = x / 4;
                        if (y >= 0) { x += y / 4; y -= t; a += 58872272; } else { x -= y / 4; y += t; a -= 58872272; }
                        t = x / 8;
                        if (y >= 0) { x += y / 8; y -= t; a += 29884485; } else { x -= y / 8; y += t; a -= 29884485; }
                        t = x / 16;
                        if (y >= 0) { x += y / 16; y -= t; a += 15000234; } else { x -= y / 16; y += t; a -= 15000234; }
                        t = x / 32;
                        if (y >= 0) { x += y / 32; y -= t; a += 7507429; } else { x -= y / 32; y += t; a -= 7507429; }
                        t = x / 64;
                        if (y >= 0) { x += y / 64; y -= t; a += 3754631; } else { x -= y / 64; y += t; a -= 3754631; }
                        t = x / 128;
                        if (y >= 0) { x += y / 128; y -= t; a += 1877430; } else { x -= y / 128; y += t; a -= 1877430; }
                        t = x / 256;
                        if (y >= 0) { x += y / 256; y -= t; a += 938729; } else { x -= y / 256; y += t; a -= 938729; }
                        t = x / 512;
                        if (y >= 0) { x += y / 512; y -= t; a += 469366; } else { x -= y / 512; y += t; a -= 469366; }
                        t = x / 1024;
                        if (y >= 0) { x += y / 1024; y -= t; a += 234683; } else { x -= y / 1024; y += t; a -= 234683; }
                        t = x / 2048;
                        if (y >= 0) { x += y / 2048; y -= t; a += 117342; } else { x -= y / 2048; y += t; a -= 117342; }
                        t = x / 4096;
                        if (y >= 0) { x += y / 4096; y -= t; a += 58671; } else { x -= y / 4096; y += t; a -= 58671; }
                        t = x / 8192;
                        if (y >= 0) { x += y / 8192; y -= t; a += 29335; } else { x -= y / 8192; y += t; a -= 29335; }
                        t = x / 16384;
                        if (y >= 0) { x += y / 16384; y -= t; a += 14668; } else { x -= y / 16384; y += t; a -= 14668; }
                        t = x / 32768;
                        if (y >= 0) { x += y / 32768; y -= t; a += 7334; } else { x -= y / 32768; y += t; a -= 7334; }
                        t = x / 65536;
                        if (y >= 0) { x += y / 65536; y -= t; a += 3667; } else { x -= y / 65536; y += t; a -= 3667; }
                        t = x / 131072;
                        if (y >= 0) { x += y / 131072; y -= t; a += 1833; } else { x -= y / 131072; y += t; a -= 1833; }
                        t = x / 262144;
                        if (y >= 0) { x += y / 262144; y -= t; a += 917; } else { x -= y / 262144; y += t; a -= 917; }
                        t = x / 524288;
                        if (y >= 0) { x += y / 524288; y -= t; a += 458; } else { x -= y / 524288; y += t; a -= 458; }
                        t = x / 1048576;
                        if (y >= 0) { x += y / 1048576; y -= t; a += 229; } else { x -= y / 1048576; y += t; a -= 229; }
                        t = x / 2097152;
                        if (y >= 0) { x += y / 2097152; y -= t; a += 115; } else { x -= y / 2097152; y += t; a -= 115; }
                        // the rotations stretch the vector by 1.6467602: undo it (1/2 + 1/10 + 1/138 + 1/152500 = 0.6072529)
                        o.Size = x / 2 + x / 10 + x / 138 + x / 152500;
                        o.Angle = a;
                    }
                    return o;
                }
            }
        }
        """;
}
