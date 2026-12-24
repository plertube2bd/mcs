package mcs.runtime.jit;

import com.mojang.brigadier.CommandDispatcher;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.FunctionInstantiationException;
import net.minecraft.commands.execution.ExecutionContext;
import net.minecraft.commands.execution.UnboundEntryAction;
import net.minecraft.commands.functions.CommandFunction;
import net.minecraft.commands.functions.InstantiatedFunction;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.resources.Identifier;
import net.minecraft.server.MinecraftServer;

import java.io.BufferedReader;
import java.io.IOException;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Native execution of MC# datapacks: functions that only compute (scores, storage, calls and a few harmless
 * commands) are replaced in the function library by one action that runs them in Java. Commands, results and the
 * command limit stay the same; datapacks are not changed.
 */
public final class Jit {
    private Jit() {}

    private static Object library;
    private static Map<Identifier, CommandFunction<CommandSourceStack>> savedFunctions;
    private static Map<Identifier, List<CommandFunction<CommandSourceStack>>> savedTags;
    private static List<CommandFunction<CommandSourceStack>> savedTicking;
    private static int count;
    private static Field quotaField;

    /** How many functions run natively. */
    public static int count() {
        return library == null ? 0 : count;
    }

    /** Replaces the native functions of the packs in these namespaces. */
    public static void install(MinecraftServer s, Set<String> namespaces) {
        uninstall(s);
        if (namespaces.isEmpty()) return;
        var manager = s.getFunctions();
        Object lib = get(manager, "library");
        Map<Identifier, CommandFunction<CommandSourceStack>> functions = get(lib, "functions");

        Map<Identifier, List<String>> sources = new HashMap<>();
        var resources = s.getResourceManager();
        for (Identifier id : functions.keySet()) {
            if (!namespaces.contains(id.getNamespace())) continue;
            var file = resources.getResource(Identifier.fromNamespaceAndPath(id.getNamespace(), "function/" + id.getPath() + ".mcfunction"));
            if (file.isEmpty()) continue;
            try (BufferedReader r = file.get().openAsReader()) {
                sources.put(id, r.lines().toList());
            } catch (IOException ignored) {   // stays vanilla
            }
        }
        Library parsed = new Library(sources);

        Map<CommandFunction<CommandSourceStack>, CommandFunction<CommandSourceStack>> replaced = new IdentityHashMap<>();
        Map<Identifier, CommandFunction<CommandSourceStack>> fns = new HashMap<>(functions);
        for (var e : parsed.plain().entrySet()) {
            // worth it only where there are calls to save (loops, recursion, helpers)
            boolean calls = false;
            for (Op op : e.getValue()) calls |= op.function != null || op.inner != null && op.inner.function != null;
            if (!calls) continue;
            CommandFunction<CommandSourceStack> old = functions.get(e.getKey());
            CommandFunction<CommandSourceStack> now = nativeFunction(parsed, e.getKey(), e.getValue());
            replaced.put(old, now);
            fns.put(e.getKey(), now);
        }
        count = replaced.size();
        if (count == 0) return;

        library = lib;
        savedFunctions = functions;
        savedTags = get(lib, "tags");
        savedTicking = get(manager, "ticking");
        Map<Identifier, List<CommandFunction<CommandSourceStack>>> tags = new HashMap<>();
        for (var e : savedTags.entrySet()) tags.put(e.getKey(), e.getValue().stream().map(f -> replaced.getOrDefault(f, f)).toList());
        set(lib, "functions", Collections.unmodifiableMap(fns));
        set(lib, "tags", Collections.unmodifiableMap(tags));
        set(manager, "ticking", savedTicking.stream().map(f -> replaced.getOrDefault(f, f)).toList());
    }

    /** Puts the vanilla functions back (for the debugger, or before installing again). */
    public static void uninstall(MinecraftServer s) {
        var manager = s.getFunctions();
        if (library != null && get(manager, "library") == library) {   // a /reload brings its own library
            set(library, "functions", savedFunctions);
            set(library, "tags", savedTags);
            set(manager, "ticking", savedTicking);
        }
        library = null;
        savedFunctions = null;
        savedTags = null;
        savedTicking = null;
    }

    private static CommandFunction<CommandSourceStack> nativeFunction(Library lib, Identifier id, Op[] code) {
        UnboundEntryAction<CommandSourceStack> action = (source, context, frame) -> {
            Vm vm = new Vm(lib, source, context, frame, quota(context));
            vm.run(code);
        };
        InstantiatedFunction<CommandSourceStack> instance = new InstantiatedFunction<>() {
            private final List<UnboundEntryAction<CommandSourceStack>> entries = List.of(action);
            @Override public Identifier id() { return id; }
            @Override public List<UnboundEntryAction<CommandSourceStack>> entries() { return entries; }
        };
        return new CommandFunction<CommandSourceStack>() {
            @Override public Identifier id() { return id; }
            @Override public InstantiatedFunction<CommandSourceStack> instantiate(CompoundTag args, CommandDispatcher<CommandSourceStack> d) throws FunctionInstantiationException {
                return instance;
            }
            /** The same method in 26.4+ (not in the interface this is compiled against, so without @Override). */
            public InstantiatedFunction<CommandSourceStack> instantiate(CompoundTag args) { return instance; }
        };
    }

    private static int quota(ExecutionContext<?> context) {
        try {
            if (quotaField == null) {
                Field f = ExecutionContext.class.getDeclaredField("commandQuota");
                f.setAccessible(true);
                quotaField = f;
            }
            return quotaField.getInt(context);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    @SuppressWarnings("unchecked")
    private static <T> T get(Object o, String name) {
        try {
            return (T) field(o.getClass(), name).get(o);
        } catch (IllegalAccessException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void set(Object o, String name, Object value) {
        try {
            field(o.getClass(), name).set(o, value);
        } catch (IllegalAccessException e) {
            throw new IllegalStateException(e);
        }
    }

    private static Field field(Class<?> c, String name) {
        for (Class<?> k = c; k != null; k = k.getSuperclass()) {
            try {
                Field f = k.getDeclaredField(name);
                f.setAccessible(true);
                return f;
            } catch (NoSuchFieldException ignored) {   // a superclass has it
            }
        }
        throw new IllegalStateException("No field " + name + " in " + c.getName());
    }
}
