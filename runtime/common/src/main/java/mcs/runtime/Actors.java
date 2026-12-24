package mcs.runtime;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.tags.FluidTags;
import net.minecraft.util.Mth;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.Vec3;
import net.minecraft.world.phys.shapes.VoxelShape;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;

/**
 * CutsceneLib actors (mcs actor …): walking with pathfinding and arm swings, for any entity (MC# uses
 * mannequins). Datapacks without the mod walk in a straight line instead (the compiler's fallback).
 *
 * <p>A walk follows an A* path over the block grid (steps up one block, drops up to three, walks around
 * obstacles and through open doorways), one {@code speed} (blocks per tick) along the path each tick,
 * turning body and head smoothly toward the direction of travel. While walking the entity has the tag
 * {@value #WALKING} (the datapack reads it for {@code IsWalking}).
 */
final class Actors {
    private Actors() {}

    static final String WALKING = "mcs.walking";
    /** A* limits: expanded nodes, and how far from the straight line between start and goal a path may go */
    private static final int MAX_NODES = 8000, MARGIN = 24;
    private static final float TURN_PER_TICK = 25f;

    private record Walk(Entity entity, List<Vec3> points, double speed, int[] next) {}

    private static final Map<Entity, Walk> walks = new IdentityHashMap<>();

    // ---------------------------------------------------------------- commands

    /** mcs actor walk <x> <y> <z> <speed> | stop | swing [main|off] — as the entity (@s). */
    static int run(Entity e, String[] a) {
        if (e == null) throw new IllegalArgumentException("must run as an entity");
        switch (a[0]) {
            case "walk" -> {
                Vec3 goal = new Vec3(Double.parseDouble(a[1]), Double.parseDouble(a[2]), Double.parseDouble(a[3]));
                double speed = Math.max(0.01, Math.min(2.0, Double.parseDouble(a[4])));
                walk(e, goal, speed);
                return 1;
            }
            case "stop" -> {
                stop(e);
                return 1;
            }
            case "swing" -> {
                return swing(e, a.length > 1 && a[1].equals("off")) ? 1 : 0;
            }
            default -> throw new IllegalArgumentException("unknown actor command " + a[0]);
        }
    }

    static void walk(Entity e, Vec3 goal, double speed) {
        List<Vec3> pts = new ArrayList<>();
        pts.add(e.position());
        List<Vec3> path = e.level() instanceof ServerLevel level ? findPath(level, e.position(), goal) : null;
        if (path != null) pts.addAll(path);
        pts.add(goal);               // the exact goal last (a straight line when there is no path)
        walks.put(e, new Walk(e, pts, speed, new int[] {1}));
        e.addTag(WALKING);
    }

    static void stop(Entity e) {
        walks.remove(e);
        e.removeTag(WALKING);
    }

    // ---------------------------------------------------------------- ticking

    static void tick(MinecraftServer server) {
        if (walks.isEmpty()) return;
        for (Iterator<Walk> it = walks.values().iterator(); it.hasNext(); ) {
            Walk w = it.next();
            Entity e = w.entity;
            if (e.isRemoved() || !e.isAlive()) { it.remove(); continue; }
            if (step(w)) { it.remove(); e.removeTag(WALKING); }
        }
    }

    /** Moves one tick along the path; true when the goal is reached. */
    private static boolean step(Walk w) {
        Entity e = w.entity;
        Vec3 pos = e.position();
        double left = w.speed;
        int i = w.next[0];
        Vec3 dir = null;
        while (i < w.points.size()) {
            Vec3 target = w.points.get(i);
            Vec3 d = target.subtract(pos);
            double len = d.length();
            if (len > 1e-6 && (d.x * d.x + d.z * d.z) > 1e-8) dir = d;
            if (len <= left) { pos = target; left -= len; i++; continue; }
            pos = pos.add(d.scale(left / len));
            break;
        }
        w.next[0] = i;
        float yaw = e.getYRot();
        if (dir != null) yaw = turn(yaw, (float) (Mth.atan2(dir.z, dir.x) * Mth.RAD_TO_DEG) - 90f);
        e.snapTo(pos.x, pos.y, pos.z, yaw, e.getXRot());
        e.setDeltaMovement(Vec3.ZERO);
        e.resetFallDistance();
        e.setOnGround(true);
        if (e instanceof LivingEntity le) { le.setYHeadRot(yaw); le.setYBodyRot(yaw); }
        return i >= w.points.size();
    }

    private static float turn(float from, float to) {
        float d = Mth.wrapDegrees(to - from);
        return from + Math.clamp(d, -TURN_PER_TICK, TURN_PER_TICK);
    }

    // ---------------------------------------------------------------- arm swing

    private static Method swing;
    private static Object swingDefault;

    /** LivingEntity.swing: (hand, broadcast) up to 26.2, (hand, SwingAnimation, broadcast) since 26.3. */
    static boolean swing(Entity e, boolean offHand) {
        if (!(e instanceof LivingEntity le)) return false;
        InteractionHand hand = offHand ? InteractionHand.OFF_HAND : InteractionHand.MAIN_HAND;
        try {
            if (swing == null) {
                for (Method m : LivingEntity.class.getMethods()) {
                    if (!m.getName().equals("swing")) continue;
                    Class<?>[] p = m.getParameterTypes();
                    if (p.length == 2 && p[1] == boolean.class) { swing = m; break; }
                    if (p.length == 3 && p[2] == boolean.class) {
                        swing = m;
                        swingDefault = p[1].getField("DEFAULT").get(null);
                    }
                }
                if (swing == null) throw new IllegalStateException("no LivingEntity.swing");
            }
            if (swing.getParameterCount() == 2) swing.invoke(le, hand, true);
            else swing.invoke(le, hand, swingDefault, true);
            return true;
        } catch (ReflectiveOperationException ex) {
            throw new IllegalStateException(ex);
        }
    }

    // ---------------------------------------------------------------- pathfinding

    private record Node(int x, int y, int z) {
        BlockPos pos() { return new BlockPos(x, y, z); }
    }

    private static final class Entry implements Comparable<Entry> {
        final Node node; final double f;
        Entry(Node node, double f) { this.node = node; this.f = f; }
        public int compareTo(Entry o) { return Double.compare(f, o.f); }
    }

    /** Block-grid A* from start to goal. Points are feet positions (block centers); null if there is no path. */
    static List<Vec3> findPath(ServerLevel level, Vec3 start, Vec3 goal) {
        Node s = ground(level, BlockPos.containing(start)), g = ground(level, BlockPos.containing(goal));
        if (s == null || g == null) return null;
        if (s.equals(g)) return List.of();
        int minX = Math.min(s.x, g.x) - MARGIN, maxX = Math.max(s.x, g.x) + MARGIN;
        int minZ = Math.min(s.z, g.z) - MARGIN, maxZ = Math.max(s.z, g.z) + MARGIN;
        Map<Node, Double> cost = new HashMap<>();
        Map<Node, Node> from = new HashMap<>();
        PriorityQueue<Entry> open = new PriorityQueue<>();
        cost.put(s, 0.0);
        open.add(new Entry(s, h(s, g)));
        int expanded = 0;
        while (!open.isEmpty() && expanded < MAX_NODES) {
            Entry cur = open.poll();
            Node n = cur.node;
            double c = cost.get(n);
            if (cur.f > c + h(n, g) + 1e-9) continue;   // stale entry
            if (n.equals(g)) return points(level, from, g);
            expanded++;
            for (int dx = -1; dx <= 1; dx++)
                for (int dz = -1; dz <= 1; dz++) {
                    if (dx == 0 && dz == 0) continue;
                    int nx = n.x + dx, nz = n.z + dz;
                    if (nx < minX || nx > maxX || nz < minZ || nz > maxZ) continue;
                    // diagonal: both side cells must be open at this height (no corner cutting)
                    if (dx != 0 && dz != 0 && (!open(level, n.x + dx, n.y, n.z) || !open(level, n.x, n.y, n.z + dz))) continue;
                    Node m = move(level, n, nx, nz);
                    if (m == null) continue;
                    double nc = c + (dx != 0 && dz != 0 ? Math.sqrt(2) : 1) + Math.abs(m.y - n.y) * 0.5;
                    Double old = cost.get(m);
                    if (old != null && old <= nc) continue;
                    cost.put(m, nc);
                    from.put(m, n);
                    open.add(new Entry(m, nc + h(m, g)));
                }
        }
        return null;
    }

    private static double h(Node a, Node b) {
        double dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }

    /** The neighbor column (nx, nz) from n: same height, one step up, or a drop of up to three blocks. */
    private static Node move(ServerLevel level, Node n, int nx, int nz) {
        if (standable(level, nx, n.y, nz)) return new Node(nx, n.y, nz);
        if (open(level, n.x, n.y + 2, n.z) && standable(level, nx, n.y + 1, nz)) return new Node(nx, n.y + 1, nz);
        if (!open(level, nx, n.y, nz) || !open(level, nx, n.y + 1, nz)) return null;
        for (int dy = 1; dy <= 3; dy++) {
            if (standable(level, nx, n.y - dy, nz)) return new Node(nx, n.y - dy, nz);
            if (!open(level, nx, n.y - dy, nz)) return null;
        }
        return null;
    }

    /** The standable cell at or just below / above p (the goal or start may be given in the air or in a slab). */
    private static Node ground(ServerLevel level, BlockPos p) {
        for (int dy : new int[] {0, 1, -1, -2, -3})
            if (standable(level, p.getX(), p.getY() + dy, p.getZ())) return new Node(p.getX(), p.getY() + dy, p.getZ());
        return null;
    }

    /** Feet in (x, y, z): two open cells and something to stand on (not lava, not a fence-high block). */
    private static boolean standable(ServerLevel level, int x, int y, int z) {
        if (!open(level, x, y, z) || !open(level, x, y + 1, z)) return false;
        BlockPos below = new BlockPos(x, y - 1, z);
        if (!level.isLoaded(below)) return false;
        BlockState b = level.getBlockState(below);
        if (b.getFluidState().is(FluidTags.LAVA)) return false;
        VoxelShape s = b.getCollisionShape(level, below);
        return !s.isEmpty() && s.max(Direction.Axis.Y) <= 1.0;
    }

    private static boolean open(ServerLevel level, int x, int y, int z) {
        BlockPos p = new BlockPos(x, y, z);
        if (!level.isLoaded(p)) return false;
        BlockState b = level.getBlockState(p);
        return b.getCollisionShape(level, p).isEmpty() && !b.getFluidState().is(FluidTags.LAVA);
    }

    /** Path nodes → feet positions (center of the block, on top of the block below). Skips the start node. */
    private static List<Vec3> points(ServerLevel level, Map<Node, Node> from, Node goal) {
        List<Node> nodes = new ArrayList<>();
        for (Node n = goal; from.containsKey(n); n = from.get(n)) nodes.add(n);
        java.util.Collections.reverse(nodes);
        List<Vec3> pts = new ArrayList<>(nodes.size());
        for (Node n : nodes) {
            BlockPos below = new BlockPos(n.x, n.y - 1, n.z);
            double top = level.getBlockState(below).getCollisionShape(level, below).max(Direction.Axis.Y);
            pts.add(new Vec3(n.x + 0.5, n.y - 1 + top, n.z + 0.5));
        }
        return simplify(level, pts);
    }

    /** Drops points on straight runs at the same height, so diagonal walks do not zigzag through block centers. */
    private static List<Vec3> simplify(ServerLevel level, List<Vec3> pts) {
        if (pts.size() < 3) return pts;
        List<Vec3> out = new ArrayList<>();
        Vec3 anchor = pts.get(0);
        out.add(anchor);
        for (int i = 1; i < pts.size() - 1; i++) {
            Vec3 next = pts.get(i + 1);
            if (next.y == anchor.y && clear(level, anchor, next)) continue;
            anchor = pts.get(i);
            out.add(anchor);
        }
        out.add(pts.get(pts.size() - 1));
        return out;
    }

    /** Every cell on the straight line a → b (same height) is standable. */
    private static boolean clear(ServerLevel level, Vec3 a, Vec3 b) {
        double dx = b.x - a.x, dz = b.z - a.z;
        int steps = (int) Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) * 4);
        int y = Mth.ceil(a.y - 1e-6);   // feet on a slab (y - 0.5) are in cell y
        for (int k = 0; k <= steps; k++) {
            double t = steps == 0 ? 0 : (double) k / steps;
            // check the corners of the entity's footprint (0.6 wide) too
            for (double ox : new double[] {-0.3, 0.3})
                for (double oz : new double[] {-0.3, 0.3})
                    if (!standable(level, Mth.floor(a.x + dx * t + ox), y, Mth.floor(a.z + dz * t + oz))) return false;
        }
        return true;
    }
}
