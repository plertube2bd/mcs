using System.Numerics;
using System.Text.Json;

namespace Mcs.Compiler;

/// Reads the animated camera of a glTF 2.0 file (.gltf or .glb: Blender, Maya, Cinema 4D, 3ds Max … export it)
/// and samples it every few game ticks. glTF and Minecraft are both right-handed with +Y up: 1 unit is 1 block.
public static class CameraPath
{
    /// Minecraft position and rotation (degrees, as /tp takes them).
    public readonly record struct Sample(double X, double Y, double Z, double Yaw, double Pitch);

    public sealed record Result(List<Sample> Samples, int Ticks, double MaxRoll);

    public sealed class Error(string message) : Exception(message);

    const int MaxSamples = 4000;

    sealed record Channel(float[] Times, float[] Values, int Width, string Interpolation);

    sealed class Node
    {
        public int Parent = -1;
        public Vector3 T = Vector3.Zero, S = Vector3.One;
        public Quaternion R = Quaternion.Identity;
        public Matrix4x4? Matrix;
        public Channel? TA, RA, SA;
    }

    public static Result Load(string file, string? nodeName, int step)
    {
        try { return Parse(file, nodeName, step); }
        catch (Error) { throw; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { throw new Error(e.Message); }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or IndexOutOfRangeException or ArgumentException
                                      or InvalidOperationException or FormatException or OverflowException)
        {
            throw new Error($"not a valid glTF 2.0 file ({e.Message})");
        }
    }

    static Result Parse(string file, string? nodeName, int step)
    {
        byte[] data = File.ReadAllBytes(file);
        byte[]? binary = null;
        ReadOnlyMemory<byte> json = data;
        if (data.Length >= 20 && BitConverter.ToUInt32(data, 0) == 0x46546C67)   // "glTF": binary container
        {
            for (int at = 12; at + 8 <= data.Length;)
            {
                int size = checked((int)BitConverter.ToUInt32(data, at));
                uint type = BitConverter.ToUInt32(data, at + 4);
                if (type == 0x4E4F534A) json = data.AsMemory(at + 8, size);
                else if (type == 0x004E4942) binary = data.AsSpan(at + 8, size).ToArray();
                at = checked(at + 8 + size);
            }
        }
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;

        var buffers = new List<byte[]>();
        foreach (var b in Items(root, "buffers"))
        {
            if (!b.TryGetProperty("uri", out var uri)) buffers.Add(binary ?? throw new Error("the file has no binary chunk"));
            else if (uri.GetString() is { } u && u.StartsWith("data:"))
                buffers.Add(Convert.FromBase64String(u[(u.IndexOf(',') + 1)..]));
            else
            {
                string rel = Uri.UnescapeDataString(uri.GetString()!);
                if (Path.IsPathRooted(rel) || rel.Split('/', '\\').Contains("..")) throw new Error($"buffer '{rel}' must be next to the .gltf file");
                buffers.Add(File.ReadAllBytes(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(file))!, rel)));
            }
        }
        var views = Items(root, "bufferViews").ToList();
        var accessors = Items(root, "accessors").ToList();

        float[] Read(int index, out int width)
        {
            var a = accessors[index];
            if (a.TryGetProperty("sparse", out _)) throw new Error("sparse accessors are not supported");
            var view = views[a.GetProperty("bufferView").GetInt32()];
            var buffer = buffers[view.GetProperty("buffer").GetInt32()];
            width = a.GetProperty("type").GetString() switch { "SCALAR" => 1, "VEC3" => 3, "VEC4" => 4, var t => throw new Error($"unexpected accessor type {t}") };
            int component = a.GetProperty("componentType").GetInt32();
            int size = component switch { 5126 => 4, 5122 or 5123 => 2, 5120 or 5121 => 1, _ => throw new Error($"unexpected component type {component}") };
            int count = a.GetProperty("count").GetInt32();
            if (count < 1 || count > 1_000_000) throw new Error($"an accessor has {count} elements");
            int offset = Int(view, "byteOffset", 0) + Int(a, "byteOffset", 0);
            int stride = Int(view, "byteStride", size * width);
            var values = new float[count * width];
            for (int i = 0; i < count; i++)
                for (int c = 0; c < width; c++)
                {
                    int p = checked(offset + i * stride + c * size);
                    values[i * width + c] = component switch
                    {
                        5126 => BitConverter.ToSingle(buffer, p),
                        5120 => Math.Max((sbyte)buffer[p] / 127f, -1),
                        5121 => buffer[p] / 255f,
                        5122 => Math.Max(BitConverter.ToInt16(buffer, p) / 32767f, -1),
                        _ => BitConverter.ToUInt16(buffer, p) / 65535f,
                    };
                    if (!float.IsFinite(values[i * width + c])) throw new Error("the animation contains a value that is not a number");
                }
            return values;
        }

        var raw = Items(root, "nodes").ToList();
        var nodes = raw.Select(n =>
        {
            var node = new Node();
            if (Floats(n, "matrix") is { Length: 16 } m)   // column-major, which is the row-vector layout of Matrix4x4
                node.Matrix = new Matrix4x4(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11], m[12], m[13], m[14], m[15]);
            if (Floats(n, "translation") is { } t) node.T = new Vector3(t[0], t[1], t[2]);
            if (Floats(n, "rotation") is { } r) node.R = new Quaternion(r[0], r[1], r[2], r[3]);
            if (Floats(n, "scale") is { } s) node.S = new Vector3(s[0], s[1], s[2]);
            return node;
        }).ToList();
        for (int i = 0; i < raw.Count; i++)
            if (raw[i].TryGetProperty("children", out var children))
                foreach (var c in children.EnumerateArray()) nodes[c.GetInt32()].Parent = i;

        var cameras = Enumerable.Range(0, raw.Count).Where(i => raw[i].TryGetProperty("camera", out _)).ToList();
        string Name(int i) => raw[i].TryGetProperty("name", out var n) ? n.GetString() ?? "" : "";
        int camera;
        if (nodeName != null)
        {
            camera = Enumerable.Range(0, raw.Count).FirstOrDefault(i => Name(i) == nodeName, -1);
            if (camera < 0) throw new Error($"there is no object named '{nodeName}' (cameras: {string.Join(", ", cameras.Select(Name))})");
        }
        else
        {
            if (cameras.Count == 0) throw new Error("the file has no camera (enable 'Cameras' when exporting)");
            if (cameras.Count > 1) throw new Error($"the file has several cameras; name one: {string.Join(", ", cameras.Select(Name))}");
            camera = cameras[0];
        }

        var chain = new List<int>();
        for (int i = camera; i >= 0; i = nodes[i].Parent)
        {
            if (chain.Contains(i)) throw new Error("the node tree has a cycle");
            chain.Add(i);
        }

        foreach (var animation in Items(root, "animations"))
        {
            var samplers = Items(animation, "samplers").ToList();
            foreach (var channel in Items(animation, "channels"))
            {
                var target = channel.GetProperty("target");
                if (!target.TryGetProperty("node", out var nodeIndex) || !chain.Contains(nodeIndex.GetInt32())) continue;
                string path = target.GetProperty("path").GetString()!;
                if (path is not ("translation" or "rotation" or "scale")) continue;
                var sampler = samplers[channel.GetProperty("sampler").GetInt32()];
                var times = Read(sampler.GetProperty("input").GetInt32(), out _);
                var values = Read(sampler.GetProperty("output").GetInt32(), out int width);
                string interpolation = sampler.TryGetProperty("interpolation", out var ip) ? ip.GetString()! : "LINEAR";
                if (width != (path == "rotation" ? 4 : 3) || values.Length != times.Length * width * (interpolation == "CUBICSPLINE" ? 3 : 1))
                    throw new Error($"the {path} keys do not match their times");
                var node = nodes[nodeIndex.GetInt32()];
                var data1 = new Channel(times, values, width, interpolation);
                // with several animations (actions) the first one that moves a property wins
                if (path == "translation") node.TA ??= data1;
                else if (path == "rotation") node.RA ??= data1;
                else node.SA ??= data1;
            }
        }

        var used = chain.SelectMany(i => new[] { nodes[i].TA, nodes[i].RA, nodes[i].SA }).OfType<Channel>().ToList();
        if (used.Count == 0) throw new Error("the camera is not animated (enable 'Animation' when exporting)");
        double start = used.Min(c => c.Times[0]), end = used.Max(c => c.Times[^1]);
        double length = (end - start) * 20;   // in ticks
        if (length > (double)MaxSamples * step) throw new Error($"the animation is too long ({length / 20:0} s): raise 'step' or split it");
        int ticks = Math.Max(1, (int)Math.Round(length));
        int segments = (ticks + step - 1) / step;

        var samples = new List<Sample>(segments + 1);
        double maxRoll = 0;
        for (int k = 0; k <= segments; k++)
        {
            double time = start + Math.Min(k * step, ticks) / 20.0;
            var world = Matrix4x4.Identity;
            foreach (int i in chain) world *= Local(nodes[i], time);   // child first, then up to the root
            var position = world.Translation;
            var forward = Vector3.Normalize(Vector3.TransformNormal(-Vector3.UnitZ, world));
            var right = Vector3.Normalize(Vector3.TransformNormal(Vector3.UnitX, world));
            if (!float.IsFinite(forward.X) || !float.IsFinite(position.X)) throw new Error("the camera has a zero scale");
            double horizontal = Math.Sqrt(forward.X * forward.X + forward.Z * forward.Z);
            // looking straight up or down the yaw comes from the camera's right axis
            double yaw = horizontal > 1e-4 ? Math.Atan2(-forward.X, forward.Z) : Math.Atan2(-right.Z, -right.X);
            double pitch = Math.Asin(Math.Clamp(-forward.Y, -1, 1));
            if (horizontal > 0.02) maxRoll = Math.Max(maxRoll, Math.Abs(Math.Asin(Math.Clamp(right.Y, -1, 1))) * 180 / Math.PI);
            samples.Add(new Sample(position.X, position.Y, position.Z, yaw * 180 / Math.PI, pitch * 180 / Math.PI));
        }
        return new Result(samples, ticks, maxRoll);
    }

    static Matrix4x4 Local(Node n, double time)
    {
        if (n.Matrix is { } m && n.TA == null && n.RA == null && n.SA == null) return m;
        var t = n.TA is { } a ? Vector(a, time) : n.T;
        var s = n.SA is { } b ? Vector(b, time) : n.S;
        var r = n.RA is { } c ? Rotation(c, time) : n.R;
        return Matrix4x4.CreateScale(s) * Matrix4x4.CreateFromQuaternion(Quaternion.Normalize(r)) * Matrix4x4.CreateTranslation(t);
    }

    /// The key before `time`, how far it is to the next one (0–1) and the seconds between them.
    static (int Key, float U, float Span) Find(Channel c, double time)
    {
        var times = c.Times;
        if (time <= times[0]) return (0, 0, 0);
        if (time >= times[^1] - 1e-6) return (times.Length - 1, 0, 0);
        int i = Array.BinarySearch(times, (float)time);
        if (i < 0) i = ~i - 1;
        float span = times[i + 1] - times[i];
        return (i, span > 0 ? (float)((time - times[i]) / span) : 0, span);
    }

    static Vector4 At(Channel c, int key, int part = 1)
    {
        // CUBICSPLINE stores (in tangent, value, out tangent) per key
        int i = (c.Interpolation == "CUBICSPLINE" ? key * 3 + part : key) * c.Width;
        return new Vector4(c.Values[i], c.Values[i + 1], c.Values[i + 2], c.Width == 4 ? c.Values[i + 3] : 0);
    }

    static Vector4 Blend(Channel c, double time)
    {
        var (key, u, span) = Find(c, time);
        if (u == 0 || c.Interpolation == "STEP") return At(c, key);
        if (c.Interpolation != "CUBICSPLINE") return Vector4.Lerp(At(c, key), At(c, key + 1), u);
        float u2 = u * u, u3 = u2 * u;
        return At(c, key) * (2 * u3 - 3 * u2 + 1) + At(c, key, 2) * (span * (u3 - 2 * u2 + u))
             + At(c, key + 1) * (-2 * u3 + 3 * u2) + At(c, key + 1, 0) * (span * (u3 - u2));
    }

    static Vector3 Vector(Channel c, double time)
    {
        var v = Blend(c, time);
        return new Vector3(v.X, v.Y, v.Z);
    }

    static Quaternion Rotation(Channel c, double time)
    {
        var (key, u, _) = Find(c, time);
        if (c.Interpolation == "LINEAR" && u > 0)
        {
            var a = At(c, key);
            var b = At(c, key + 1);
            return Quaternion.Slerp(new Quaternion(a.X, a.Y, a.Z, a.W), new Quaternion(b.X, b.Y, b.Z, b.W), u);
        }
        var v = Blend(c, time);
        return new Quaternion(v.X, v.Y, v.Z, v.W);
    }

    static IEnumerable<JsonElement> Items(JsonElement e, string name) =>
        e.TryGetProperty(name, out var a) ? a.EnumerateArray() : Enumerable.Empty<JsonElement>();

    static int Int(JsonElement e, string name, int fallback) => e.TryGetProperty(name, out var v) ? v.GetInt32() : fallback;

    static float[]? Floats(JsonElement e, string name) =>
        e.TryGetProperty(name, out var a) ? a.EnumerateArray().Select(x => x.GetSingle()).ToArray() : null;
}
