package mcs.runtime.jit;

import com.mojang.brigadier.StringReader;
import com.mojang.brigadier.arguments.ArgumentType;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import mcs.runtime.Compat;
import net.minecraft.commands.arguments.NbtPathArgument;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.Tag;
import net.minecraft.resources.Identifier;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Parses the commands the VM knows, in the forms the MC# compiler writes them. Anything else returns null and
 * the whole function stays vanilla: it is never half understood.
 */
final class Parser {
    /** Vanilla commands that cannot start a function and may run in the middle of a native function. */
    static final Set<String> DIRECT = Set.of("compute", "say", "tellraw", "title", "particle", "playsound");

    private static final ArgumentType<NbtPathArgument.NbtPath> PATH = Compat.argumentType("NbtPathArgument", "nbtPath");
    private static final ArgumentType<Tag> TAG = Compat.argumentType("NbtTagArgument", "nbtTag");
    private static final ArgumentType<CompoundTag> COMPOUND = Compat.argumentType("CompoundTagArgument", "compoundTag");

    private final Map<String, Op.Slot> slots = new HashMap<>();
    private String s;
    private int pos;

    private Op.Slot slot(String holder, String objective) {
        if (holder.startsWith("@") || holder.equals("*")) return null;
        return slots.computeIfAbsent(holder + " " + objective, k -> new Op.Slot(holder, objective));
    }

    private String word() {
        while (pos < s.length() && s.charAt(pos) == ' ') pos++;
        int from = pos;
        while (pos < s.length() && s.charAt(pos) != ' ') pos++;
        return s.substring(from, pos);
    }

    private String rest() {
        while (pos < s.length() && s.charAt(pos) == ' ') pos++;
        String r = s.substring(pos);
        pos = s.length();
        return r;
    }

    private boolean end() {
        return s.substring(pos).isBlank();
    }

    private Op.Slot readSlot() {
        String holder = word(), objective = word();
        return objective.isEmpty() ? null : slot(holder, objective);
    }

    /** An NBT path, read the way the game reads it (it may contain spaces inside {…}). */
    private NbtPathArgument.NbtPath path() throws CommandSyntaxException {
        while (pos < s.length() && s.charAt(pos) == ' ') pos++;
        StringReader reader = new StringReader(s);
        reader.setCursor(pos);
        NbtPathArgument.NbtPath p = PATH.parse(reader);
        pos = reader.getCursor();
        return p;
    }

    private Op.Data data() throws CommandSyntaxException {
        Identifier storage = Identifier.parse(word());
        return new Op.Data(storage, path());
    }

    /** The command of a line, or null when the VM does not support it. */
    Op parse(String line) {
        s = line;
        pos = 0;
        try {
            Op op = new Op();
            return command(op, word()) && end() ? op : null;
        } catch (CommandSyntaxException | RuntimeException e) {
            return null;
        }
    }

    private boolean command(Op op, String name) throws CommandSyntaxException {
        switch (name) {
            case "execute": return execute(op);
            case "scoreboard": return scoreboard(op);
            case "data": return dataCommand(op);
            case "function": return function(op);
            case "mcs": {   // only the shared helpers; probe, sudo and actor stay with the game
                if (!word().equals("fast")) return false;
                String[] a = rest().trim().split(" +");
                if (a.length < 2) return false;
                op.kind = Op.Kind.FAST;
                op.command = a[0];
                op.fastArgs = Arrays.copyOfRange(a, 1, a.length);
                return true;
            }
            case "return": {
                String first = word();
                if (first.equals("fail")) { op.kind = Op.Kind.RETURN_FAIL; return true; }
                if (first.equals("run")) {
                    Op inner = new Op();
                    if (!command(inner, word()) || inner.conds.length > 0 || inner.stores.length > 0
                            || inner.kind == Op.Kind.RETURN || inner.kind == Op.Kind.RETURN_RUN || inner.kind == Op.Kind.RETURN_FAIL
                            || inner.kind == Op.Kind.NONE) return false;
                    op.kind = Op.Kind.RETURN_RUN;
                    op.inner = inner;
                    return true;
                }
                op.kind = Op.Kind.RETURN;
                op.value = Integer.parseInt(first);
                return true;
            }
            default:
                if (!DIRECT.contains(name)) return false;
                op.kind = Op.Kind.COMMAND;
                op.command = (name + " " + rest()).strip();
                return true;
        }
    }

    private boolean execute(Op op) throws CommandSyntaxException {
        List<Op.Cond> conds = new ArrayList<>();
        List<Op.Store> stores = new ArrayList<>();
        int beforeStore = -1;
        while (!end()) {
            String sub = word();
            switch (sub) {
                case "if", "unless" -> {
                    Op.Cond c = condition(sub.equals("if"));
                    if (c == null) return false;
                    conds.add(c);
                }
                case "store" -> {
                    if (beforeStore < 0) beforeStore = conds.size();
                    String what = word();
                    boolean success = what.equals("success");
                    if (!success && !what.equals("result")) return false;
                    String where = word();
                    if (where.equals("score")) {
                        Op.Slot slot = readSlot();
                        if (slot == null) return false;
                        stores.add(new Op.Store(success, slot, null, null, 1));
                    } else if (where.equals("storage")) {
                        Op.Data d = data();
                        String type = word();
                        double scale = Double.parseDouble(word());
                        if (!Set.of("byte", "short", "int", "long", "float", "double").contains(type)) return false;
                        stores.add(new Op.Store(success, null, d, type, scale));
                    } else return false;
                }
                case "run" -> {
                    op.conds = conds.toArray(Op.Cond[]::new);
                    op.condsBeforeStore = beforeStore < 0 ? conds.size() : beforeStore;
                    op.stores = stores.toArray(Op.Store[]::new);
                    String name = word();
                    if (name.equals("execute")) return false;
                    return command(op, name);
                }
                default -> {
                    return false;
                }
            }
        }
        if (conds.isEmpty()) return false;
        op.conds = conds.toArray(Op.Cond[]::new);
        op.condsBeforeStore = beforeStore < 0 ? conds.size() : beforeStore;
        op.stores = stores.toArray(Op.Store[]::new);
        op.kind = Op.Kind.NONE;
        return true;
    }

    private Op.Cond condition(boolean expect) throws CommandSyntaxException {
        String what = word();
        if (what.equals("data")) {
            if (!word().equals("storage")) return null;
            return new Op.Cond(expect, null, Op.Cond.DATA, null, 0, 0, data());
        }
        if (!what.equals("score")) return null;
        Op.Slot a = readSlot();
        if (a == null) return null;
        String how = word();
        if (how.equals("matches")) {
            String range = word();
            int dots = range.indexOf("..");
            int min, max;
            if (dots < 0) min = max = Integer.parseInt(range);
            else {
                min = dots == 0 ? Integer.MIN_VALUE : Integer.parseInt(range.substring(0, dots));
                max = dots + 2 == range.length() ? Integer.MAX_VALUE : Integer.parseInt(range.substring(dots + 2));
            }
            return new Op.Cond(expect, a, Op.Cond.MATCHES, null, min, max, null);
        }
        int compare = switch (how) {
            case "<" -> Op.Cond.LT;
            case "<=" -> Op.Cond.LE;
            case "=" -> Op.Cond.EQ;
            case ">=" -> Op.Cond.GE;
            case ">" -> Op.Cond.GT;
            default -> -1;
        };
        Op.Slot b = readSlot();
        return compare < 0 || b == null ? null : new Op.Cond(expect, a, compare, b, 0, 0, null);
    }

    private boolean scoreboard(Op op) {
        if (!word().equals("players")) return false;
        String verb = word();
        op.target = readSlot();
        if (op.target == null) return false;
        switch (verb) {
            case "get" -> op.kind = Op.Kind.GET;
            case "set", "add", "remove" -> {
                op.kind = verb.equals("set") ? Op.Kind.SET : verb.equals("add") ? Op.Kind.ADD : Op.Kind.REMOVE;
                op.value = Integer.parseInt(word());
                if (op.value < 0 && op.kind != Op.Kind.SET) return false;
            }
            case "operation" -> {
                op.kind = Op.Kind.OPERATION;
                op.operation = switch (word()) {
                    case "=" -> '=';
                    case "+=" -> '+';
                    case "-=" -> '-';
                    case "*=" -> '*';
                    case "/=" -> '/';
                    case "%=" -> '%';
                    case "<" -> '<';
                    case ">" -> '>';
                    case "><" -> 'S';
                    default -> '?';
                };
                op.source = readSlot();
                return op.operation != '?' && op.source != null;
            }
            default -> {
                return false;
            }
        }
        return true;
    }

    private boolean dataCommand(Op op) throws CommandSyntaxException {
        String verb = word();
        if (!word().equals("storage")) return false;
        op.data = data();
        switch (verb) {
            case "get" -> {
                op.kind = Op.Kind.DATA_GET;
                if (!end()) {
                    op.scale = Double.parseDouble(word());
                    op.scaled = true;
                }
            }
            case "remove" -> op.kind = Op.Kind.DATA_REMOVE;
            case "modify" -> {
                op.mode = word();
                if (!Set.of("set", "append", "prepend").contains(op.mode)) return false;
                String source = word();
                if (source.equals("value")) {
                    op.kind = Op.Kind.DATA_VALUE;
                    StringReader reader = new StringReader(rest());
                    op.tag = TAG.parse(reader);
                    return !reader.canRead();
                }
                if (!source.equals("from") || !word().equals("storage")) return false;
                op.kind = Op.Kind.DATA_FROM;
                op.from = data();
            }
            default -> {
                return false;
            }
        }
        return true;
    }

    private boolean function(Op op) throws CommandSyntaxException {
        String id = word();
        if (id.startsWith("#")) return false;
        op.function = Identifier.parse(id);
        op.kind = Op.Kind.CALL;
        if (end()) return true;
        while (pos < s.length() && s.charAt(pos) == ' ') pos++;
        if (s.charAt(pos) == '{') {   // function id {literal arguments}
            StringReader reader = new StringReader(s);
            reader.setCursor(pos);
            op.args = COMPOUND.parse(reader);
            op.kind = Op.Kind.CALL_MACRO;
            pos = reader.getCursor();
            return true;
        }
        if (!word().equals("with") || !word().equals("storage")) return false;
        op.kind = Op.Kind.CALL_MACRO;
        Identifier storage = Identifier.parse(word());
        op.from = new Op.Data(storage, end() ? null : path());
        return true;
    }
}
