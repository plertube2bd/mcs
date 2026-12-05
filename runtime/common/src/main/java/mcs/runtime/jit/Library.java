package mcs.runtime.jit;

import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.Tag;
import net.minecraft.resources.Identifier;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The functions the VM can run. A function is native when every line of it parses and every function it calls
 * is native too; anything else stays vanilla.
 */
final class Library {
    private static final Pattern PLACEHOLDER = Pattern.compile("\\$\\(([A-Za-z0-9_]+)\\)");
    private static final int MAX_EXPANSIONS = 4096;
    private static final String HOLE = "1230321";

    private final Parser parser = new Parser();
    private final Map<Identifier, Op[]> plain = new HashMap<>();
    private final Map<Identifier, List<String>> macros = new HashMap<>();
    private final Map<String, Op[]> expansions = new LinkedHashMap<>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Op[]> eldest) {
            return size() > MAX_EXPANSIONS;
        }
    };

    /** sources: the lines of every candidate function. */
    Library(Map<Identifier, List<String>> sources) {
        Map<Identifier, Set<Identifier>> calls = new HashMap<>();
        for (var e : sources.entrySet()) {
            List<String> lines = new ArrayList<>();
            boolean macro = false;
            for (String line : e.getValue()) {
                String l = line.strip();
                if (l.isEmpty() || l.startsWith("#")) continue;
                if (l.endsWith("\\")) {   // continued lines: leave to the game
                    lines = null;
                    break;
                }
                macro |= l.startsWith("$");
                lines.add(l);
            }
            if (lines == null) continue;
            Set<Identifier> called = new HashSet<>();
            List<Op> ops = new ArrayList<>();
            boolean ok = true;
            for (String l : lines) {
                // a macro line is checked with a number in every hole; the real line is parsed when it is expanded
                Op op = parser.parse(l.startsWith("$") ? PLACEHOLDER.matcher(l.substring(1)).replaceAll(HOLE) : l);
                // a hole that names a score holder could become a selector: that stays vanilla
                if (op == null || l.startsWith("$") && holderIs(op, HOLE)) {
                    ok = false;
                    break;
                }
                ops.add(op);
                if (op.function != null) called.add(op.function);
                if (op.inner != null && op.inner.function != null) called.add(op.inner.function);
            }
            if (!ok) continue;
            if (macro) macros.put(e.getKey(), lines);
            else plain.put(e.getKey(), ops.toArray(Op[]::new));
            calls.put(e.getKey(), called);
        }
        // drop everything that calls a function the VM does not have, until nothing changes
        boolean changed = true;
        while (changed) {
            changed = false;
            for (var it = calls.entrySet().iterator(); it.hasNext(); ) {
                var e = it.next();
                if (calls.keySet().containsAll(e.getValue())) continue;
                plain.remove(e.getKey());
                macros.remove(e.getKey());
                it.remove();
                changed = true;
            }
        }
    }

    private static boolean holderIs(Op op, String name) {
        for (Op.Slot slot : new Op.Slot[] {op.target, op.source}) if (is(slot, name)) return true;
        for (Op.Cond c : op.conds) if (is(c.a(), name) || is(c.b(), name)) return true;
        for (Op.Store s : op.stores) if (is(s.score(), name)) return true;
        return op.inner != null && holderIs(op.inner, name);
    }

    private static boolean is(Op.Slot slot, String name) {
        return slot != null && slot.holder.getScoreboardName().equals(name);
    }

    Map<Identifier, Op[]> plain() {
        return plain;
    }

    int size() {
        return plain.size() + macros.size();
    }

    Op[] code(Identifier id) {
        return plain.get(id);
    }

    /** The lines of a macro function with its arguments filled in, or null when the call fails. */
    Op[] expand(Identifier id, CompoundTag args) {
        List<String> lines = macros.get(id);
        if (lines == null) return plain.get(id);
        StringBuilder text = new StringBuilder();
        for (String line : lines) {
            if (!line.startsWith("$")) {
                text.append(line).append('\n');
                continue;
            }
            Matcher m = PLACEHOLDER.matcher(line.substring(1));
            StringBuilder out = new StringBuilder();
            while (m.find()) {
                Tag value = args.get(m.group(1));
                if (value == null) return null;
                m.appendReplacement(out, Matcher.quoteReplacement(stringify(value)));
            }
            m.appendTail(out);
            text.append(out).append('\n');
        }
        String key = id + "\n" + text;
        Op[] cached = expansions.get(key);
        if (cached != null) return cached;
        List<Op> ops = new ArrayList<>();
        for (String line : text.toString().split("\n")) {
            Op op = parser.parse(line.strip());
            // the arguments may not add calls the VM has not checked
            if (op == null || !allowed(op)) return null;
            ops.add(op);
        }
        Op[] code = ops.toArray(Op[]::new);
        expansions.put(key, code);
        return code;
    }

    private boolean allowed(Op op) {
        if (op.inner != null && !allowed(op.inner)) return false;
        return op.function == null || plain.containsKey(op.function) || macros.containsKey(op.function);
    }

    private static Method stringify;

    /** How the game writes a macro argument. */
    private static String stringify(Tag tag) {
        try {
            if (stringify == null) {
                Method m = net.minecraft.commands.functions.MacroFunction.class.getDeclaredMethod("stringify", Tag.class);
                m.setAccessible(true);
                stringify = m;
            }
            return (String) stringify.invoke(null, tag);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
}
