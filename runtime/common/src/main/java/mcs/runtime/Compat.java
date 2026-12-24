package mcs.runtime;

import com.mojang.brigadier.CommandDispatcher;
import com.mojang.brigadier.StringReader;
import com.mojang.brigadier.arguments.ArgumentType;
import com.mojang.brigadier.arguments.IntegerArgumentType;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.mojang.brigadier.context.ContextChain;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import com.mojang.brigadier.suggestion.SuggestionProvider;
import com.mojang.brigadier.suggestion.Suggestions;
import com.mojang.brigadier.suggestion.SuggestionsBuilder;
import com.mojang.brigadier.context.CommandContext;
import com.mojang.brigadier.tree.RootCommandNode;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.commands.FunctionInstantiationException;
import net.minecraft.commands.functions.CommandFunction;
import net.minecraft.commands.functions.InstantiatedFunction;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.ServerFunctionManager;
import net.minecraft.server.permissions.PermissionCheck;
import net.minecraft.server.permissions.PermissionProviderCheck;

import java.lang.reflect.InvocationHandler;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CompletableFuture;
import java.util.function.Predicate;

/**
 * What differs between the Minecraft versions one jar runs on. The code is compiled against 26.3; the 26.4 API is
 * reached by reflection. 26.4 split the command dispatcher into a ParseBox (parsing, with a ParseContext instead of a
 * command source) and a SuggestionBox (what clients see). Both are built from the registered commands, and accept only
 * Minecraft's own argument types, permission checks and suggestions.
 */
public final class Compat {
    private Compat() {}

    private static final Class<?> PARSE_BOX = find("net.minecraft.commands.ParseBox");
    /** Minecraft 26.4 or newer */
    public static final boolean SPLIT_COMMANDS = PARSE_BOX != null;

    private static final Method INSTANTIATE, PARSE, UNPACK, CONTEXT_OF, GET_PARSE_BOX, GET_SUGGESTION_BOX, NEW_PARSE_BOX, NEW_SUGGESTION_BOX;

    static {
        if (SPLIT_COMMANDS) {
            Class<?> context = need("net.minecraft.commands.ParseContext"), suggestionBox = need("net.minecraft.commands.SuggestionBox");
            INSTANTIATE = method(CommandFunction.class, "instantiate", CompoundTag.class);
            PARSE = method(PARSE_BOX, "parse", StringReader.class, context);
            UNPACK = method(need("net.minecraft.commands.ParseBox$Result"), "unpack");
            CONTEXT_OF = method(context, "of", CommandSourceStack.class);
            GET_PARSE_BOX = method(Commands.class, "parseBox");
            GET_SUGGESTION_BOX = method(Commands.class, "suggestionBox");
            NEW_PARSE_BOX = method(PARSE_BOX, "fromFullTree", CommandDispatcher.class);
            NEW_SUGGESTION_BOX = method(suggestionBox, "fromFullTree", CommandDispatcher.class);
        } else {
            INSTANTIATE = PARSE = UNPACK = CONTEXT_OF = GET_PARSE_BOX = GET_SUGGESTION_BOX = NEW_PARSE_BOX = NEW_SUGGESTION_BOX = null;
        }
    }

    private static Class<?> find(String name) {
        try { return Class.forName(name, false, Commands.class.getClassLoader()); } catch (ClassNotFoundException e) { return null; }
    }

    private static Class<?> need(String name) {
        Class<?> c = find(name);
        if (c == null) throw new IllegalStateException("No class " + name);
        return c;
    }

    private static Method method(Class<?> c, String name, Class<?>... params) {
        try { return c.getMethod(name, params); } catch (NoSuchMethodException e) { throw new IllegalStateException(e); }
    }

    @SuppressWarnings("unchecked")
    private static <T, X extends Exception> T call(Class<X> checked, Method m, Object target, Object... args) throws X {
        try {
            return (T) m.invoke(target, args);
        } catch (InvocationTargetException e) {
            Throwable t = e.getCause();
            if (checked.isInstance(t)) throw checked.cast(t);
            if (t instanceof RuntimeException r) throw r;
            if (t instanceof Error r) throw r;
            throw new IllegalStateException(t);
        } catch (IllegalAccessException e) {
            throw new IllegalStateException(e);
        }
    }

    // ---------------------------------------------------------------- registering commands

    /** One of Minecraft's argument types. The factories return the class itself before 26.4 and an ArgumentType since. */
    public static <T> ArgumentType<T> argumentType(String cls, String factory) {
        return call(RuntimeException.class, method(need("net.minecraft.commands.arguments." + cls), factory), null);
    }

    public static ArgumentType<String> word() {
        return SPLIT_COMMANDS ? argumentType("StringArgument", "word") : StringArgumentType.word();
    }

    public static ArgumentType<String> greedyString() {
        return SPLIT_COMMANDS ? argumentType("StringArgument", "greedyString") : StringArgumentType.greedyString();
    }

    public static ArgumentType<Integer> integer() {
        return SPLIT_COMMANDS ? argumentType("IntegerArgument", "integer") : IntegerArgumentType.integer();
    }

    /** requires(…): a permission level. 26.4 only takes Minecraft's own permission checks. */
    public static Predicate<CommandSourceStack> level(int level) {
        return new PermissionProviderCheck<>(level <= 0 ? PermissionCheck.AlwaysPass.INSTANCE : new PermissionCheck.Require(McsRuntime.permission(level)));
    }

    /**
     * requires(…) for the commands that depend on whether a function file is being parsed. 26.4 cannot tell while it
     * parses: there the level decides, and the command itself has to check that itself (McsCommands.inFunction).
     */
    static Predicate<CommandSourceStack> level(int level, Predicate<CommandSourceStack> before26_4) {
        return SPLIT_COMMANDS ? level(level) : before26_4;
    }

    /** Suggestions computed on the server. */
    @SuppressWarnings("unchecked")
    public static SuggestionProvider<CommandSourceStack> suggestions(SuggestionProvider<CommandSourceStack> p) {
        if (!SPLIT_COMMANDS) return p;
        Class<?> type = need("net.minecraft.commands.suggestions.ServerOnlyCustomSuggestion");
        Object suggestion = Proxy.newProxyInstance(Compat.class.getClassLoader(), new Class<?>[] { type }, (self, m, a) -> {
            if (m.isDefault()) return InvocationHandler.invokeDefault(self, m, a);
            return switch (m.getName()) {
                case "generate" -> p.getSuggestions((CommandContext<CommandSourceStack>) a[1], (SuggestionsBuilder) a[2]);   // (server, context, builder)
                case "equals" -> self == a[0];
                case "hashCode" -> System.identityHashCode(self);
                case "toString" -> "mcs suggestions";
                default -> throw new UnsupportedOperationException(m.toString());
            };
        });
        return call(RuntimeException.class, method(need("net.minecraft.commands.suggestions.CustomSuggestion"), "toBrigadier"), suggestion);
    }

    public static CompletableFuture<Suggestions> suggest(Iterable<String> values, SuggestionsBuilder b) {
        String typed = b.getRemaining().toLowerCase(Locale.ROOT);
        for (String v : values) if (v.toLowerCase(Locale.ROOT).startsWith(typed)) b.suggest(v);
        return b.buildFuture();
    }

    // ---------------------------------------------------------------- the live command trees

    /** The roots of the trees commands are looked up in. */
    static List<RootCommandNode<?>> roots(MinecraftServer s) {
        Commands c = s.getCommands();
        if (!SPLIT_COMMANDS) return List.of(dispatcher(c).getRoot());
        return List.of(root(call(RuntimeException.class, GET_PARSE_BOX, c)), root(call(RuntimeException.class, GET_SUGGESTION_BOX, c)));
    }

    /** The same trees as {@link #roots}, for commands that are not registered yet. */
    static List<RootCommandNode<?>> convert(CommandDispatcher<CommandSourceStack> d) {
        if (!SPLIT_COMMANDS) return List.of(d.getRoot());
        return List.of(root(call(RuntimeException.class, NEW_PARSE_BOX, null, d)), root(call(RuntimeException.class, NEW_SUGGESTION_BOX, null, d)));
    }

    private static RootCommandNode<?> root(Object box) {
        return ((CommandDispatcher<?>) Reflect.get(box, "dispatcher")).getRoot();
    }

    /** Before 26.4 only. */
    private static CommandDispatcher<CommandSourceStack> dispatcher(Commands c) {
        return c.getDispatcher();
    }

    /** Parses a whole command the way it would run for this source. */
    public static ContextChain<CommandSourceStack> parse(CommandSourceStack src, String command) throws CommandSyntaxException {
        Commands c = src.getServer().getCommands();
        if (SPLIT_COMMANDS) {
            Object context = call(RuntimeException.class, CONTEXT_OF, null, src);
            Object result = call(RuntimeException.class, PARSE, call(RuntimeException.class, GET_PARSE_BOX, c), new StringReader(command), context);
            return call(CommandSyntaxException.class, UNPACK, result);
        }
        var results = dispatcher(c).parse(new StringReader(command), src);
        Commands.validateParseResults(results);
        return ContextChain.tryFlatten(results.getContext().build(command))
            .orElseThrow(() -> CommandSyntaxException.BUILT_IN_EXCEPTIONS.dispatcherUnknownCommand().createWithContext(results.getReader()));
    }

    // ---------------------------------------------------------------- functions

    /** CommandFunction.instantiate: 26.4 dropped the dispatcher parameter. */
    static InstantiatedFunction<CommandSourceStack> instantiate(CommandFunction<CommandSourceStack> f, CompoundTag args, CommandDispatcher<CommandSourceStack> d) throws FunctionInstantiationException {
        return SPLIT_COMMANDS ? call(FunctionInstantiationException.class, INSTANTIATE, f, args) : f.instantiate(args, d);
    }

    private static final Method EXECUTE = method(ServerFunctionManager.class, "execute", CommandFunction.class, CommandSourceStack.class);

    /** Runs a function. The method is static since 26.4; a reflective call then ignores its target. */
    public static void execute(MinecraftServer s, CommandFunction<CommandSourceStack> f, CommandSourceStack src) {
        call(RuntimeException.class, EXECUTE, s.getFunctions(), f, src);
    }
}
