package mcs.runtime.jit;

import com.mojang.brigadier.context.CommandContext;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import mcs.runtime.Fast;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.execution.ExecutionContext;
import net.minecraft.commands.execution.Frame;
import net.minecraft.nbt.CollectionTag;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NumericTag;
import net.minecraft.nbt.StringTag;
import net.minecraft.nbt.Tag;
import net.minecraft.server.MinecraftServer;
import net.minecraft.util.Mth;
import net.minecraft.world.scores.ReadOnlyScoreInfo;
import net.minecraft.world.scores.Scoreboard;

import java.util.ArrayList;
import java.util.List;

/**
 * Runs parsed functions with the game's own scoreboard, storage and NBT paths. Each line does what the vanilla
 * command does, including its result, its failure and what `execute store` writes. Calls use an explicit stack
 * (MC# loops are recursive functions).
 */
final class Vm {
    private static long runs;

    /** One function being run. `stores` receive its `return`; `forward` passes it on to the caller instead. */
    private static final class Call {
        Op[] code;
        int pc;
        Call parent;         // who continues afterwards
        Op.Store[] stores;   // execute store … run function
        Call forward;        // return run function: report as this call would
        boolean forwards;
        boolean root;        // the function vanilla called
    }

    private final Library lib;
    private final CommandSourceStack source;
    private final ExecutionContext<CommandSourceStack> context;
    private final Frame frame;
    private final Scoreboard scoreboard;
    private final MinecraftServer server;
    private final long run = ++runs;
    private int quota;
    private boolean success;

    Vm(Library lib, CommandSourceStack source, ExecutionContext<CommandSourceStack> context, Frame frame, int quota) {
        this.lib = lib;
        this.source = source;
        this.context = context;
        this.frame = frame;
        this.server = source.getServer();
        this.scoreboard = server.getScoreboard();
        this.quota = quota;
    }

    void run(Op[] entry) {
        Call call = new Call();
        call.code = entry;
        call.root = true;
        while (call != null) {
            if (call.pc >= call.code.length) {
                if (call.forwards) report(call.forward, false, 0);   // `return run function` of a function without return
                call = call.parent;
                continue;
            }
            Op op = call.code[call.pc++];
            // the same limit as vanilla (max_command_sequence_length): past it nothing else runs
            if (quota-- <= 0) return;
            context.incrementCost();
            if (!holds(op, 0, op.condsBeforeStore)) continue;
            if (!holds(op, op.condsBeforeStore, op.conds.length)) {
                if (op.kind == Op.Kind.NONE) store(op.stores, false, 0);
                continue;
            }
            switch (op.kind) {
                case NONE -> {
                    // `execute … if data` at the end reports how many matched; everything else reports 1
                    Op.Cond last = op.conds[op.conds.length - 1];
                    store(op.stores, true, last.expect() && last.compare() == Op.Cond.DATA
                            ? last.data().path().countMatching(server.getCommandStorage().get(last.data().storage())) : 1);
                }
                case RETURN -> { report(call, true, op.value); call = call.parent; }
                case RETURN_FAIL -> { report(call, false, 0); call = call.parent; }
                case RETURN_RUN -> {
                    Op inner = op.inner;
                    if (inner.kind == Op.Kind.CALL || inner.kind == Op.Kind.CALL_MACRO) {
                        Op[] code = code(inner);
                        if (code == null) { report(call, false, 0); call = call.parent; continue; }
                        Call next = new Call();
                        next.code = code;
                        next.parent = call.parent;
                        next.forward = call.forwards ? call.forward : call;   // no chains in `return run` loops
                        next.forwards = true;
                        call = next;
                    } else {
                        int value = execute(inner);
                        report(call, success, value);
                        call = call.parent;
                    }
                }
                case CALL, CALL_MACRO -> {
                    Op[] code = code(op);
                    if (code == null) { store(op.stores, false, 0); continue; }
                    Call next = new Call();
                    next.code = code;
                    next.stores = op.stores;
                    // a call at the very end needs no way back (keeps long loops flat)
                    next.parent = call.pc >= call.code.length && !call.forwards ? call.parent : call;
                    call = next;
                }
                default -> {
                    int value = execute(op);
                    store(op.stores, success, value);
                }
            }
        }
    }

    /** The value a call returns: to `execute store`, to the caller it forwards for, or to vanilla. */
    private void report(Call call, boolean ok, int value) {
        if (call.forwards) call = call.forward;
        if (call.stores != null) store(call.stores, ok, value);
        else if (call.root) {
            if (ok) frame.returnSuccess(value);
            else frame.returnFailure();
        }
    }

    private Op[] code(Op op) {
        if (op.kind == Op.Kind.CALL) return lib.code(op.function);
        if (op.args != null) return lib.expand(op.function, op.args);
        CompoundTag args = null;
        try {
            CompoundTag storage = server.getCommandStorage().get(op.from.storage());
            if (op.from.path() == null) args = storage;
            else {
                List<Tag> found = op.from.path().get(storage);
                if (found.size() == 1 && found.get(0) instanceof CompoundTag c) args = c;
            }
        } catch (CommandSyntaxException ignored) {
        }
        return args == null ? null : lib.expand(op.function, args);
    }

    // ---------------------------------------------------------------- scores

    private boolean resolve(Op.Slot slot) {
        if (slot.run != run) {
            slot.run = run;
            slot.access = null;
            slot.objective = scoreboard.getObjective(slot.objectiveName);
        }
        return slot.objective != null;
    }

    /** The value of a score, or null when it has none. */
    private Integer read(Op.Slot slot) {
        if (!resolve(slot)) return null;
        if (slot.access != null) return slot.access.get();
        ReadOnlyScoreInfo info = scoreboard.getPlayerScoreInfo(slot.holder, slot.objective);
        return info == null ? null : info.value();
    }

    /** Creates the score like the commands do. */
    private boolean open(Op.Slot slot) {
        if (!resolve(slot)) return false;
        if (slot.access == null) {
            if (slot.objective.getCriteria().isReadOnly()) return false;
            slot.access = scoreboard.getOrCreatePlayerScore(slot.holder, slot.objective);
        }
        return true;
    }

    // ---------------------------------------------------------------- conditions and stores

    private boolean holds(Op op, int from, int to) {
        for (int i = from; i < to; i++) {
            Op.Cond c = op.conds[i];
            if (test(c) != c.expect()) return false;
        }
        return true;
    }

    private boolean test(Op.Cond c) {
        if (c.compare() == Op.Cond.DATA) return c.data().path().countMatching(server.getCommandStorage().get(c.data().storage())) > 0;
        Integer a = read(c.a());
        if (a == null) return false;
        if (c.compare() == Op.Cond.MATCHES) return a >= c.min() && a <= c.max();
        Integer b = read(c.b());
        if (b == null) return false;
        return switch (c.compare()) {
            case Op.Cond.LT -> a < b;
            case Op.Cond.LE -> a <= b;
            case Op.Cond.EQ -> a.intValue() == b.intValue();
            case Op.Cond.GE -> a >= b;
            default -> a > b;
        };
    }

    private void store(Op.Store[] stores, boolean ok, int value) {
        for (Op.Store s : stores) {
            int v = s.success() ? (ok ? 1 : 0) : (ok ? value : 0);
            if (s.score() != null) {
                if (open(s.score())) s.score().access.set(v);
                continue;
            }
            Tag tag = switch (s.type()) {
                case "byte" -> net.minecraft.nbt.ByteTag.valueOf((byte) (int) (v * s.scale()));
                case "short" -> net.minecraft.nbt.ShortTag.valueOf((short) (int) (v * s.scale()));
                case "long" -> net.minecraft.nbt.LongTag.valueOf((long) (v * s.scale()));
                case "float" -> net.minecraft.nbt.FloatTag.valueOf((float) (v * s.scale()));
                case "double" -> net.minecraft.nbt.DoubleTag.valueOf(v * s.scale());
                default -> net.minecraft.nbt.IntTag.valueOf((int) (v * s.scale()));
            };
            CompoundTag root = server.getCommandStorage().get(s.data().storage());
            try {
                s.data().path().set(root, tag);
                server.getCommandStorage().set(s.data().storage(), root);
            } catch (CommandSyntaxException ignored) {
            }
        }
    }

    // ---------------------------------------------------------------- commands

    private int fail() {
        success = false;
        return 0;
    }

    /** Runs a command that is not a call; `success` tells whether it succeeded. */
    private int execute(Op op) {
        success = true;
        switch (op.kind) {
            case SET -> {
                if (!open(op.target)) return fail();
                op.target.access.set(op.value);
                return op.value;
            }
            case ADD, REMOVE -> {
                if (!open(op.target)) return fail();
                int v = op.target.access.get() + (op.kind == Op.Kind.ADD ? op.value : -op.value);
                op.target.access.set(v);
                return v;
            }
            case GET -> {
                Integer v = read(op.target);
                return v == null ? fail() : v;
            }
            case OPERATION -> {
                if (!open(op.target) || !open(op.source)) return fail();
                var t = op.target.access;
                var s = op.source.access;
                int a = t.get(), b = s.get();
                switch (op.operation) {
                    case '=' -> t.set(b);
                    case '+' -> t.set(a + b);
                    case '-' -> t.set(a - b);
                    case '*' -> t.set(a * b);
                    case '/' -> { if (b == 0) return fail(); t.set(Mth.floorDiv(a, b)); }
                    case '%' -> { if (b == 0) return fail(); t.set(Mth.positiveModulo(a, b)); }
                    case '<' -> t.set(Math.min(a, b));
                    case '>' -> t.set(Math.max(a, b));
                    default -> { t.set(b); s.set(a); }
                }
                return t.get();
            }
            case DATA_VALUE, DATA_FROM -> {
                return modify(op);
            }
            case DATA_REMOVE -> {
                CompoundTag root = server.getCommandStorage().get(op.data.storage());
                int n = op.data.path().remove(root);
                if (n == 0) return fail();
                server.getCommandStorage().set(op.data.storage(), root);
                return n;
            }
            case DATA_GET -> {
                try {
                    List<Tag> found = op.data.path().get(server.getCommandStorage().get(op.data.storage()));
                    if (found.size() != 1) return fail();
                    Tag tag = found.get(0);
                    if (op.scaled) return tag instanceof NumericTag n ? Mth.floor(n.doubleValue() * op.scale) : fail();
                    if (tag instanceof NumericTag n) return Mth.floor(n.doubleValue());
                    if (tag instanceof CollectionTag c) return c.size();
                    if (tag instanceof CompoundTag c) return c.size();
                    if (tag instanceof StringTag(String text)) return text.length();
                    return fail();
                } catch (CommandSyntaxException e) {
                    return fail();
                }
            }
            case COMMAND -> {
                return direct(op);
            }
            case FAST -> {
                try {
                    return Fast.run(server, op.command, op.fastArgs);
                } catch (RuntimeException e) {   // as McsCommands: the command fails
                    return fail();
                }
            }
            default -> {
                return fail();
            }
        }
    }

    private int modify(Op op) {
        try {
            List<Tag> sources;
            if (op.kind == Op.Kind.DATA_VALUE) sources = List.of(op.tag);
            else {
                List<Tag> found = op.from.path().get(server.getCommandStorage().get(op.from.storage()));
                sources = new ArrayList<>(found.size());
                for (Tag t : found) sources.add(t.copy());
            }
            CompoundTag root = server.getCommandStorage().get(op.data.storage());
            int changed;
            if (op.mode.equals("set")) changed = op.data.path().set(root, sources.get(sources.size() - 1).copy());
            else {
                List<Tag> copies = new ArrayList<>(sources.size());
                for (Tag t : sources) copies.add(t.copy());
                changed = op.data.path().insert(op.mode.equals("append") ? -1 : 0, root, copies);
            }
            if (changed == 0) return fail();
            server.getCommandStorage().set(op.data.storage(), root);
            return changed;
        } catch (CommandSyntaxException e) {
            return fail();
        }
    }

    private int direct(Op op) {
        try {
            if (op.parsed == null) {
                var dispatcher = server.getCommands().getDispatcher();
                var results = dispatcher.parse(op.command, source);
                CommandContext<CommandSourceStack> c = results.getContext().build(op.command);
                while (c.getChild() != null) c = c.getChild();
                if (results.getReader().canRead() || c.getCommand() == null) return fail();
                op.parsed = c;
            }
            return op.parsed.getCommand().run(op.parsed.copyFor(source));
        } catch (CommandSyntaxException e) {
            return fail();
        } catch (RuntimeException e) {
            mcs.runtime.McsRuntime.LOG.warn("MC# runtime: '{}' failed", op.command, e);
            return fail();
        }
    }
}
